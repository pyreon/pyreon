package com.pyreon.runtime

import kotlin.coroutines.Continuation
import kotlin.coroutines.EmptyCoroutineContext
import kotlin.coroutines.cancellation.CancellationException
import kotlin.coroutines.intrinsics.COROUTINE_SUSPENDED
import kotlin.coroutines.intrinsics.intercepted
import kotlin.coroutines.intrinsics.startCoroutineUninterceptedOrReturn
import kotlin.coroutines.intrinsics.suspendCoroutineUninterceptedOrReturn
import kotlinx.coroutines.Dispatchers

/**
 * Where the async handlers and functions of the app run, as in a browser: the work starts at the call and runs to its
 * first `await` before the caller goes on, what stands after an `await` runs later on the main thread, and work that
 * was started ends also when its screen is gone (a write to the state of a gone screen changes nothing anybody sees).
 */
object pyreonAsyncScope {
    fun launch(work: suspend () -> Unit) = start(work) { result -> result.exceptionOrNull()?.let(::reportUnheard) }

    internal fun <T> start(work: suspend () -> T, end: (Result<T>) -> Unit) {
        val value = try {
            work.startCoroutineUninterceptedOrReturn(Continuation(Dispatchers.Main, end))
        } catch (e: Throwable) {
            return end(Result.failure(e))
        }
        @Suppress("UNCHECKED_CAST")
        if (value !== COROUTINE_SUSPENDED) end(Result.success(value as T))
    }

    /** An error that nobody waits for is printed, as a browser prints an unhandled rejection. It never ends the app. */
    internal fun reportUnheard(e: Throwable) {
        if (e !is CancellationException) System.err.println("[Pyreon] Unhandled error in an async handler: $e")
    }

    internal fun later(task: () -> Unit) = Dispatchers.Main.dispatch(EmptyCoroutineContext, Runnable { task() })
}

/**
 * JavaScript's `Promise` for emitted code — the mirror of the Swift runtime's `PyreonPromise`, with the same contract:
 * the work starts when the promise is made; `await()` gives the value or throws the error, as often as it is asked, and
 * what stands after it runs later, also when the promise has settled already; an error that nobody waits for is printed.
 * The error is the `Throwable` that was thrown, unchanged.
 */
class PyreonPromise<T> internal constructor() {
    private var outcome: Result<T>? = null
    private val waiting = ArrayList<(Result<T>) -> Unit>()
    private var isHeard = false

    /** `new Promise((resolve, reject) => { … })`: `start` runs at once, and the first of the two calls counts. */
    constructor(start: (resolve: (T) -> Unit, reject: (Throwable) -> Unit) -> Unit) : this() {
        try {
            start({ settle(Result.success(it)) }, { settle(Result.failure(it)) })
        } catch (e: Throwable) {
            settle(Result.failure(e))
        }
    }

    /** `await p`. */
    suspend fun await(): T {
        isHeard = true

        return suspendCoroutineUninterceptedOrReturn { next ->
            val resumed = next.intercepted()
            val settled = outcome
            if (settled == null) waiting.add { resumed.resumeWith(it) } else resumed.resumeWith(settled)
            COROUTINE_SUSPENDED
        }
    }

    /** `p.then(done)`. */
    fun <R> then(done: suspend (T) -> R): PyreonPromise<R> {
        isHeard = true

        return pyreonPromise { done(await()) }
    }

    /** `p.then(done, failed)`: an error of `done` itself does not reach `failed`. */
    fun <R> then(done: suspend (T) -> R, failed: suspend (Throwable) -> R): PyreonPromise<R> {
        isHeard = true

        return pyreonPromise {
            val result = settled()
            result.fold({ done(it) }, { failed(it) })
        }
    }

    /** `p.catch(failed)`, where `failed` gives a value of the same type. */
    fun catch(failed: suspend (Throwable) -> T): PyreonPromise<T> {
        isHeard = true

        return pyreonPromise { settled().fold({ it }, { failed(it) }) }
    }

