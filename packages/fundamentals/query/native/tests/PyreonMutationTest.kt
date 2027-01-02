// Smoke tests for PyreonMutation — the `useMutation` state machine and
// TanStack's callback order, the Kotlin twin of PyreonMutationTests.swift.
// Dependency-free `check(...)` harness (no kotlinx-coroutines: a suspend call
// is driven by the stdlib's startCoroutine), run by the co-source gate.

package com.pyreon.runtime

import kotlin.coroutines.Continuation
import kotlin.coroutines.EmptyCoroutineContext
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.coroutines.startCoroutine
import kotlin.coroutines.suspendCoroutine

/** Run a suspend block to completion; the operations here never actually suspend. */
private fun <T> drive(block: suspend () -> T): Result<T> {
    var out: Result<T>? = null
    block.startCoroutine(Continuation(EmptyCoroutineContext) { out = it })
    return out ?: error("the block suspended")
}

private class Boom : Exception("boom")

/** A mutation whose answer comes when the test says so, and what its callbacks said. */
private class Save(perUser: Boolean = true) {
    val mutation = PyreonMutation<String>(perUser)
    val log = ArrayList<String>()
    var awaited: Result<String>? = null
    var onOptionsSuccess: () -> Unit = {}
    private lateinit var answer: Continuation<String>
    private val send: suspend (Unit) -> String = { suspendCoroutine { answer = it } }

    private fun callbacks(layer: String, then: () -> Unit = {}) = PyreonMutationCallbacks<String>(
        onSuccess = { log.add("$layer success"); then() },
        onError = { log.add("$layer error") },
        onSettled = { _, _ -> log.add("$layer settled") },
    )

    init { mutation.onRemembered() }

    fun mutate() {
        val mine = mutation.begin()
        suspend { mutation.run(mine, Unit, send, callbacks("options") { onOptionsSuccess() }, callbacks("call")) }
            .startCoroutine(Continuation(EmptyCoroutineContext) { it.getOrThrow() })
    }

    fun mutateAsync() {
        suspend { mutation.runAsync(Unit, send, callbacks("options")) }
            .startCoroutine(Continuation(EmptyCoroutineContext) { awaited = it })
    }

    fun leave() = mutation.onForgotten()
    fun succeed() = answer.resume("saved")
    fun fail() = answer.resumeWithException(Boom())
}

private val OPTIONS = listOf("options success", "options settled")

fun testMutationSuccessOrderAndState() {
    val m = PyreonMutation<String>()
    check(m.isIdle.value && m.status.value == "idle") { "starts idle" }
    val log = ArrayList<String>()
    val options = PyreonMutationCallbacks<String>(
        onSuccess = { log.add("options.onSuccess:$it:${m.status.value}") },
        onSettled = { d, e -> log.add("options.onSettled:$d:$e") },
    )
    val call = PyreonMutationCallbacks<String>(
        onSuccess = { log.add("call.onSuccess:$it:${m.status.value}") },
        onSettled = { d, _ -> log.add("call.onSettled:$d") },
    )
    val mine = m.begin()
    check(m.isPending.value && m.data.value == null) { "begin is pending, data cleared" }
    drive { m.run(mine, "req", { r: String -> "ok:$r" }, options, call) }
    check(m.isSuccess.value && m.data.value == "ok:req" && m.error.value == null) { "success state" }
    // TanStack: the options' callbacks run BEFORE the state update, the call's after it.
    check(
        log == listOf(
            "options.onSuccess:ok:req:pending",
            "options.onSettled:ok:req:null",
            "call.onSuccess:ok:req:success",
            "call.onSettled:ok:req",
        ),
    ) { "callback order: $log" }
}

