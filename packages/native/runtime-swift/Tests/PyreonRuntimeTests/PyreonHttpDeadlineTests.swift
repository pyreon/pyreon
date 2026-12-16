// The request deadline covers the WHOLE call, as `@pyreon/http`'s `timeout` does on the web (#4978): every attempt
// `retry` makes and every backoff wait count against it, the attempt in flight is cancelled when it passes, the call
// fails with the web's `TimeoutError`, and the timer never outlives the call. The Kotlin twin is PyreonHttpTest.kt's
// `testDeadline*`.
//
// Time is VIRTUAL: the pipeline's `sleep` (the timer and the backoff) and the fake transport's latency wait on a
// clock the test advances, so nothing here sleeps for the durations it asserts.

import Foundation
import XCTest
@testable import PyreonRuntime

/// A clock whose sleepers wake only when the test advances it, earliest first. A cancelled sleeper is removed and
/// throws `CancellationError`, as `Task.sleep` does, so a cancelled timer leaves nothing pending.
private final class VirtualClock: @unchecked Sendable {
    private let lock = NSLock()
    private var current: Double = 0
    private var waiters: [(at: Double, id: Int, wake: CheckedContinuation<Void, Error>)] = []
    private var cancelledEarly: Set<Int> = []
    private var nextId = 0

    var now: Double { lock.withLock { current } }
    var pending: Int { lock.withLock { waiters.count } }

    func sleep(_ ms: Double) async throws {
        let id = lock.withLock { () -> Int in
            nextId += 1
            return nextId
        }
        try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { (wake: CheckedContinuation<Void, Error>) in
                lock.withLock {
                    if cancelledEarly.remove(id) != nil {
                        wake.resume(throwing: CancellationError())
                    } else {
                        waiters.append((current + max(ms, 0), id, wake))
                    }
                }
            }
        } onCancel: {
            lock.withLock {
                if let i = waiters.firstIndex(where: { $0.id == id }) {
                    waiters.remove(at: i).wake.resume(throwing: CancellationError())
                } else {
                    cancelledEarly.insert(id)
                }
            }
        }
    }

    /// Wake the earliest sleeper; the clock moves to its wake-up time.
    func advance() {
        lock.withLock {
            guard let i = waiters.indices.min(by: { waiters[$0].at < waiters[$1].at }) else { return }
            let w = waiters.remove(at: i)
            current = max(current, w.at)
            w.wake.resume()
        }
    }

    func env() -> PyreonHttpPipelineEnv {
        PyreonHttpPipelineEnv(
            sleep: { try await self.sleep($0) },
            random: { 0.5 },
            now: { self.now },
            log: { _, _ in },
            isDebug: false
        )
    }
}

private final class Counter: @unchecked Sendable {
    private let lock = NSLock()
    private var n = 0
    var value: Int { lock.withLock { n } }
    /// Count one and return the new count.
    func next() -> Int { lock.withLock { n += 1; return n } }
}

private final class Flag: @unchecked Sendable {
    private let lock = NSLock()
    private var value = false
    var isSet: Bool { lock.withLock { value } }
    func set() { lock.withLock { value = true } }
}

/// Run `body` and advance `clock` whenever the call is idle: every live task of the call (the chain, and the timer
/// when there is a deadline) is waiting on the clock, i.e. `sleepers` are pending. Returns the call's result.
///
/// A call that never reaches `sleepers` (a pipeline with no timer where one is expected) would spin here forever, so
/// a pending set that has not changed for 2 s of real time is advanced anyway: the spec then FAILS on its
/// assertions instead of hanging. A correct pipeline never gets near it.
private func drive(
    _ clock: VirtualClock,
    sleepers: Int,
    _ body: @escaping @Sendable () async throws -> PyreonHttpResponse
) async -> Result<PyreonHttpResponse, Error> {
    let done = Flag()
    let task = Task { () -> PyreonHttpResponse in
        defer { done.set() }
        return try await body()
    }
    var stalledSince = Date()
    var last = -1
    while !done.isSet {
        let pending = clock.pending
        if pending != last {
            last = pending
            stalledSince = Date()
        }
        if pending >= sleepers || (pending > 0 && Date().timeIntervalSince(stalledSince) > 2) {
            clock.advance()
            last = -1
        } else {
            await Task.yield()
        }
    }
    return await task.result
}

