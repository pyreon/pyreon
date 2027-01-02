// PyreonMutation — the Compose side of `useMutation`, one-for-one with the
// Swift `PyreonMutation` (see that file for the full contract):
//
//     m.mutate(vars) / m.mutateAsync(vars)
//     m.data / m.error / m.status (+ isIdle / isPending / isSuccess / isError)
//     m.reset()
//
// ## Coroutine-free, transport-agnostic
//
// The container owns the STATE MACHINE and the callback order. The compiler
// builds the request at the CALL SITE (as an argument, so the values of the
// moment of the call are what is sent) and launches `run` / `runAsync` on
// `pyreonAsyncScope` — the same scope an `async` handler launches on —
// with the send + decode as the `operation`. So this file needs no
// kotlinx-coroutines import (a `suspend` function is a language feature) and
// unit-tests with a stub operation.
//
// ## No content
//
// An operation that may answer with NO CONTENT (`@pyreon/feature`'s create /
// update, where the web resolves `undefined` for a 204) uses `runOrEmpty` /
// `runAsyncOrEmpty`: the operation returns `T?`, a `null` is a SUCCESS with no
// data, and the callbacks (`PyreonMutationCallbacksOrEmpty<T>`, which is
// `PyreonMutationCallbacks<T?>`) receive `T?` — `onSuccess` fires for it, as
// the web's `onSuccess(undefined)` does. The Swift `orEmpty:` twin.
//
// ## When the page leaves
//
// The request goes on, and so do the callbacks of the `useMutation` options: a
// save says that it was saved, wherever the user is by then. Its state is not
// written any more, and what one `mutate(…)` call was given does not run. Compose
// says when the page has gone: the emit remembers the mutation directly, and it
// is a RememberObserver.
//
// `signOut()` ends every mutation in flight: it is idle, no callback runs, and
// an awaited `mutateAsync` throws. `client.clear()` ends those of pages that are
// no longer there. `perUser: false` keeps a mutation out of both.

package com.pyreon.runtime

import androidx.compose.runtime.MutableState
import androidx.compose.runtime.RememberObserver
import androidx.compose.runtime.mutableStateOf

/** The callbacks one layer (the `useMutation` options, or one `mutate` call) contributes. */
public class PyreonMutationCallbacks<T>(
    public val onSuccess: ((T) -> Unit)? = null,
    public val onError: ((Throwable) -> Unit)? = null,
    public val onSettled: ((T?, Throwable?) -> Unit)? = null,
)

/** The callbacks of a call whose success may carry no data (a 204): `onSuccess` receives `null` for it. */
public typealias PyreonMutationCallbacksOrEmpty<T> = PyreonMutationCallbacks<T?>

/** The same callbacks for the state machine, which settles `T?`; a plain operation never yields `null`. */
@Suppress("UNCHECKED_CAST")
private fun <T> PyreonMutationCallbacks<T>.orEmpty(): PyreonMutationCallbacks<T?> {
    val success = onSuccess
    return PyreonMutationCallbacks(
        onSuccess = success?.let { cb -> { value: T? -> cb(value as T) } },
        onError = onError,
        onSettled = onSettled,
    )
}

/** What an awaited `mutateAsync` throws when its mutation was ended before the answer came. */
public class PyreonMutationEnded :
    Exception("This mutation was ended by `signOut()` or `client.clear()`. One that must go on says `perUser: false`.")

/** One call on its way, from [PyreonMutation.begin] until it has settled. */
public class PyreonMutationFlight internal constructor(private val mutation: PyreonMutation<*>, internal val generation: Int) {
    private val round = PyreonQueryCache.currentRound

    /** Nothing of it runs any more. It stands above [settled], which hands [end] out. */
    internal var hasEnded = false
        private set
    internal val settled: () -> Unit = if (mutation.perUser) PyreonUser.untilSignOut(::end) else ({})

    /** The page is there, and shows this call. */
    internal val isShown: Boolean get() = !hasEnded && !mutation.pageHasLeft && mutation.owns(this)

    /** The answer is there: `client.clear()` has ended it if the page is not. */
    internal fun land() {
        if (mutation.perUser && mutation.pageHasLeft && round != PyreonQueryCache.currentRound) end()
    }

    private fun end() {
        hasEnded = true
        if (mutation.owns(this)) mutation.reset()
    }
}

/** Reactive mutation container — the Compose half of `useMutation`. */
public class PyreonMutation<T>(internal val perUser: Boolean = true) : RememberObserver {
    /** The latest successful mutation's result. */
    public val data: MutableState<T?> = mutableStateOf(null)

    /** The latest failed mutation's error. */
    public val error: MutableState<Throwable?> = mutableStateOf(null)

    /** `idle` -> `pending` -> `success` | `error`, as on the web. */
    public val status: MutableState<String> = mutableStateOf("idle")

    public val isIdle: MutableState<Boolean> = mutableStateOf(true)
    public val isPending: MutableState<Boolean> = mutableStateOf(false)
    public val isSuccess: MutableState<Boolean> = mutableStateOf(false)
    public val isError: MutableState<Boolean> = mutableStateOf(false)

    /** Which call owns the state; bumped by every run and by [reset]. */
    private var generation = 0

    internal var pageHasLeft = false
        private set

    override fun onRemembered() {
        pageHasLeft = false
    }

