// BackgroundTasksUITests — named deferred work on iOS (BG-1). The Android twin
// is BackgroundTasksInstrumentedTest.kt; the page is src/BackgroundPage.tsx.
//
// What iOS does is a NAMED limitation (the compiler warns when it lowers
// `useBackgroundTasks()` for Swift): tasks run in-process, a one-off on the
// next main-queue turn and a periodic one on a run-loop timer, while the
// screen is shown; BGTaskScheduler is not used. This suite proves that lowering
// is a real behaviour and not a silent no-op: the one-off task's handler runs
// exactly once and the counters say so, and a periodic task can be scheduled
// and cancelled. (A 15-minute period is not waited out here; the period itself
// is held by the runtime's own tests.)

import XCTest

private extension XCUIElement {
    /// `waitForExistence(timeout:)` without its one-second first poll (see
    /// `PyreonRouterDemoUITests.swift`).
    func waitToExist(timeout: TimeInterval) -> Bool {
        if exists { return true }
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            RunLoop.current.run(until: Date().addingTimeInterval(0.1))
            if exists { return true }
        }
        return false
    }
}

final class BackgroundTasksUITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchFresh()
        XCTAssertTrue(app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30), "Home page did not render")
        XCUIDevice.shared.system.open(try XCTUnwrap(URL(string: "pyreondemo://background")))
        XCTAssertTrue(app.otherElements["background-page"].firstMatch.waitToExist(timeout: 20), "Background page did not open")
    }

    override func tearDownWithError() throws {
        app.terminate()
    }

    private func label(_ id: String) -> String {
        app.staticTexts[id].firstMatch.label
    }

    private func page() -> String {
        ["bg-runs", "bg-last", "bg-synced", "bg-sync-state", "bg-refresh-state"].map(label).joined(separator: " | ")
    }

    /// Waits until `id` reads `expected`; fails with the whole page's state, not just the expectation.
    private func waitForLabel(_ id: String, _ expected: String, timeout: TimeInterval = 10, file: StaticString = #filePath, line: UInt = #line) {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if label(id) == expected { return }
            RunLoop.current.run(until: Date().addingTimeInterval(0.1))
        }
        XCTFail("timed out waiting for \(id) == \"\(expected)\" — page: \(page())", file: file, line: line)
    }

    func test_aOneOffTaskRunsOnceInProcess() {
        XCTAssertEqual(page(), "Runs: 0 | Last: none | Synced: 0 | Sync: idle | Refresh: idle", "the page did not start clean")
        app.buttons["bg-schedule"].firstMatch.tapWhenReady()
        waitForLabel("bg-synced", "Synced: 1")
        XCTAssertEqual(label("bg-runs"), "Runs: 1")
        XCTAssertEqual(label("bg-last"), "Last: sync")
        XCTAssertEqual(label("bg-sync-state"), "Sync: idle", "a one-off task is no longer scheduled after it ran")
        // Exactly once: nothing runs it again.
        RunLoop.current.run(until: Date().addingTimeInterval(1))
        XCTAssertEqual(label("bg-synced"), "Synced: 1", "the one-off handler ran more than once")
    }

    func test_aPeriodicTaskIsScheduledUntilCancelled() {
        app.buttons["bg-periodic"].firstMatch.tapWhenReady()
        waitForLabel("bg-refresh-state", "Refresh: scheduled")
        XCTAssertEqual(label("bg-runs"), "Runs: 0", "a periodic task ran before its first period")
        app.buttons["bg-cancel"].firstMatch.tapWhenReady()
        waitForLabel("bg-refresh-state", "Refresh: idle")
    }
}