fun testMutationFailureIsCapturedByRunAndThrownByRunAsync() {
    val m = PyreonMutation<Int>()
    var errors = 0
    drive { m.run(m.begin(), Unit, { _: Unit -> throw Boom() }, PyreonMutationCallbacks(onError = { errors++ })) }
    check(m.isError.value && m.error.value is Boom && m.data.value == null) { "run captures the failure in state" }
    check(errors == 1) { "options.onError fired" }
    val r = drive { m.runAsync(Unit, { _: Unit -> throw Boom() }) }
    check(r.exceptionOrNull() is Boom) { "runAsync rethrows to the awaiting caller" }
    val ok = drive { m.runAsync(Unit, { _: Unit -> 7 }) }
    check(ok.getOrNull() == 7 && m.data.value == 7) { "runAsync returns the data" }
}

/** A slow FIRST call that settles after a newer one began writes nothing and fires none of its call callbacks. */
fun testMutationStaleCallDoesNotClobber() {
    val m = PyreonMutation<String>()
    var stale = 0
    var fresh = 0
    val first = m.begin()
    val second = m.begin()
    drive { m.run(second, "b", { r: String -> r }, call = PyreonMutationCallbacks(onSuccess = { fresh++ })) }
    drive { m.run(first, "a", { r: String -> r }, call = PyreonMutationCallbacks(onSuccess = { stale++ })) }
    check(m.data.value == "b") { "the newest call owns the state, got ${m.data.value}" }
    check(fresh == 1 && stale == 0) { "only the newest call's callbacks fire" }
}

/** The page has gone: the options' callbacks run, the call's do not, and the state is not written. */
fun testMutationGoesOnWithoutItsPage() {
    val saved = Save()
    saved.mutate(); saved.leave(); saved.succeed()
    check(saved.log == OPTIONS) { "after the page: ${saved.log}" }
    check(saved.mutation.isPending.value && saved.mutation.data.value == null) { "the state of a page that has gone stays" }
    val failed = Save()
    failed.mutate(); failed.leave(); failed.fail()
    check(failed.log == listOf("options error", "options settled")) { "a failure after the page: ${failed.log}" }
    val awaited = Save()
    awaited.mutateAsync(); awaited.leave(); awaited.succeed()
    check(awaited.awaited?.getOrNull() == "saved") { "a handler that awaits goes on: ${awaited.awaited}" }
    check(PyreonUser.runningCount == 0) { "what has settled is let go of" }
}

/** `auth.signOut()`: idle at once, and nothing runs when the answer comes, with its page or without it. */
fun testMutationEndsWithItsUser() {
    for (left in listOf(false, true)) for (succeeds in listOf(true, false)) {
        val save = Save()
        save.mutate()
        if (left) save.leave()
        PyreonUser.signedOut()
        check(save.mutation.isIdle.value) { "a sign-out leaves it idle" }
        if (succeeds) save.succeed() else save.fail()
        check(save.log.isEmpty() && save.mutation.isIdle.value) { "nothing runs after a sign-out: ${save.log}" }
        val awaited = Save()
        awaited.mutateAsync()
        PyreonUser.signedOut()
        if (succeeds) awaited.succeed() else awaited.fail()
        check(awaited.awaited?.exceptionOrNull() is PyreonMutationEnded && awaited.log.isEmpty()) { "an awaited one throws: ${awaited.awaited}" }
    }
    val shared = Save(perUser = false)
    shared.mutate(); shared.leave(); PyreonUser.signedOut(); shared.succeed()
    check(shared.log == OPTIONS) { "`perUser: false` goes on: ${shared.log}" }
}

/** A callback that signs the user out reaches its last line, and is the last one. */
fun testMutationWhoseCallbackSignsOut() {
    val save = Save()
    save.onOptionsSuccess = { PyreonUser.signedOut(); save.log.add("last line") }
    save.mutate(); save.succeed()
    check(save.log == listOf("options success", "last line")) { "its own callback: ${save.log}" }
    check(save.mutation.isIdle.value) { "idle after its own sign-out" }
}

/** A call made after a sign-out is a new one, and runs to its end. */
fun testMutationAfterASignOut() {
    val save = Save()
    save.mutate()
    PyreonUser.signedOut()
    save.mutate(); save.succeed()
    check(save.log == OPTIONS + listOf("call success", "call settled") && save.mutation.data.value == "saved") { "the next call: ${save.log}" }
}

