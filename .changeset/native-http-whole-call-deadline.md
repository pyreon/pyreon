---
'@pyreon/native-runtime-swift': minor
'@pyreon/native-runtime-kotlin': minor
'@pyreon/http': patch
---

On iOS and Android, `@pyreon/http`'s `timeout` now covers the whole call, as on the web (#4978): one deadline around the client's whole middleware chain, so every attempt `retry` makes and every backoff wait count against it. When it passes, the attempt in flight is cancelled and the call fails with `PyreonHttpTimeoutError`, which carries the web `TimeoutError`'s name and message. `retry` never replays it. `timeout: false` turns the deadline off.

- Swift (`PyreonHttpPipeline.run`, which `PyreonHttp.send` / `call` now always go through): a timer task races the chain, and whichever settles first cancels the other, so the timer never outlives the call.
- Kotlin (`PyreonHttpPipeline.run`, likewise always used by `PyreonHttp.send`): no timer of its own. Each attempt reaches the executor with `timeoutMs` set to the time LEFT (OkHttp's `callTimeout` then cuts the attempt in flight at the deadline), and a backoff wait that would end past the deadline waits only until it.

**What changes for existing native apps (why minor):**

- **iOS: every lowered request now has a hard 30-second deadline by default, the web's.** A lowered endpoint call that never sets `timeout` carries the web client's default, 30 000 ms. On iOS that value used to be `URLRequest.timeoutInterval`, Apple's IDLE timeout: an upload or download that kept transferring could run for minutes. It is now the deadline for the whole call, so a transfer that takes longer than 30 seconds fails with `PyreonHttpTimeoutError`, exactly as it does on the web. Give long transfers their own `timeout` (on the call, the endpoint declaration or the client, e.g. `timeout: 300_000`), or `timeout: false` for none. Android is unaffected by this part: OkHttp's `callTimeout` already ended each attempt at the same value.
- A request that is retried (or waits for a backoff) can now fail sooner than before: it fails when the call's total time reaches `timeout`, where before each attempt had the full `timeout` of its own. The error a timed-out call rejects with is now `PyreonHttpTimeoutError` (Swift: it was `URLError.timedOut`; Kotlin: OkHttp's `InterruptedIOException`, which `PyreonHttpTimeoutError` extends). Kotlin measures the deadline on a monotonic clock (`PyreonHttpPipelineEnv.clock`, `System.nanoTime()`), and an `InterruptedIOException` that arrives before the deadline (a thread interrupt) is rethrown as it is, not reported as the timeout. `@pyreon/http`'s docs and manifest no longer describe the native deadline as per attempt.