    override fun onForgotten() {
        pageHasLeft = true
    }

    override fun onAbandoned() {
        pageHasLeft = true
    }

    internal fun owns(flight: PyreonMutationFlight): Boolean = flight.generation == generation

    /** Back to idle. A call still in flight settles without writing anything. */
    public fun reset() {
        generation += 1
        data.value = null
        error.value = null
        setStatus("idle")
    }

    /**
     * The web's `mutate(vars, callbacks)`, as the compiler emits it: [begin] on
     * the CALLING thread (the web flips to `pending` before its first await),
     * then this inside a coroutine, with what [begin] returned. Never throws a
     * failure (the state carries it); re-throws a cancellation.
     */
    public suspend fun <R> run(
        mine: PyreonMutationFlight,
        input: R,
        operation: suspend (R) -> T,
        options: PyreonMutationCallbacks<T> = PyreonMutationCallbacks(),
        call: PyreonMutationCallbacks<T> = PyreonMutationCallbacks(),
    ): Unit = runOrEmpty(mine, input, operation, options.orEmpty(), call.orEmpty())

    /** [run] for an operation that may answer with no content: a `null` result is a success with no data. */
    public suspend fun <R> runOrEmpty(
        mine: PyreonMutationFlight,
        input: R,
        operation: suspend (R) -> T?,
        options: PyreonMutationCallbacksOrEmpty<T> = PyreonMutationCallbacks(),
        call: PyreonMutationCallbacksOrEmpty<T> = PyreonMutationCallbacks(),
    ) {
        try {
            settle(mine, input, operation, options, call)
        } catch (e: kotlin.coroutines.cancellation.CancellationException) {
            throw e
        } catch (_: Throwable) {
            // Captured in `error` (and handed to onError) by settle.
        }
    }

    /** The web's `mutateAsync(vars, callbacks)`: the result returned, a failure re-thrown. */
    public suspend fun <R> runAsync(
        input: R,
        operation: suspend (R) -> T,
        options: PyreonMutationCallbacks<T> = PyreonMutationCallbacks(),
        call: PyreonMutationCallbacks<T> = PyreonMutationCallbacks(),
    ): T {
        // A plain operation never yields null, so the cast cannot fail.
        @Suppress("UNCHECKED_CAST")
        return settle(begin(), input, operation, options.orEmpty(), call.orEmpty()) as T
    }

    /** [runAsync] for an operation that may answer with no content: resolves `null` for it. */
    public suspend fun <R> runAsyncOrEmpty(
        input: R,
        operation: suspend (R) -> T?,
        options: PyreonMutationCallbacksOrEmpty<T> = PyreonMutationCallbacks(),
        call: PyreonMutationCallbacksOrEmpty<T> = PyreonMutationCallbacks(),
    ): T? = settle(begin(), input, operation, options, call)

    /** [operation], and then what is left of the call. */
    private suspend fun <R> settle(
        mine: PyreonMutationFlight,
        input: R,
        operation: suspend (R) -> T?,
        options: PyreonMutationCallbacksOrEmpty<T>,
        call: PyreonMutationCallbacksOrEmpty<T>,
    ): T? {
        try {
            val value = try {
                operation(input)
            } catch (e: kotlin.coroutines.cancellation.CancellationException) {
                // Its coroutine was cancelled: nothing is written and nothing runs.
                throw e
            } catch (e: Throwable) {
                mine.land()
                fail(e, mine, options, call)
                throw if (mine.hasEnded) PyreonMutationEnded() else e
            }
            mine.land()
            succeed(value, mine, options, call)
            if (mine.hasEnded) throw PyreonMutationEnded()
            return value
        } finally {
            mine.settled()
        }
    }

    /** Begin a run synchronously — what the web's `mutate` does before its first await. */
    public fun begin(): PyreonMutationFlight {
        generation += 1
        // TanStack's reducer clears `data` on `pending` and on `error`.
        data.value = null
        error.value = null
        setStatus("pending")
        return PyreonMutationFlight(this, generation)
    }

    // Any callback may end the mutation: what comes after it asks again.
    private fun succeed(value: T?, mine: PyreonMutationFlight, options: PyreonMutationCallbacksOrEmpty<T>, call: PyreonMutationCallbacksOrEmpty<T>) {
        if (!mine.hasEnded) options.onSuccess?.invoke(value)
        if (!mine.hasEnded) options.onSettled?.invoke(value, null)
        if (!mine.isShown) return
        data.value = value
        error.value = null
        setStatus("success")
        call.onSuccess?.invoke(value)
        if (!mine.hasEnded) call.onSettled?.invoke(value, null)
    }

    private fun fail(failure: Throwable, mine: PyreonMutationFlight, options: PyreonMutationCallbacksOrEmpty<T>, call: PyreonMutationCallbacksOrEmpty<T>) {
        if (!mine.hasEnded) options.onError?.invoke(failure)
        if (!mine.hasEnded) options.onSettled?.invoke(null, failure)
        if (!mine.isShown) return
        data.value = null
        error.value = failure
        setStatus("error")
        call.onError?.invoke(failure)
        if (!mine.hasEnded) call.onSettled?.invoke(null, failure)
    }

    private fun setStatus(next: String) {
        status.value = next
        isIdle.value = next == "idle"
        isPending.value = next == "pending"
        isSuccess.value = next == "success"
        isError.value = next == "error"
    }
}