/** `client.clear()` ends the mutations of pages that have gone, and leaves one whose page is there alone. */
fun testMutationAndAClearedCache() {
    val shown = Save()
    shown.mutate(); PyreonQueryCache.clear(); shown.succeed()
    check(shown.log == OPTIONS + listOf("call success", "call settled")) { "its page is there: ${shown.log}" }
    for (clearFirst in listOf(true, false)) {
        val gone = Save()
        gone.mutate()
        if (clearFirst) { PyreonQueryCache.clear(); gone.leave() } else { gone.leave(); PyreonQueryCache.clear() }
        gone.succeed()
        check(gone.log.isEmpty()) { "its page has gone: ${gone.log}" }
        check(PyreonUser.runningCount == 0) { "and nothing holds it" }
    }
    val shared = Save(perUser = false)
    shared.mutate(); shared.leave(); PyreonQueryCache.clear(); shared.succeed()
    check(shared.log == OPTIONS) { "`perUser: false` stays: ${shared.log}" }
}

/** Disposal cancels the coroutine: a cancellation is re-thrown with NOTHING written and no callback. */
fun testMutationCancellationWritesNothing() {
    val m = PyreonMutation<String>()
    var fired = 0
    val mine = m.begin()
    val r = drive {
        m.run(mine, Unit, { _: Unit -> throw kotlin.coroutines.cancellation.CancellationException("left") },
            PyreonMutationCallbacks(onSuccess = { fired++ }, onError = { fired++ }, onSettled = { _, _ -> fired++ }))
    }
    check(r.exceptionOrNull() is kotlin.coroutines.cancellation.CancellationException) { "cancellation propagates" }
    check(fired == 0 && m.error.value == null) { "no callback, no error recorded" }
}

fun testMutationReset() {
    val m = PyreonMutation<Int>()
    drive { m.runAsync(Unit, { _: Unit -> 1 }) }
    m.reset()
    check(m.isIdle.value && m.data.value == null) { "reset returns to idle" }
}

/** No content (a 204 on `@pyreon/feature`'s create / update): a `null` is a SUCCESS with no data, and onSuccess fires with null. */
fun testMutationNoContentIsSuccessWithoutData() {
    val m = PyreonMutation<String>()
    val log = ArrayList<String>()
    val r = drive {
        m.runAsyncOrEmpty(
            "req",
            { _: String -> null },
            PyreonMutationCallbacksOrEmpty<String>(
                onSuccess = { log.add("options.onSuccess:$it") },
                onSettled = { d, e -> log.add("options.onSettled:$d:$e") },
            ),
            PyreonMutationCallbacksOrEmpty<String>(onSuccess = { log.add("call.onSuccess:$it:${m.status.value}") }),
        )
    }
    check(r.isSuccess && r.getOrNull() == null) { "runAsyncOrEmpty resolves null, not a throw: $r" }
    check(m.isSuccess.value && m.data.value == null && m.error.value == null) { "no content is success with no data" }
    check(log == listOf("options.onSuccess:null", "options.onSettled:null:null", "call.onSuccess:null:success")) { "no-content callbacks: $log" }
    drive { m.runOrEmpty(m.begin(), "x", { x: String -> "ok:$x" }) }
    check(m.isSuccess.value && m.data.value == "ok:x") { "orEmpty with data" }
}

fun main() {
    testMutationNoContentIsSuccessWithoutData()
    testMutationSuccessOrderAndState()
    testMutationFailureIsCapturedByRunAndThrownByRunAsync()
    testMutationStaleCallDoesNotClobber()
    testMutationGoesOnWithoutItsPage()
    testMutationEndsWithItsUser()
    testMutationWhoseCallbackSignsOut()
    testMutationAfterASignOut()
    testMutationAndAClearedCache()
    testMutationCancellationWritesNothing()
    testMutationReset()
    println("[PyreonMutationTest] all smoke tests passed")
}
