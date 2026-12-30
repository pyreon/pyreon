// The options of useGeolocation, useWebSocket and useClipboard. Mirror of the option tests in PyreonGeolocationTest.kt and
// PyreonWebSocketTest.kt. NOT @main: PyreonBluetoothTests owns this directory's entry point and calls runAll().

import CoreLocation
import Foundation

/// A clock the test moves: it fires what is due, in milliseconds.
final class PositionClock: PyreonScheduler {
    private var now = 0
    private var next = 0
    private var work: [Int: (due: Int, run: () -> Void)] = [:]
    var waiting: Int { work.count }

    func schedule(after milliseconds: Int, _ run: @escaping () -> Void) -> Int {
        next += 1
        work[next] = (now + milliseconds, run)
        return next
    }

    func cancel(_ token: Int) { work[token] = nil }

    func pass(_ milliseconds: Int) {
        now += milliseconds
        for (token, item) in work.sorted(by: { $0.key < $1.key }) where item.due <= now {
            work[token] = nil
            item.run()
        }
    }
}

@available(iOS 17.0, macOS 14.0, *)
struct PyreonHookOptionsTests {
    static func check(_ c: Bool, _ m: String) { if !c { fatalError("PyreonHookOptionsTests: \(m)") } }

    static func runAll() {
        waitExpiresOnce()
        waitEndsWithAPosition()
        waitCountsFromThePermission()
        waitWithoutATimeout()
        geolocationTimeout()
        geolocationAccuracyAndAge()
        webSocketKeepsTheNewest()
        clipboardTimeout()
        print("[PyreonHookOptionsTests] all assertions passed")
    }

    static func waitExpiresOnce() {
        let clock = PositionClock()
        let wait = PyreonPositionWait(timeout: 5000, scheduler: clock)
        var expired = 0
        wait.begin()
        wait.run { expired += 1 }
        wait.run { expired += 1 }
        clock.pass(4999)
        check(expired == 0, "not before the timeout")
        clock.pass(1)
        check(expired == 1, "once, after the timeout")
        wait.run { expired += 1 }
        clock.pass(60_000)
        check(expired == 1, "not again without another begin()")
    }

    static func waitEndsWithAPosition() {
        let clock = PositionClock()
        let wait = PyreonPositionWait(timeout: 5000, scheduler: clock)
        wait.begin()
        wait.run { check(false, "a wait that ended does not expire") }
        wait.end()
        check(clock.waiting == 0, "end() leaves no timer behind")
        clock.pass(60_000)
    }

    static func waitCountsFromThePermission() {
        let clock = PositionClock()
        let wait = PyreonPositionWait(timeout: 5000, scheduler: clock)
        var expired = 0
        wait.begin()
        clock.pass(60_000)
        wait.run { expired += 1 }
        clock.pass(3000)
        wait.pause()
        clock.pass(60_000)
        check(expired == 0, "paused while the app may not read the location")
        wait.run { expired += 1 }
        clock.pass(5000)
        check(expired == 1, "the whole timeout runs after the permission")
    }

    static func waitWithoutATimeout() {
        let clock = PositionClock()
        for none in [nil, Double.infinity, Double.nan] as [Double?] {
            let wait = PyreonPositionWait(timeout: none, scheduler: clock)
            wait.begin()
            wait.run {}
            check(clock.waiting == 0, "no timer for timeout \(String(describing: none))")
        }
        // Past what an integer of milliseconds holds: the longest wait of a browser's timer.
        let longest = PyreonPositionWait(timeout: 1e300, scheduler: clock)
        longest.begin()
        longest.run {}
        clock.pass(2_147_483_647)
        check(clock.waiting == 0, "a huge timeout is the longest one")
    }

    static func geolocationTimeout() {
        let clock = PositionClock()
        let geo = PyreonGeolocation(timeout: 5000, scheduler: clock)
        geo.waitForPosition(true)
        check(clock.waiting == 0, "nothing waits before start()")
        // What start() does first; the real start() would ask this Mac for its location.
        geo.begin()
        geo.waitForPosition(true)
        clock.pass(5000)
        check(geo.error is PyreonGeolocationTimeout, "the timeout sets error")
        check(geo.error?.localizedDescription == "[Pyreon] useGeolocation: no position within 5000 ms", "the message names the time")
        check(PyreonGeolocationTimeout(milliseconds: 1e30).localizedDescription.hasSuffix("within 2147483647 ms"), "a huge time has a message too")
        geo.stop()
        check(geo.error is PyreonGeolocationTimeout, "stop() keeps error")
        geo.begin()
        check(geo.error == nil, "a new start() has no error yet")
        geo.waitForPosition(true)
        geo.waitForPosition(false)
        check(clock.waiting == 0, "no timer while the app may not read the location")
    }

    static func geolocationAccuracyAndAge() {
        check(PyreonGeolocation().desiredAccuracy == nil, "CoreLocation's own accuracy stays")
        check(PyreonGeolocation(enableHighAccuracy: true).desiredAccuracy == kCLLocationAccuracyBest, "true: the best accuracy")
        check(PyreonGeolocation(enableHighAccuracy: false).desiredAccuracy == kCLLocationAccuracyHundredMeters, "false: about a hundred metres")
        check(PyreonGeolocation().accepts(age: 1e9), "without maximumAge every position is taken")
        let minute = PyreonGeolocation(maximumAge: 60_000)
        check(minute.accepts(age: 60_000) && !minute.accepts(age: 60_001), "maximumAge is the oldest age taken")
        for none in [0.0, -5.0] {
            let geo = PyreonGeolocation(maximumAge: none)
            check(geo.accepts(age: 0) && geo.accepts(age: -10) && !geo.accepts(age: 1), "maximumAge \(none) takes only a new position")
        }
    }

    static func webSocketKeepsTheNewest() {
        func kept(_ max: Double?) -> [String] {
            let ws = PyreonWebSocket(maxMessages: max)
            for frame in ["a", "b", "c"] { ws.received(frame) }
            check(ws.lastMessage == "c", "lastMessage is the newest frame")
            return ws.messages
        }
        check(kept(2) == ["b", "c"], "maxMessages keeps the newest frames")
        check(kept(3) == ["a", "b", "c"], "as many frames as maxMessages stay")
        check(kept(0).isEmpty && kept(-1).isEmpty, "0 keeps none")
        check(kept(nil) == ["a", "b", "c"], "without maxMessages every frame stays")
    }

    static func clipboardTimeout() {
        check(PyreonClipboard().timeout == 2_000_000_000, "two seconds by default")
        check(PyreonClipboard(timeoutMs: nil).timeout == 2_000_000_000, "two seconds when the option is nil")
        check(PyreonClipboard(timeoutMs: 500).timeout == 500_000_000, "the app's own time")
        check(PyreonClipboard(timeoutMs: -1).timeout == 0 && PyreonClipboard(timeoutMs: .nan).timeout == 0, "never below zero")
        check(PyreonClipboard(timeoutMs: .infinity).timeout == 2_147_483_647_000_000, "never past the longest timer")
    }
}
