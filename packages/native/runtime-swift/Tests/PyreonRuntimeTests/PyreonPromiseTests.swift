// PyreonPromise must do what JavaScript's `Promise` does. The order of the lines is the contract: every list below is
// what the same program logs in a browser. The Kotlin twin is PyreonPromiseTest.kt.

import XCTest
@testable import PyreonRuntime

private struct Refused: LocalizedError {
    let message: String
    var errorDescription: String? { message }
    init(_ message: String) { self.message = message }
}

@MainActor
final class PyreonPromiseTests: XCTestCase {
    private var log: [String] = []

    private func two() -> PyreonPromise<Int> {
        log.append("work")
        return PyreonPromise {
            try await PyreonPromise.resolve(1).wait()
            self.log.append("done")
            return 2
        }
    }

    private func fails() -> PyreonPromise<Int> {
        PyreonPromise {
            try await PyreonPromise.resolve(1).wait()
            throw Refused("no")
        }
    }

    /// Waits until `count` lines are there, and long enough for one too many.
    private func expect(_ want: String..., file: StaticString = #filePath, line: UInt = #line) async throws {
        for _ in 0..<200 where log.count < want.count { try await Task.sleep(nanoseconds: 5_000_000) }
        try await Task.sleep(nanoseconds: 20_000_000)
        XCTAssertEqual(log, want, file: file, line: line)
        log = []
    }

    func testTheCallerGoesOnBeforeWhatFollowsAnAwait() async throws {
        let promise = two()
        log.append("after the call")
        log.append("got \(try await promise.wait())")
        try await expect("work", "after the call", "done", "got 2")
    }

    func testASettledPromiseIsWaitedForToo() async throws {
        let settled = PyreonPromise.resolve(1)
        PyreonPromise<Void> {
            self.log.append("one")
            try await settled.wait()
            self.log.append("three")
        }
        PyreonPromise<Void> { self.log.append("two") }
        try await expect("one", "two", "three")
        let again = try await settled.wait()
        XCTAssertEqual(again, 1)
    }

    func testAnErrorReachesTheCatch() async throws {
        do {
            defer { log.append("finally") }
            do { _ = try await fails().wait() } catch { log.append("caught \(error.localizedDescription)") }
        }
        log.append("after")
        try await expect("caught no", "finally", "after")
    }

    func testThenCatchFinally() async throws {
        two().then { $0 * 2 }.then { self.log.append("\($0)") }
        try await expect("work", "done", "4")
        fails().catch { error in
            self.log.append("caught \(error.localizedDescription)")
            return -1
        }.then { self.log.append("\($0)") }
        try await expect("caught no", "-1")
        PyreonPromise.resolve(1).finally { self.log.append("finally") }.then { self.log.append("passed \($0)") }
        try await expect("finally", "passed 1")
        fails().finally { self.log.append("finally") }.then({ _ in self.log.append("done") }, { self.log.append("failed \($0.localizedDescription)") })
        try await expect("finally", "failed no")
        fails().caught { _ in }.then { self.log.append($0 == nil ? "nothing" : "a value") }
        try await expect("nothing")
    }

    func testAllAndRace() async throws {
        PyreonPromise.all([two(), PyreonPromise.resolve(3)]).then { self.log.append("\($0)") }
        try await expect("work", "done", "[2, 3]")
        PyreonPromise.race([PyreonPromise<Int>(start: { _, _ in }), PyreonPromise.resolve(3)]).then { self.log.append("\($0)") }
        try await expect("3")
        PyreonPromise.all([PyreonPromise.resolve(1), fails()]).then({ self.log.append("\($0)") }, { self.log.append($0.localizedDescription) })
        try await expect("no")
        PyreonPromise<Int>.all([]).then { self.log.append("\($0)") }
        try await expect("[]")
    }

    func testNewPromise() async throws {
        PyreonPromise<Int>(start: { resolve, reject in
            resolve(1)
            resolve(2)
            reject(Refused("late"))
        }).then { self.log.append("\($0)") }
        try await expect("1")
        PyreonPromise<Int>(start: { _, _ in throw Refused("thrown") }).then({ self.log.append("\($0)") }, { self.log.append($0.localizedDescription) })
        try await expect("thrown")
        PyreonPromise.starting { resolve, _ in DispatchQueue.main.async { resolve() } }.then { self.log.append("resolved") }
        try await expect("resolved")
    }

    func testAnAwaitOfAnythingElse() async throws {
        let missing: PyreonPromise<Int>? = nil
        let none = try await pyreonAwait(missing)
        XCTAssertNil(none)
        let value = try await pyreonAwait(3)
        XCTAssertEqual(value, 3)
        let settled = try await pyreonAwait(PyreonPromise.resolve(4))
        XCTAssertEqual(settled, 4)
    }

    /// The app goes on after an error that nobody waits for, and an error that somebody asks for later is not lost.
    func testAnErrorNobodyWaitsForEndsNothing() async throws {
        let failed = fails()
        try await Task.sleep(nanoseconds: 50_000_000)
        do { _ = try await failed.wait() } catch { log.append(error.localizedDescription) }
        try await expect("no")
    }
}
