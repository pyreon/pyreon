// Executable checks for PyreonBackgroundTasks — the iOS half of
// `useBackgroundTasks()` (BG-1). NOT @main: PyreonBluetoothTests owns this
// directory's entry point and calls runAll().
//
// A manual runner stands in for the main queue, so each run happens exactly
// when the test says. What iOS does NOT do (BGTaskScheduler) is a named
// compiler warning, not something to test here.

import Foundation

final class ManualTaskRunner: PyreonTaskRunner {
    var soon: [(id: Int, work: () -> Void)] = []
    var periodic: [(id: Int, seconds: Double, work: () -> Void)] = []
    private var next = 0

    func runSoon(_ work: @escaping () -> Void) -> () -> Void {
        next += 1
        let id = next
        soon.append((id, work))
        return { [weak self] in self?.soon.removeAll { $0.id == id } }
    }

    func every(_ seconds: Double, _ work: @escaping () -> Void) -> () -> Void {
        next += 1
        let id = next
        periodic.append((id, seconds, work))
        return { [weak self] in self?.periodic.removeAll { $0.id == id } }
    }

    func drainSoon() {
        let pending = soon
        soon.removeAll()
        for p in pending { p.work() }
    }
}

@available(iOS 17.0, macOS 14.0, *)
enum PyreonBackgroundTasksTests {
    static func expect(_ cond: Bool, _ what: String) {
        if !cond {
            FileHandle.standardError.write("FAIL: PyreonBackgroundTasksTests: \(what)\n".data(using: .utf8)!)
            exit(1)
        }
    }

    static func runAll() {
        oneOffRunsOnceLater()
        rescheduleReplaces()
        periodicClampsAndRepeats()
        stopCancelsEverything()
        print("PyreonBackgroundTasksTests: ok")
    }

    static func oneOffRunsOnceLater() {
        let runner = ManualTaskRunner()
        let bg = PyreonBackgroundTasks(runner: runner)
        var hits = 0
        bg.schedule("sync") { hits += 1 }
        expect(hits == 0, "schedule defers the run")
        expect(bg.isScheduled("sync"), "scheduled until it runs")
        runner.drainSoon()
        expect(hits == 1, "the handler ran once")
        expect(bg.runs == 1 && bg.lastRun == "sync", "runs/lastRun after the run: \(bg.runs) \(bg.lastRun)")
        expect(!bg.isScheduled("sync"), "a one-off leaves once it ran")
    }

    static func rescheduleReplaces() {
        let runner = ManualTaskRunner()
        let bg = PyreonBackgroundTasks(runner: runner)
        var seen: [String] = []
        bg.schedule("job") { seen.append("first") }
        bg.schedule("job") { seen.append("second") }
        runner.drainSoon()
        expect(seen == ["second"], "the newest handler wins: \(seen)")
    }

    static func periodicClampsAndRepeats() {
        let runner = ManualTaskRunner()
        let bg = PyreonBackgroundTasks(runner: runner)
        var hits = 0
        bg.schedulePeriodic("refresh", 5) { hits += 1 }
        expect(runner.periodic.count == 1 && runner.periodic[0].seconds == 15 * 60, "the interval is clamped to 15 min")
        runner.periodic[0].work()
        runner.periodic[0].work()
        expect(hits == 2 && bg.runs == 2, "periodic runs repeatedly")
        expect(bg.isScheduled("refresh"), "a periodic task stays scheduled")
        bg.cancel("refresh")
        expect(runner.periodic.isEmpty && !bg.isScheduled("refresh"), "cancel stops the timer")
    }

    static func stopCancelsEverything() {
        let runner = ManualTaskRunner()
        let bg = PyreonBackgroundTasks(runner: runner)
        var hits = 0
        bg.schedule("a") { hits += 1 }
        bg.schedulePeriodic("b", 30) { hits += 1 }
        bg.stop()
        expect(runner.soon.isEmpty && runner.periodic.isEmpty, "stop() cancels every pending run")
        expect(!bg.isScheduled("a") && !bg.isScheduled("b"), "stop() unschedules every name")
        expect(hits == 0, "nothing ran")
    }
}
