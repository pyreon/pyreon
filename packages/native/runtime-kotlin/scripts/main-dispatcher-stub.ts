/**
 * `kotlinx.coroutines` as `PyreonPromise.kt` uses it, for a plain JVM: a main thread that is a queue. What is dispatched
 * waits until the test runs it (`MainQueue.run()`), in the order it was given, as the main looper of a device does.
 */
export const MAIN_DISPATCHER_STUB = `package kotlinx.coroutines

import kotlin.coroutines.AbstractCoroutineContextElement
import kotlin.coroutines.Continuation
import kotlin.coroutines.ContinuationInterceptor
import kotlin.coroutines.CoroutineContext

abstract class CoroutineDispatcher : AbstractCoroutineContextElement(ContinuationInterceptor), ContinuationInterceptor {
  abstract fun dispatch(context: CoroutineContext, block: Runnable)

  override fun <T> interceptContinuation(continuation: Continuation<T>): Continuation<T> = object : Continuation<T> {
    override val context: CoroutineContext get() = continuation.context
    override fun resumeWith(result: Result<T>) = dispatch(context, Runnable { continuation.resumeWith(result) })
  }
}

object MainQueue : CoroutineDispatcher() {
  private val waiting = ArrayDeque<Runnable>()

  override fun dispatch(context: CoroutineContext, block: Runnable) { waiting.add(block) }

  /** Runs what waits, and what that adds. */
  fun run() { while (waiting.isNotEmpty()) waiting.removeFirst().run() }
}

object Dispatchers {
  val Main: CoroutineDispatcher = MainQueue
}
`