    /** `p.catch(failed)`, where `failed` gives nothing: after an error the value is `undefined`, as on the web. */
    fun caught(failed: suspend (Throwable) -> Unit): PyreonPromise<T?> {
        isHeard = true

        return pyreonPromise<T?> {
            settled().fold({ it }, {
                failed(it)
                null
            })
        }
    }

    /** `p.finally(done)`: the value or the error passes through, unless `done` throws. */
    fun finally(done: suspend () -> Unit): PyreonPromise<T> {
        isHeard = true

        return pyreonPromise {
            val result = settled()
            done()
            result.getOrThrow()
        }
    }

    /** The same promise without its value, for a list of promises of several types. */
    val done: PyreonPromise<Unit>
        get() {
            val end = PyreonPromise<Unit>()
            hear { result -> end.settle(result.map { }) }

            return end
        }

    private suspend fun settled(): Result<T> = runCatching { await() }

    internal fun hear(listener: (Result<T>) -> Unit) {
        isHeard = true
        outcome?.let(listener) ?: waiting.add(listener)
    }

    internal fun settle(result: Result<T>) {
        if (outcome != null) return
        outcome = result
        val listeners = waiting.toList()
        waiting.clear()
        for (listener in listeners) listener(result)
        val error = result.exceptionOrNull() ?: return
        // Who made the promise may still ask for it in the same turn.
        if (!isHeard) pyreonAsyncScope.later { if (!isHeard) pyreonAsyncScope.reportUnheard(error) }
    }

    companion object {
        /** `Promise.resolve(value)`. */
        fun <T> resolve(value: T): PyreonPromise<T> = PyreonPromise<T>().apply { settle(Result.success(value)) }

        /** `Promise.reject(error)`. */
        fun <T> reject(error: Throwable): PyreonPromise<T> = PyreonPromise<T>().apply { settle(Result.failure(error)) }

        /** `new Promise((resolve) => setTimeout(resolve, 500))`: a promise without a value, whose `resolve` takes none. */
        fun starting(start: (resolve: () -> Unit, reject: (Throwable) -> Unit) -> Unit): PyreonPromise<Unit> =
            PyreonPromise<Unit> { resolve, reject -> start({ resolve(Unit) }, reject) }

        /** `Promise.all(promises)`: every value in its place, or the first error. */
        fun <T> all(promises: List<PyreonPromise<T>>): PyreonPromise<List<T>> {
            val joined = PyreonPromise<List<T>>()
            if (promises.isEmpty()) joined.settle(Result.success(emptyList()))
            val values = HashMap<Int, T>()
            promises.forEachIndexed { at, promise ->
                promise.hear { result ->
                    result.fold(
                        {
                            values[at] = it
                            if (values.size == promises.size) joined.settle(Result.success(promises.indices.map { i -> values.getValue(i) }))
                        },
                        { joined.settle(Result.failure(it)) },
                    )
                }
            }

            return joined
        }

        /** `Promise.race(promises)`: whatever the first of them gives. */
        fun <T> race(promises: List<PyreonPromise<T>>): PyreonPromise<T> {
            val first = PyreonPromise<T>()
            for (promise in promises) promise.hear(first::settle)

            return first
        }
    }
}

/** `async () => { … }`: a promise whose work starts now. */
fun <T> pyreonPromise(work: suspend () -> T): PyreonPromise<T> =
    PyreonPromise<T>().also { promise -> pyreonAsyncScope.start(work, promise::settle) }

/** `await x`, where the source does not say whether `x` is a promise. */
@JvmName("pyreonAwaitPromise")
suspend fun <T> pyreonAwait(promise: PyreonPromise<T>): T = promise.await()

@JvmName("pyreonAwaitOptional")
suspend fun <T> pyreonAwait(promise: PyreonPromise<T>?): T? = promise?.await()

suspend fun <T> pyreonAwait(value: T): T = PyreonPromise.resolve(value).await()
