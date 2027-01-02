import Foundation

/// The user who is signed in, for whatever ends with them.
///
/// `auth.signOut()` says that they have left. What was started for them says here how it ends:
///
///     let settled = PyreonUser.untilSignOut { … }
///     …
///     settled()   // It ended by itself.
public enum PyreonUser {
    /// What is still running, behind one lock: the state is reached only through it, which makes it safe to share.
    private final class PyreonUserRunning: @unchecked Sendable {
        let lock = NSLock()
        var last = 0
        var signOuts = 0
        var ends: [Int: () -> Void] = [:]
    }
    private static let running = PyreonUserRunning()

    /// Runs `end` when the user signs out, unless the returned function was called before.
    public static func untilSignOut(_ end: @escaping () -> Void) -> () -> Void {
        running.lock.lock()
        defer { running.lock.unlock() }
        running.last += 1
        let mine = running.last
        running.ends[mine] = end

        return {
            running.lock.lock()
            defer { running.lock.unlock() }
            running.ends[mine] = nil
        }
    }

    /// The user has signed out: ends what was started for them, the oldest first. Call it on the main thread.
    public static func signedOut() {
        running.lock.lock()
        let ends = running.ends.sorted { $0.key < $1.key }.map(\.value)
        running.ends = [:]
        running.signOuts += 1
        running.lock.unlock()
        for end in ends { end() }
    }

    /// How often a user has signed out. A value that was read before counts only while this is the same.
    public static var signOuts: Int {
        running.lock.lock()
        defer { running.lock.unlock() }

        return running.signOuts
    }

    /// How much is still running, for tests and diagnostics.
    public static var runningCount: Int {
        running.lock.lock()
        defer { running.lock.unlock() }

        return running.ends.count
    }
}
