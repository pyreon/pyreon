// PyreonBackgroundTasks — the SwiftUI side of `useBackgroundTasks()` (BG-1).
// Mirrors the web hook and the Kotlin `PyreonBackgroundTasks` member for member:
//
//     bg.schedule(name, run)                    // once, as soon as allowed
//     bg.schedulePeriodic(name, minutes, run)   // every `minutes` (>= 15)
//     bg.cancel(name)
//     bg.isScheduled(name)                      // reactive
//     bg.runs / bg.lastRun                      // reactive
//
// ## What iOS runs a task with — a NAMED limitation, not background execution
//
// iOS background execution is `BGTaskScheduler`: an Info.plist allow-list
// (`BGTaskSchedulerPermittedIdentifiers`), registration before the app finishes
// launching, and the system deciding when (if ever) to wake the app. The
// Simulator never runs a BGTask on its own, so no credential-free test could
// prove that path, and a lowering nobody can test is a silent no-op waiting to
// happen. This container therefore runs a task IN-PROCESS: a one-off task on
// the next main-queue turn, a periodic one on a main-run-loop timer, for as
// long as the scheduling screen is on screen (`stop()` runs on disappear and
// cancels them, as the web hook's cleanup does). The compiler names this when
// it lowers `useBackgroundTasks()` for Swift, so the gap is never silent.
//
// The scheduling seam (`PyreonTaskRunner`) is injectable so the state machine
// is synchronously testable; the default is the main queue / main run loop.

import Foundation
import Observation

/// What actually runs a task. `runSoon` runs `work` once, later on the main
/// thread; `every` runs it every `seconds` until the returned cancel is called.
public protocol PyreonTaskRunner {
    func runSoon(_ work: @escaping () -> Void) -> () -> Void
    func every(_ seconds: Double, _ work: @escaping () -> Void) -> () -> Void
}

/// The default runner: the main queue and a main-run-loop timer.
public struct PyreonMainQueueTaskRunner: PyreonTaskRunner {
    public init() {}

    public func runSoon(_ work: @escaping () -> Void) -> () -> Void {
        let item = DispatchWorkItem(block: work)
        DispatchQueue.main.async(execute: item)
        return { item.cancel() }
    }

    public func every(_ seconds: Double, _ work: @escaping () -> Void) -> () -> Void {
        let timer = Timer(timeInterval: seconds, repeats: true) { _ in work() }
        RunLoop.main.add(timer, forMode: .common)
        return { timer.invalidate() }
    }
}

/// Observable named-task container — the SwiftUI half of `useBackgroundTasks`.
@available(iOS 17.0, macOS 14.0, *)
@Observable
public final class PyreonBackgroundTasks {
    /// WorkManager's minimum periodic interval, applied on every target so the three agree.
    public static let minimumPeriodicMinutes = 15

    /// Completed task runs in this session.
    public private(set) var runs: Int = 0
    /// The name of the most recent completed run (`""` before any).
    public private(set) var lastRun: String = ""
    /// The names currently scheduled (a one-off leaves once it ran).
    public private(set) var scheduled: Set<String> = []

    @ObservationIgnored private let runner: PyreonTaskRunner
    @ObservationIgnored private var cancels: [String: () -> Void] = [:]

    public init(runner: PyreonTaskRunner = PyreonMainQueueTaskRunner()) {
        self.runner = runner
    }

    /// Is `name` scheduled (and, for a one-off task, not yet run)?
    public func isScheduled(_ name: String) -> Bool { scheduled.contains(name) }

    /// Run `run` once, as soon as allowed. Replaces a task of the same name.
    public func schedule(_ name: String, _ run: @escaping () -> Void) {
        unschedule(name)
        scheduled.insert(name)
        cancels[name] = runner.runSoon { [weak self] in
            guard let self else { return }
            self.cancels[name] = nil
            self.scheduled.remove(name)
            run()
            self.completed(name)
        }
    }

    /// Run `run` every `everyMinutes` (minimum 15). Replaces a task of the same name.
    public func schedulePeriodic(_ name: String, _ everyMinutes: Int, _ run: @escaping () -> Void) {
        unschedule(name)
        scheduled.insert(name)
        let minutes = max(PyreonBackgroundTasks.minimumPeriodicMinutes, everyMinutes)
        cancels[name] = runner.every(Double(minutes) * 60) { [weak self] in
            run()
            self?.completed(name)
        }
    }

    /// Unschedule `name`. A no-op when it is not scheduled.
    public func cancel(_ name: String) {
        unschedule(name)
    }

    /// The screen went away: cancel every task it scheduled (the web hook's cleanup).
    public func stop() {
        for cancel in cancels.values { cancel() }
        cancels.removeAll()
        scheduled.removeAll()
    }

    private func unschedule(_ name: String) {
        cancels.removeValue(forKey: name)?()
        scheduled.remove(name)
    }

    private func completed(_ name: String) {
        runs += 1
        lastRun = name
    }
}