/// A transport whose every attempt takes `latency` virtual ms, then answers `statuses[attempt]` (`-1` = a network
/// failure). It records the attempts it started and whether one was cancelled mid-flight.
private final class SlowTransport: @unchecked Sendable {
    let clock: VirtualClock
    let latency: Double
    let statuses: [Int]
    private let lock = NSLock()
    private var started = 0
    private var cancelled = 0
    var attempts: Int { lock.withLock { started } }
    var cancellations: Int { lock.withLock { cancelled } }

    init(_ clock: VirtualClock, latency: Double, _ statuses: Int...) {
        self.clock = clock
        self.latency = latency
        self.statuses = statuses
    }

    func send(_ request: PyreonHttpRequest) async throws -> PyreonHttpResponse {
        let n = lock.withLock { () -> Int in
            started += 1
            return started - 1
        }
        do {
            try await clock.sleep(latency)
        } catch {
            lock.withLock { cancelled += 1 }
            throw URLError(.cancelled)
        }
        let status = statuses[min(n, statuses.count - 1)]
        if status < 0 { throw URLError(.notConnectedToInternet) }
        return PyreonHttpResponse(status: status)
    }
}

final class PyreonHttpDeadlineTests: XCTestCase {
    /// The web's message, byte for byte (`TimeoutError` in packages/fundamentals/http/src/errors.ts; the http package's
    /// abort-reason.test.ts pins the same string).
    func testTimeoutErrorIsTheWebTimeoutError() {
        let e = PyreonHttpTimeoutError(timeoutMs: 1000, method: "GET", url: "https://u:p@a.dev/x?token=s#f")
        XCTAssertEqual(e.message, "[Pyreon] GET https://a.dev/x timed out after 1000ms. Pass `timeout` to raise it, or `timeout: false` to disable.")
        XCTAssertEqual(e.name, "TimeoutError")
        XCTAssertEqual(String(describing: e), "TimeoutError: \(e.message)")
        XCTAssertEqual((e as Error as? LocalizedError)?.errorDescription, e.message, "error.message reads the message")
        XCTAssertEqual(PyreonHttpTimeoutError(timeoutMs: 1.5, method: "GET", url: "/x").message.contains("after 1.5ms"), true)
        XCTAssertTrue(PyreonHttpPipeline.isTimeout(e), "retry never replays it")
    }

    /// The live sleep's milliseconds → nanoseconds conversion never traps: `UInt64(ms * 1_000_000)` did for a
    /// `timeout` past ~1.8e13 ms (`Number.MAX_SAFE_INTEGER` is 9e15), for infinity and for NaN.
    func testSleepNanosecondsAreClamped() {
        XCTAssertEqual(PyreonHttpPipelineEnv.nanoseconds(25), 25_000_000)
        XCTAssertEqual(PyreonHttpPipelineEnv.nanoseconds(0.5), 500_000)
        let cap = UInt64(Double(UInt64.max / 1_000_000) * 1_000_000)
        XCTAssertEqual(PyreonHttpPipelineEnv.nanoseconds(9_007_199_254_740_991), cap)
        XCTAssertEqual(PyreonHttpPipelineEnv.nanoseconds(.infinity), cap)
        XCTAssertEqual(PyreonHttpPipelineEnv.nanoseconds(.nan), 0)
        XCTAssertEqual(PyreonHttpPipelineEnv.nanoseconds(-5), 0)
    }

    func testDeadlineCoversRetriesAndBackoff() async throws {
        // Attempt 1 fails at 300; the backoff is 750 (attempt 1, random 0.5), so the 1000 ms deadline passes DURING
        // the backoff. Per attempt (before #4978) the call went on: 300 + 750 + 300 + 1500 + 300 = 3150 ms, then failed
        // with the network error.
        let clock = VirtualClock()
        let t = SlowTransport(clock, latency: 300, -1, -1, -1)
        let result = await drive(clock, sleepers: 2) {
            try await PyreonHttpPipeline.run(
                PyreonHttpRequest(url: "https://a.dev/x", timeoutMs: 1000),
                middleware: [.retry(PyreonRetryPolicy())],
                env: clock.env()
            ) { try await t.send($0) }
        }
        guard case let .failure(error) = result else { return XCTFail("the call must time out, got \(result)") }
        XCTAssertEqual(error as? PyreonHttpTimeoutError, PyreonHttpTimeoutError(timeoutMs: 1000, method: "GET", url: "https://a.dev/x"))
        XCTAssertEqual(clock.now, 1000, "it fails AT the deadline, not after the next attempt")
        XCTAssertEqual(t.attempts, 1, "no attempt starts after the deadline")
        XCTAssertEqual(clock.pending, 0, "the backoff wait was cancelled, and nothing is left waiting")
    }

