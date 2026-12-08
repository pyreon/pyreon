// The release crash lane's hook into this app (CRA-5). Inert unless the app is
// launched with `-PyreonReleaseCrashProof`, and present in the RELEASE build on
// purpose: the lane proves that a crash in an optimized Release build is
// captured by useCrashReporter() and symbolicates back to source names with
// `pyreon-native symbolicate` and the build's dSYM
// (examples/native-todomvc/scripts/release-crash-ios.sh).
//
// The crash waits for the reporter: `useCrashReporter()` installs its
// NSException handler when the app's root view appears, so this polls until a
// handler is installed and only then raises, from this file's code, on the main
// thread. An example-app test hook; a shipping app has none.

import Foundation

enum ReleaseCrashLane {
    static let argument = "-PyreonReleaseCrashProof"

    static func armIfRequested() {
        guard ProcessInfo.processInfo.arguments.contains(argument) else { return }
        let deadline = Date().addingTimeInterval(20)
        Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { timer in
            let installed = NSGetUncaughtExceptionHandler() != nil
            guard installed || Date() > deadline else { return }
            timer.invalidate()
            raiseForTheReleaseCrashLane(reporterInstalled: installed)
        }
    }

    @inline(never)
    static func raiseForTheReleaseCrashLane(reporterInstalled: Bool) {
        NSException(
            name: NSExceptionName("PyreonReleaseCrashProof"),
            reason: reporterInstalled
                ? "raised on purpose by the release crash lane"
                : "the crash reporter never installed its handler",
            userInfo: nil
        ).raise()
    }
}
