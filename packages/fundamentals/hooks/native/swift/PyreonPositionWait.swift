// PyreonPositionWait — the `timeout` of `useGeolocation`: how long a watch waits for its first position.
// Mirror of PyreonPositionWait.kt. The clock is injected, so the rules are tested without waiting.

import Foundation

final class PyreonPositionWait {
    /// The longest wait a browser's timer takes, in milliseconds.
    private static let longest = 2_147_483_647.0

    private let timeout: Double?
    private let scheduler: PyreonScheduler
    private var token: Int?
    private var waiting = false

    init(timeout: Double?, scheduler: PyreonScheduler) {
        self.timeout = timeout
        self.scheduler = scheduler
    }

    /// The watch starts and has no position yet.
    func begin() {
        end()
        waiting = true
    }

    /// Count from now and call `expired` once `timeout` has passed. The time a person needs to answer the permission
    /// prompt does not count, so this is called when the app may read the location.
    func run(_ expired: @escaping () -> Void) {
        guard waiting, token == nil, let timeout, timeout.isFinite else { return }
        token = scheduler.schedule(after: Int(min(max(timeout, 0), Self.longest))) { [weak self] in
            guard let self, self.waiting else { return }
            self.end()
            expired()
        }
    }

    /// The permission is gone: stop counting. `run` starts again.
    func pause() {
        if let token { scheduler.cancel(token) }
        token = nil
    }

    /// A position or an error arrived, or the watch ended.
    func end() {
        pause()
        waiting = false
    }
}