    func testDeadlineCancelsTheAttemptInFlight() async throws {
        // Attempt 1 fails at 300, the backoff ends at 1050, attempt 2 is in flight when the 2000 ms deadline passes.
        let clock = VirtualClock()
        let t = SlowTransport(clock, latency: 5000, 200)
        let first = SlowTransport(clock, latency: 300, -1)
        let calls = Counter()
        let result = await drive(clock, sleepers: 2) {
            try await PyreonHttpPipeline.run(
                PyreonHttpRequest(url: "https://a.dev/x", timeoutMs: 2000),
                middleware: [.retry(PyreonRetryPolicy())],
                env: clock.env()
            ) { req in try await (calls.next() == 1 ? first : t).send(req) }
        }
        guard case let .failure(error) = result else { return XCTFail("the call must time out, got \(result)") }
        XCTAssertTrue(error is PyreonHttpTimeoutError, "\(error)")
        XCTAssertEqual(clock.now, 2000)
        XCTAssertEqual(t.attempts, 1)
        XCTAssertEqual(t.cancellations, 1, "the attempt in flight is cancelled, not left running")
        XCTAssertEqual(clock.pending, 0)
    }

    func testDeadlineThatIsNotReachedClearsItsTimer() async throws {
        let clock = VirtualClock()
        let t = SlowTransport(clock, latency: 300, 503, 200)
        let result = await drive(clock, sleepers: 2) {
            try await PyreonHttpPipeline.run(
                PyreonHttpRequest(url: "https://a.dev/x", timeoutMs: 30_000),
                middleware: [.retry(PyreonRetryPolicy())],
                env: clock.env()
            ) { try await t.send($0) }
        }
        XCTAssertEqual(try result.get().status, 200)
        XCTAssertEqual(clock.now, 1350, "300 + 750 backoff + 300")
        XCTAssertEqual(clock.pending, 0, "the timer is cancelled when the call settles (leak class I)")
    }

    func testNoTimeoutNoDeadline() async throws {
        // Without `timeoutMs` nothing changes: no timer, so the only sleeper is the chain.
        let clock = VirtualClock()
        let t = SlowTransport(clock, latency: 60_000, 200)
        let result = await drive(clock, sleepers: 1) {
            try await PyreonHttpPipeline.run(
                PyreonHttpRequest(url: "https://a.dev/x"), middleware: [], env: clock.env()
            ) { try await t.send($0) }
        }
        XCTAssertEqual(try result.get().status, 200)
        XCTAssertEqual(clock.now, 60_000)
        XCTAssertEqual(clock.pending, 0)
    }

    func testAPlatformTimeoutUnderTheDeadlineIsTheDeadline() async throws {
        // Apple's idle timeout is the same `timeoutMs`: when it fires first it surfaces as the call's TimeoutError, and
        // `retry` does not replay it.
        let clock = VirtualClock()
        let attempts = Counter()
        let result = await drive(clock, sleepers: 2) {
            try await PyreonHttpPipeline.run(
                PyreonHttpRequest(url: "https://a.dev/x", timeoutMs: 1000),
                middleware: [.retry(PyreonRetryPolicy())],
                env: clock.env()
            ) { _ in
                _ = attempts.next()
                throw URLError(.timedOut)
            }
        }
        guard case let .failure(error) = result else { return XCTFail("the call must time out") }
        XCTAssertTrue(error is PyreonHttpTimeoutError, "\(error)")
        XCTAssertEqual(attempts.value, 1)
        XCTAssertEqual(clock.pending, 0)
    }

    func testCallerCancellationIsACancellationNotATimeout() async throws {
        let clock = VirtualClock()
        let t = SlowTransport(clock, latency: 5000, 200)
        let task = Task {
            try await PyreonHttpPipeline.run(
                PyreonHttpRequest(url: "https://a.dev/x", timeoutMs: 1000), middleware: [], env: clock.env()
            ) { try await t.send($0) }
        }
        // The chain and the timer are both waiting (or, with no timer, the chain alone for 2 s: then the spec fails below).
        let start = Date()
        while clock.pending < 2 && !(clock.pending == 1 && Date().timeIntervalSince(start) > 2) { await Task.yield() }
        task.cancel()
        let result = await task.result
        guard case let .failure(error) = result else { return XCTFail("the call must fail") }
        XCTAssertFalse(error is PyreonHttpTimeoutError, "\(error)")
        XCTAssertTrue(PyreonHttpPipeline.isAbort(error), "\(error)")
        XCTAssertEqual(clock.now, 0)
        XCTAssertEqual(clock.pending, 0)
    }
}
