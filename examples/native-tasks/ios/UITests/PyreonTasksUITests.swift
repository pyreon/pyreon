// PyreonTasksUITests — launch + auth-gate + store mutation +
// typed-params smoke for the iOS tasks showcase. Mirror of:
//   - native-router-demo-ios's PyreonRouterDemoUITests (#1452)
//   - native-tasks/android's TasksAppInstrumentedTest
//
// Proves at real-Simulator scope, against the STORE-BACKED TasksApp
// source (Gap 4 closure — see the header of
// `examples/native-tasks/src/TasksApp.tsx`):
//
//   - App launches → login page renders
//   - Typing a username + Continue flips the store's auth flag and
//     navigates to /tasks — the per-route `beforeEnter` guard reads
//     the SAME `@Observable` store singleton and lets the route render
//   - Typing a title + Add appends to the STORE's task list (cross-
//     screen state, not component-local) and the keyed list re-renders
//   - "Open task 1" navigates to /tasks/:id — typed-params route: the
//     dispatcher constructs `TaskDetailPageParam(id:)` from the
//     matched segment (also auth-gated)
//   - "Back to tasks" returns, "Logout" flips the flag back and lands
//     on /login — the gate re-engages
//
// data-testid attrs on interactive elements in the SHARED
// `examples/native-tasks/src/TasksApp.tsx` source compile to
// `.accessibilityIdentifier()` markers on the SwiftUI views; XCUITest
// queries via app.otherElements / .buttons / .textFields with the same
// identifier strings.
//
// Status: advisory CI gate. Runs on the `native-device`-labelled PR
// path + nightly schedule. Promote to required once green across
// multiple consecutive nightly runs (Gap 7's streak prerequisite).

import UIKit
import XCTest

private extension XCUIElement {
    /// `waitForExistence(timeout:)` with the same contract and none of its
    /// flat cost: true as soon as the element exists, false at the deadline.
    ///
    /// XCTest evaluates that wait's predicate for the FIRST time one second
    /// after the call, so an element that is already on screen still costs
    /// 1.03 s. In one CI job (2026-11-17) 427 of 456 such waits were answered
    /// by that first poll and took 487 s between them. This asks at once, then
    /// ten times a second. Held for every suite by
    /// `ios-device-test-harness.test.ts`.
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

final class PyreonTasksUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    /// Poll a static text until its label CONTAINS `needle`.
    private func waitForLabelContaining(_ element: XCUIElement, _ needle: String, timeout: TimeInterval) -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if element.exists && element.label.contains(needle) { return true }
            RunLoop.current.run(until: Date().addingTimeInterval(0.2))
        }
        return element.exists && element.label.contains(needle)
    }

    /// Poll a static text's label — a state change lands a frame later than
    /// the gesture that caused it, so an immediate assert races the render.
    private func waitForLabel(_ el: XCUIElement, _ expected: String, timeout: TimeInterval) -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if el.exists && el.label == expected { return true }
            RunLoop.current.run(until: Date().addingTimeInterval(0.25))
        }
        return el.exists && el.label == expected
    }

    /// Tap an element on a long screen, scrolling the containing ScrollView
    /// ourselves rather than relying on XCUITest's scroll-to-visible.
    ///
    /// `XCUIElement.tap()` first performs `kAXScrollToVisibleAction`, and on a
    /// SwiftUI ScrollView that action fails outright:
    ///
    ///     Failed to scroll to visible (by AX action) Button, label: 'Open',
    ///     error: kAXErrorCannotComplete performing kAXScrollToVisibleAction
    ///
    /// This screen has hit it twice now, on two different elements — the sign
    /// that it is a property of the screen rather than of any one button.
    /// Wrapping the page in `<Scroll>` made the content REACHABLE; it did not
    /// make the AX action work, and those are separate things.
    ///
    /// Swiping is what a person does, and it is what XCUITest can actually
    /// perform on a SwiftUI ScrollView. Bounded rather than open-ended: a
    /// missing element must fail as "never became hittable" after a known
    /// number of swipes, not spin.
    /// Swipe until `element` is hittable, and report how many swipes it took.
    ///
    /// Separate from `tapAfterScrolling` because a COORDINATE tap needs the
    /// scrolling without the tap: `element.coordinate(withNormalizedOffset:)`
    /// is relative to the element, so it is correct once the element is on
    /// screen and meaningless before — an off-screen coordinate tap lands
    /// somewhere else entirely and reports a MISS, which reads as a broken hit
    /// test rather than a test that never touched the chart. That is exactly
    /// how the boxplot band assertion first failed on the simulator.
    /// Coordinate gestures and screenshots need the whole canvas; layout-only
    /// checks need a visible, hittable portion. Both use the same bounded scroll.
    ///
    /// Every element read here is an accessibility round trip (0.3 s on the CI
    /// runner on this screen, whose fifteen hosted WebViews make each snapshot
    /// slow), and this loop ran about forty times in one test. So a drag costs
    /// the two reads that prove the page stopped, and nothing else: the settled
    /// frame is the next attempt's frame, and the gesture points are checked as
    /// numbers against the window read once on entry. A drag itself is 3–4 s
    /// whatever its velocity, so callers visit the page in its own order.
    private func scrollGalleryOnScreen(_ element: XCUIElement, in app: XCUIApplication, fullyVisible: Bool = true, file: StaticString = #filePath, line: UInt = #line) {
        let scroll = app.scrollViews["gal-scroll"].firstMatch
        let window = app.windows.firstMatch.frame
        let top = window.minY + 100
        let bottom = window.maxY - 80
        // Start in the LEFT GUTTER, outside every chart. The
        // gallery's charts claim drags (dataZoom, brush, the roaming map, the
        // toolbox band), so a scroll that started over one panned or zoomed
        // that chart instead of scrolling the page. Which chart sat under the
        // centre depended on the scroll position, so the damage moved around:
        // the box zoom, map pan and trail checks each failed intermittently.
        let viewport = scroll.frame.intersection(window)
        let origin = app.windows.firstMatch.coordinate(withNormalizedOffset: .zero)
        func isVisible(_ frame: CGRect) -> Bool {
            if frame.isEmpty { return false }
            return fullyVisible ? window.contains(frame) : frame.intersects(window) && element.isHittable
        }
        // Whatever ran before may have left the page coasting: judge a frame
        // that has held still, never the first one read.
        var frame = waitForScrollToSettle(element, file: file, line: line)
        var frames: [CGRect] = [frame]
        var visible = isVisible(frame)
        var drags = 0
        while !visible && drags < 16 {
            // Aim at the viewport centre rather than fling a fixed distance.
            // Far-away charts make useful progress; nearby charts do not overshoot.
            let delta = (top + bottom) / 2 - frame.midY
            let distance = min(abs(delta), viewport.height * 0.6)
            var drag = delta > 0 ? distance : -distance
            let stuck = frames.count > 1 && frame == frames[frames.count - 2]
            var startPoint = CGPoint(x: window.minX + viewport.minX + viewport.width * 0.02, y: window.minY + viewport.midY - drag / 2)
            var start = origin.withOffset(CGVector(dx: startPoint.x - window.minX, dy: startPoint.y - window.minY))
            var end = origin.withOffset(CGVector(dx: startPoint.x - window.minX, dy: startPoint.y - window.minY + drag))
            // Blank padding is not hit-testable at every scroll offset. If the
            // gutter did not move, drag actual noninteractive content instead.
            if stuck, let fallback = galleryScrollOrigin(scroll, viewport: viewport, down: drag > 0) {
                drag = (drag > 0 ? 1 : -1) * min(abs(drag), fallback.room)
                start = fallback.point
                startPoint = start.screenPoint
                end = start.withOffset(CGVector(dx: 0, dy: drag))
            }
            assertPointsOnScreen([startPoint, CGPoint(x: startPoint.x, y: startPoint.y + drag)], window: window, file: file, line: line)
            // `.slow` is the only velocity that moves the page by the finger's
            // travel (340 of 350 pt measured). `.default` and `.fast` carry it
            // 1.4 and 1.75 times as far and are no quicker: the time the finger
            // saves is spent waiting for the page to stop.
            start.press(forDuration: 0.05, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.3)
            drags += 1
            frame = waitForScrollToSettle(element, file: file, line: line)
            frames.append(frame)
            visible = isVisible(frame)
        }
        XCTAssertTrue(element.exists && !frame.isEmpty && visible, "gallery target never reached required visibility (fullFrame=\(fullyVisible)): frame=\(frame), window=\(window), attempts=\(frames)", file: file, line: line)
    }

    /// Prefer ordinary Text nodes. The early gallery has only canvases, so
    /// passive fixtures without drag gestures are also safe scroll origins.
    /// Interactive charts, buttons and embedded WebViews are never candidates.
    private func galleryScrollOrigin(_ scroll: XCUIElement, viewport: CGRect, down: Bool) -> (point: XCUICoordinate, room: CGFloat)? {
        let ids = [
            "gal-grammar-pick", "gal-color-mode", "gal-toolbox-zoom", "gal-brush-count",
            "gal-series-select-datum", "gal-growth-count", "gal-flow-webview-event",
            "gal-flow-webview-events", "gal-flow-webview-selected", "gal-flow-webview-failure",
            "gal-flow-webview-reload-status", "gal-saved"
        ]
        // These GalleryPage fixtures have neither roam/zoom/brush nor a drag
        // callback. Keep this allowlist aligned with their emitted gestures.
        let passiveCharts = [
            "gal-calendar", "gal-candlestick", "gal-gantt", "gal-graph", "gal-geo-trail",
            "gal-parallel", "gal-polar", "gal-river", "gal-sunburst", "gal-tree"
        ]
        let groups = [
            scroll.staticTexts.matching(NSPredicate(format: "identifier IN %@", ids)),
            scroll.descendants(matching: .any).matching(NSPredicate(format: "identifier IN %@", passiveCharts))
        ]
        for group in groups {
            var best: XCUIElement?
            var bestRoom: CGFloat = 40
            for candidate in group.allElementsBoundByIndex {
                let frame = candidate.frame
                let room = down ? viewport.maxY - 80 - frame.midY : frame.midY - viewport.minY - 100
                if !frame.isEmpty && viewport.contains(frame) && room > bestRoom && candidate.isHittable {
                    best = candidate
                    bestRoom = room
                }
            }
            if let origin = best {
                return (origin.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)), bestRoom)
            }
        }
        return nil
    }

    /// Lifts a tap-only canvas until `point` sits well inside the window. `scrollIntoView` stops once the canvas is
    /// hittable, which can leave it at the bottom edge with the point a pixel below the window (seen on a 393x852
    /// iPhone 16). The drag starts on the canvas's own visible top strip: a canvas with only a tap gesture lets a
    /// drag through to the page's scroll view, while blank padding is not hit-testable at every offset. One measured
    /// drag, at most three times, then the caller's `assertPointsOnScreen` judges the result.
    private func liftTapOnlyCanvas(_ canvas: XCUIElement, until point: () -> XCUICoordinate, in app: XCUIApplication) {
        let window = app.windows.firstMatch.frame
        for _ in 0..<3 {
            let y = point().screenPoint.y
            if y > window.minY + 100 && y < window.maxY - 120 { return }
            let frame = canvas.frame.intersection(window)
            if frame.isEmpty { return }
            let start = app.windows.firstMatch.coordinate(withNormalizedOffset: .zero)
                .withOffset(CGVector(dx: frame.midX, dy: frame.minY + min(20, frame.height / 2)))
            let wanted = (window.minY + window.maxY) / 2 - y
            let room = y > window.midY ? -(start.screenPoint.y - window.minY - 60) : window.maxY - 60 - start.screenPoint.y
            let drag = wanted < 0 ? max(wanted, room) : min(wanted, room)
            start.press(forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 0, dy: drag)), withVelocity: .slow, thenHoldForDuration: 0.3)
            waitForScrollToSettle(canvas)
        }
    }

    /// Point checks also cover gestures that only need a visible portion of a canvas.
    /// A brush at y=60 remains reachable when its unused bottom edge is clipped.
    private func assertPointsOnScreen(_ points: [XCUICoordinate], in app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        assertPointsOnScreen(points.map(\.screenPoint), window: app.windows.firstMatch.frame, file: file, line: line)
    }

    /// The same check on points the caller already holds as numbers: an
    /// `XCUICoordinate` resolves its element again on every `screenPoint`
    /// read, and the scroll loop knows where it is about to press.
    private func assertPointsOnScreen(_ points: [CGPoint], window: CGRect, file: StaticString = #filePath, line: UInt = #line) {
        for point in points {
            XCTAssertTrue(window.contains(point), "gesture coordinate is off screen: point=\(point), window=\(window)", file: file, line: line)
        }
    }

    /// A drag leaves the scroll view coasting, and a tap during that coast only
    /// stops it: the tap never reaches the control. Wait until the element has
    /// held still for two reads before anything taps or drags on it.
    /// Returns the frame it settled on, so a caller does not read it again.
    @discardableResult
    private func waitForScrollToSettle(_ element: XCUIElement, file: StaticString = #filePath, line: UInt = #line) -> CGRect {
        let initial = element.frame
        var last = initial
        for _ in 0..<20 {
            RunLoop.current.run(until: Date().addingTimeInterval(0.1))
            let now = element.frame
            if now == last { return now }
            last = now
        }
        XCTFail("scroll did not settle: initial=\(initial), final=\(last)", file: file, line: line)
        return last
    }

    private func colorPixels(_ png: Data, _ r: Int, _ g: Int, _ b: Int) -> Int {
        // Redrawn into a known RGBA8 buffer: a screenshot's own pixel format varies by device.
        guard let image = UIImage(data: png)?.cgImage else { return 0 }
        let w = image.width, h = image.height
        var buf = [UInt8](repeating: 0, count: w * h * 4)
        guard let ctx = CGContext(data: &buf, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return 0 }
        ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
        var n = 0
        var i = 0
        while i + 3 < buf.count {
            if abs(Int(buf[i]) - r) <= 6 && abs(Int(buf[i + 1]) - g) <= 6 && abs(Int(buf[i + 2]) - b) <= 6 { n += 1 }
            i += 4
        }
        return n
    }

    /// The right-most x (in image pixels) of pixels matching rgb, or nil.
    private func colorMaxX(_ png: Data, _ r: Int, _ g: Int, _ b: Int) -> (maxX: Int, width: Int)? {
        guard let image = UIImage(data: png)?.cgImage else { return nil }
        let w = image.width, h = image.height
        var buf = [UInt8](repeating: 0, count: w * h * 4)
        guard let ctx = CGContext(data: &buf, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
        var maxX = -1
        for y in 0..<h {
            for x in 0..<w {
                let i = (y * w + x) * 4
                if abs(Int(buf[i]) - r) <= 6 && abs(Int(buf[i + 1]) - g) <= 6 && abs(Int(buf[i + 2]) - b) <= 6 && x > maxX { maxX = x }
            }
        }
        return maxX < 0 ? nil : (maxX, w)
    }

    private func scrollIntoView(
        _ element: XCUIElement,
        in app: XCUIApplication,
        maxSwipes: Int = 8
    ) -> Int {
        let scroller = app.scrollViews.firstMatch
        var swipes = 0
        while swipes < maxSwipes && !(element.exists && element.isHittable) {
            // Swipe TOWARD the element. Always swiping up could only ever reach
            // content below; once a taller row above (a hosted WebView) shifted
            // the layout, a target could end up ABOVE the screen and every
            // further swipe carried it further away.
            let above = element.exists && element.frame.maxY < app.windows.firstMatch.frame.minY
            let target: XCUIElement = scroller.exists ? scroller : app
            if above { target.swipeDown() } else { target.swipeUp() }
            swipes += 1
        }
        return swipes
    }

    private func tapAfterScrolling(
        _ element: XCUIElement,
        in app: XCUIApplication,
        maxSwipes: Int = 8,
        file: StaticString = #filePath,
        line: UInt = #line
    ) {
        if element.exists && element.isHittable {
            element.tap()
            return
        }
        let swipes = scrollIntoView(element, in: app, maxSwipes: maxSwipes)
        XCTAssertTrue(
            element.exists && element.isHittable,
            // The count is in the message on purpose: "not hittable" and "not
            // hittable after eight swipes" send you to different places.
            //
            // And say WHICH of the three it is rather than listing them. The
            // first version offered "absent, zero-size, or covered by
            // something", which is the guess the reader would have made
            // unaided — a device round costs 35 minutes, so the message has to
            // carry the answer.
            "element never became hittable after \(swipes) swipe(s) — "
                + "exists=\(element.exists) hittable=\(element.isHittable) "
                + "frame=\(element.exists ? "\(element.frame)" : "n/a") "
                + "keyboardShown=\(app.keyboards.count > 0)",
            file: file,
            line: line
        )
        element.tap()
    }

    /// Put the software keyboard away.
    ///
    /// A `typeText` raises it, and it covers the bottom of the screen — so the
    /// control directly under the field you just typed into is not hittable,
    /// and no amount of scrolling makes it so: the keyboard is above the scroll
    /// view, not inside it. That is what took out `toolkit-schema-submit`,
    /// which sits immediately below `toolkit-schema-name`.
    ///
    /// Dismissed via the keyboard's own return key rather than by typing a
    /// newline into the field, which would fire the field's `onSubmit` and
    /// change app state as a side effect of a test helper.
    ///
    /// A no-op when no software keyboard is up — a CI runner with a hardware
    /// keyboard attached may never raise one, in which case nothing was
    /// covered.
    private func dismissKeyboard(_ app: XCUIApplication) {
        guard app.keyboards.count > 0 else { return }
        for label in ["Return", "return", "Done", "done", "Go", "go", "Search"] {
            let key = app.keyboards.buttons[label]
            if key.exists && key.isHittable {
                key.tap()
                return
            }
        }
    }

    /// Tap a hosted web editor and type into it, retrying until `reached` holds.
    ///
    /// Why not a single centre tap: the preceding step typed into CodeMirror, so the software keyboard is still up,
    /// and `scrollIntoView` only guarantees the view is partly hittable. The view's CENTRE can sit under the keyboard
    /// or in a layout that is still settling, in which case the tap never focuses the editor and the keystrokes go
    /// nowhere. That showed up as a first-attempt failure (edits label 0) that only passed on the CI retry. Tapping
    /// the part of the view that is actually visible above the keyboard, and re-checking that the keystroke arrived,
    /// removes the dependence on timing.
    private func typeIntoHostedEditor(
        _ app: XCUIApplication,
        view: XCUIElement,
        text: String,
        attempts: Int = 4,
        reached: () -> Bool
    ) -> Bool {
        let window = app.windows.firstMatch.frame
        // Anything above this is the status bar / navigation chrome; a tap there never reaches the page.
        let topInset = window.minY + 110
        let scroller = app.scrollViews.firstMatch.exists ? app.scrollViews.firstMatch : app
        for _ in 0..<attempts {
            scrollIntoView(view, in: app, maxSwipes: 16)
            // Bring the WHOLE view into the clear band between the top chrome and the keyboard. Tapping a sliver that
            // is only partly on screen lands on the chrome (or on whichever editor still holds keyboard focus), so
            // the keystrokes keep going to the previous editor.
            var settle = 0
            while settle < 6 {
                var bottom = window.maxY
                if app.keyboards.count > 0 { bottom = min(bottom, app.keyboards.firstMatch.frame.minY) }
                let frame = view.frame
                if frame.minY < topInset { scroller.swipeDown() }
                else if frame.maxY > bottom - 10 { scroller.swipeUp() }
                else { break }
                settle += 1
            }
            var bottom = window.maxY
            if app.keyboards.count > 0 { bottom = min(bottom, app.keyboards.firstMatch.frame.minY) }
            let clear = CGRect(x: view.frame.minX, y: max(view.frame.minY, topInset), width: view.frame.width, height: 0)
                .union(CGRect(x: view.frame.minX, y: min(view.frame.maxY, bottom - 10), width: view.frame.width, height: 0))
            guard clear.height >= 40 else { continue }
            app.coordinate(withNormalizedOffset: .zero)
                .withOffset(CGVector(dx: clear.midX, dy: clear.midY))
                .tap()
            RunLoop.current.run(until: Date().addingTimeInterval(0.6))
            app.typeText(text)
            let deadline = Date().addingTimeInterval(6)
            while Date() < deadline {
                if reached() { return true }
                RunLoop.current.run(until: Date().addingTimeInterval(0.3))
            }
        }
        return reached()
    }

    /// Login -> tasks -> toolkit. Factored out because the crash-reporter proof
    /// needs to reach the toolkit page TWICE (once to record, once after a real
    /// relaunch), and duplicating the login flow would be two places to rot.
    @discardableResult
    private func navigateToToolkit(_ app: XCUIApplication) -> XCUIElement {
        let username = app.textFields["login-username"].firstMatch
        XCTAssertTrue(username.waitToExist(timeout: 30), "Username field missing")
        // Five characters in one go, deliberately. The big test types "ab"
        // first BECAUSE that fails the min-length validator and must NOT
        // navigate -- copying only that half is why the first run of this
        // helper reported "Toolkit button missing": login had never succeeded.
        username.tapAndType("abcde", in: app, expecting: "abcde")
        dismissKeyboard(app)

        let submit = app.buttons["login-submit"].firstMatch
        XCTAssertTrue(submit.exists, "Continue button missing")
        submit.tap()

        let tasksPage = app.otherElements["tasks-page"].firstMatch
        XCTAssertTrue(tasksPage.waitToExist(timeout: 20), "Tasks page did not render after login")

        let toolkitBtn = app.buttons["tasks-toolkit"].firstMatch
        XCTAssertTrue(toolkitBtn.waitToExist(timeout: 20), "Toolkit button missing")
        toolkitBtn.tap()

        let toolkitPage = app.otherElements["toolkit-page"].firstMatch
        XCTAssertTrue(toolkitPage.waitToExist(timeout: 15), "Toolkit page did not render")
        return toolkitPage
    }

    /// useStream, device-proven over a REAL local server
    /// (examples/native-tasks/scripts/stream-server.ts on 127.0.0.1:8791).
    ///
    /// SSE: the server destroys the socket half-way through event 3; the app
    /// must reconnect with `Last-Event-ID: 2`, which the server echoes into
    /// each payload's `resumed`, so the rendered log is the proof — `3:3@2`
    /// exists only if the resume header reached the server. Dropping the
    /// reconnect leaves `1:1@,2:2@` and `error`; forgetting the id renders
    /// `@` with no `2` after it.
    ///
    /// NDJSON: gated by `enabled` (must read `idle` until the button flips it)
    /// with `onEvent` summing the rows (1+2+3). An `enabled` dropped on the
    /// floor would open on mount and read `closed` before the tap.
    func test_streamsReconnectWithLastEventIdAndGatedNdjson() throws {
        let app = XCUIApplication()
        app.launchFresh()
        let username = app.textFields["login-username"].firstMatch
        XCTAssertTrue(username.waitToExist(timeout: 30), "Username field missing")
        username.tapAndType("abcde", in: app, expecting: "abcde")
        dismissKeyboard(app)
        app.buttons["login-submit"].firstMatch.tapWhenReady()
        XCTAssertTrue(app.otherElements["tasks-page"].firstMatch.waitToExist(timeout: 20), "Tasks page did not render after login")

        let nav = app.buttons["tasks-streams"].firstMatch
        XCTAssertTrue(nav.waitToExist(timeout: 15), "Streams button missing on tasks page")
        tapAfterScrolling(nav, in: app)
        XCTAssertTrue(app.otherElements["streams-page"].firstMatch.waitToExist(timeout: 15), "Streams page did not render")

        // `enabled: () => rowsOn()` is false at mount: nothing may open.
        let ndStatus = app.staticTexts["nd-status"].firstMatch
        XCTAssertTrue(waitForLabel(ndStatus, "idle", timeout: 10), "gated NDJSON stream is not idle before the tap: '\(ndStatus.label)'")

        let log = app.staticTexts["sse-log"].firstMatch
        let sseStatus = app.staticTexts["sse-status"].firstMatch
        let expectedLog = "1:1@,2:2@,3:3@2,4:4@2"
        if !waitForLabel(log, expectedLog, timeout: 30) {
            print("DIAG-STREAMS:\n\(app.debugDescription)")
        }
        XCTAssertEqual(log.label, expectedLog, "SSE did not reconnect with Last-Event-ID after the mid-event drop (status: '\(sseStatus.label)')")
        XCTAssertTrue(waitForLabel(sseStatus, "closed", timeout: 10), "SSE did not close after the resumed connection ended: '\(sseStatus.label)'")
        // Still idle after the SSE finished — the gate is not a timer.
        XCTAssertEqual(ndStatus.label, "idle", "gated NDJSON stream opened without its enabled flag")

        tapAfterScrolling(app.buttons["nd-start"].firstMatch, in: app)
        let sum = app.staticTexts["nd-sum"].firstMatch
        XCTAssertTrue(waitForLabel(sum, "6", timeout: 20), "onEvent did not run once per NDJSON row (sum: '\(sum.label)', status: '\(ndStatus.label)')")
        XCTAssertTrue(waitForLabel(ndStatus, "closed", timeout: 10), "NDJSON did not close after its rows: '\(ndStatus.label)'")

        tapAfterScrolling(app.buttons["streams-back"].firstMatch, in: app)
        XCTAssertTrue(app.otherElements["tasks-page"].firstMatch.waitToExist(timeout: 15), "streams-back did not return to tasks")
    }

    /// useMediaQuery('(prefers-color-scheme: dark)') reads true when the app runs in dark appearance.
    /// The app host runs in dark appearance under `-PyreonUITestDarkAppearance` (see ios/App.swift). Switching the
    /// simulator from the test with `XCUIDevice.appearance` failed on CI (all three attempts read `light`), and a
    /// `-AppleInterfaceStyle` launch argument is a macOS default that does nothing on iOS.
    func test_hooksMediaQueryReadsDarkAppearance() throws {
        let app = XCUIApplication()
        app.launchArguments += ["-PyreonUITestDarkAppearance"]
        app.launchFresh()
        let username = app.textFields["login-username"].firstMatch
        XCTAssertTrue(username.waitToExist(timeout: 30), "Username field missing")
        username.tapAndType("abcde", in: app, expecting: "abcde")
        dismissKeyboard(app)
        app.buttons["login-submit"].firstMatch.tapWhenReady()
        XCTAssertTrue(app.otherElements["tasks-page"].firstMatch.waitToExist(timeout: 20), "Tasks page did not render after login")
        tapAfterScrolling(app.buttons["tasks-hooks"].firstMatch, in: app)
        XCTAssertTrue(app.otherElements["hooks-page"].firstMatch.waitToExist(timeout: 15), "Hooks page did not render")
        let dark = app.staticTexts["hooks-dark"].firstMatch
        XCTAssertTrue(waitForLabel(dark, "dark", timeout: 10), "useMediaQuery('(prefers-color-scheme: dark)') must be true in dark appearance: '\(dark.label)'")
    }

    /// @pyreon/feature's CRUD hooks against the loopback server's /groceries, and useQuery's refetch(). The reset is
    /// a plain endpoint mutation, which invalidates nothing, so Refresh (list.refetch() + milk.refetch()) is what
    /// reloads the seeded rows. A feature mutation refreshes the feature's live queries itself, as on the web: after
    /// each write the count / done flag change with NO Refresh tap.
    func test_featureCrudAndRefetch() throws {
        let app = XCUIApplication()
        app.launchFresh()
        let username = app.textFields["login-username"].firstMatch
        XCTAssertTrue(username.waitToExist(timeout: 30), "Username field missing")
        username.tapAndType("abcde", in: app, expecting: "abcde")
        dismissKeyboard(app)
        app.buttons["login-submit"].firstMatch.tapWhenReady()
        XCTAssertTrue(app.otherElements["tasks-page"].firstMatch.waitToExist(timeout: 20), "Tasks page did not render after login")
        tapAfterScrolling(app.buttons["tasks-crud"].firstMatch, in: app)
        XCTAssertTrue(app.otherElements["crud-page"].firstMatch.waitToExist(timeout: 15), "CRUD page did not render")

        let count = app.staticTexts["crud-count"].firstMatch
        let milkDone = app.staticTexts["crud-milk-done"].firstMatch
        let writes = app.staticTexts["crud-writes"].firstMatch
        let refresh = app.buttons["crud-refresh"].firstMatch

        tapAfterScrolling(app.buttons["crud-reset"].firstMatch, in: app)
        XCTAssertTrue(waitForLabelContaining(writes, "success/", timeout: 15), "reset did not succeed: '\(writes.label)'")
        tapAfterScrolling(refresh, in: app)
        XCTAssertTrue(waitForLabel(count, "2", timeout: 15), "useList did not load the two seeded rows: '\(count.label)'")
        XCTAssertTrue(waitForLabel(milkDone, "false", timeout: 15), "useById('1') did not load Milk: '\(milkDone.label)'")

        tapAfterScrolling(app.buttons["crud-add"].firstMatch, in: app)
        XCTAssertTrue(waitForLabelContaining(writes, "success/success/", timeout: 15), "useCreate did not succeed: '\(writes.label)'")
        XCTAssertTrue(waitForLabel(count, "3", timeout: 15), "useCreate did not refresh useList by itself: '\(count.label)'")

        tapAfterScrolling(app.buttons["crud-done"].firstMatch, in: app)
        XCTAssertTrue(waitForLabelContaining(writes, "success/success/success/", timeout: 15), "useUpdate did not succeed: '\(writes.label)'")
        XCTAssertTrue(waitForLabel(milkDone, "true", timeout: 15), "useUpdate did not refresh useById by itself: '\(milkDone.label)'")

        tapAfterScrolling(app.buttons["crud-delete"].firstMatch, in: app)
        XCTAssertTrue(waitForLabel(writes, "success/success/success/success", timeout: 15), "useDelete did not succeed: '\(writes.label)'")
        XCTAssertTrue(waitForLabel(count, "2", timeout: 15), "useDelete did not refresh useList by itself: '\(count.label)'")

        tapAfterScrolling(app.buttons["crud-back"].firstMatch, in: app)
        XCTAssertTrue(app.otherElements["tasks-page"].firstMatch.waitToExist(timeout: 15), "crud-back did not return to tasks")
    }

    /// useInfiniteQuery, useLatest, useMediaQuery and useKeyboard on the device.
    ///
    /// Infinite query: three pages from the loopback server's /pages. The count must climb 1 -> 2 -> 3 and
    /// `hasNextPage` must flip to false only when the server's last page carries no `nextCursor` (the
    /// terminating case is the one a wrong cursor reader gets wrong). useLatest: a write to the box does not
    /// re-render, so after the 3rd tap the text shows the value written one tap before (2), while the signal
    /// reads 3. useMediaQuery: a default simulator is light. The hardware-key PRESS is not driven here, for
    /// the reason noted on useHotkey above; the Android test presses the key.
    func test_hooksInfiniteQueryLatestMediaQueryKeyboard() throws {
        let app = XCUIApplication()
        app.launchFresh()
        let username = app.textFields["login-username"].firstMatch
        XCTAssertTrue(username.waitToExist(timeout: 30), "Username field missing")
        username.tapAndType("abcde", in: app, expecting: "abcde")
        dismissKeyboard(app)
        app.buttons["login-submit"].firstMatch.tapWhenReady()
        XCTAssertTrue(app.otherElements["tasks-page"].firstMatch.waitToExist(timeout: 20), "Tasks page did not render after login")

        tapAfterScrolling(app.buttons["tasks-hooks"].firstMatch, in: app)
        XCTAssertTrue(app.otherElements["hooks-page"].firstMatch.waitToExist(timeout: 15), "Hooks page did not render")

        let pages = app.staticTexts["hooks-pages"].firstMatch
        let more = app.staticTexts["hooks-more"].firstMatch
        XCTAssertTrue(waitForLabel(pages, "1", timeout: 20), "first page never arrived: '\(pages.label)'")
        XCTAssertEqual(more.label, "true", "page 0 carries a nextCursor, so hasNextPage must be true")
        tapAfterScrolling(app.buttons["hooks-fetch-more"].firstMatch, in: app)
        XCTAssertTrue(waitForLabel(pages, "2", timeout: 20), "fetchNextPage did not load page 2: '\(pages.label)'")
        XCTAssertEqual(more.label, "true", "page 1 carries a nextCursor, so hasNextPage must be true")
        tapAfterScrolling(app.buttons["hooks-fetch-more"].firstMatch, in: app)
        XCTAssertTrue(waitForLabel(pages, "3", timeout: 20), "fetchNextPage did not load page 3: '\(pages.label)'")
        XCTAssertTrue(waitForLabel(more, "false", timeout: 10), "the last page has no nextCursor, so hasNextPage must be false: '\(more.label)'")

        let latest = app.staticTexts["hooks-latest"].firstMatch
        let taps = app.staticTexts["hooks-taps"].firstMatch
        XCTAssertEqual(latest.label, "0", "useLatest(0) must start at 0")
        for _ in 0..<3 { tapAfterScrolling(app.buttons["hooks-tap"].firstMatch, in: app) }
        XCTAssertTrue(waitForLabel(taps, "3", timeout: 10), "the tap signal did not reach 3: '\(taps.label)'")
        XCTAssertEqual(latest.label, "2", "useLatest must show the value written one tap ago (a write to the box does not re-render)")

        XCTAssertEqual(app.staticTexts["hooks-dark"].firstMatch.label, "light", "useMediaQuery('(prefers-color-scheme: dark)') must be false on a light simulator")
        XCTAssertEqual(app.staticTexts["hooks-key"].firstMatch.label, "0", "useKeyboard's bound counter did not render")

        tapAfterScrolling(app.buttons["hooks-back"].firstMatch, in: app)
        XCTAssertTrue(app.otherElements["tasks-page"].firstMatch.waitToExist(timeout: 15), "hooks-back did not return to tasks")
    }

    /// `<Field kind="date" | "time" | "datetime">` (#3980) on the device: the
    /// runtime's `PyreonDateField`, a SwiftUI `DatePicker`.
    ///
    /// Control -> program: a day picked in the real calendar reaches the signal
    /// as the web's `YYYY-MM-DD`. Program -> control: writing the signal moves
    /// the picker. An EMPTY field has no picker (a `DatePicker` cannot be
    /// empty): it shows its placeholder, and tapping it starts a value.
    func test_dateFieldsPickThroughTheNativeDatePicker() throws {
        let app = XCUIApplication()
        app.launchFresh()
        let username = app.textFields["login-username"].firstMatch
        XCTAssertTrue(username.waitToExist(timeout: 30), "Username field missing")
        username.tapAndType("abcde", in: app, expecting: "abcde")
        dismissKeyboard(app)
        app.buttons["login-submit"].firstMatch.tapWhenReady()
        XCTAssertTrue(app.otherElements["tasks-page"].firstMatch.waitToExist(timeout: 20), "Tasks page did not render after login")

        let nav = app.buttons["tasks-dates"].firstMatch
        XCTAssertTrue(nav.waitToExist(timeout: 15), "Dates button missing on tasks page")
        tapAfterScrolling(nav, in: app)
        XCTAssertTrue(app.otherElements["dates-page"].firstMatch.waitToExist(timeout: 15), "Dates page did not render")

        let dayValue = app.staticTexts["dates-day-value"].firstMatch
        XCTAssertTrue(waitForLabel(dayValue, "2026-10-22", timeout: 10), "initial: '\(dayValue.label)'")
        let dayField = app.otherElements["dates-day"].firstMatch
        XCTAssertTrue(dayField.waitToExist(timeout: 10), "date field missing:\n\(app.debugDescription)")
        let picker = dayField.datePickers.firstMatch
        XCTAssertTrue(picker.exists, "the date field holds no DatePicker:\n\(dayField.debugDescription)")

        // Control -> program: open the calendar and pick the 23rd.
        picker.tap()
        // Match the day by NUMBER inside the calendar grid, not by a spelled-out
        // date: the label is locale-formatted ("Thursday, October 23" in en_US,
        // "Friday 23. 10." in cs_CZ), and the grid is the only collection view
        // on screen while the calendar is open.
        let day23 = app.collectionViews.buttons.matching(NSPredicate(format: "label MATCHES %@", ".*\\b23\\b.*")).firstMatch
        if !day23.waitToExist(timeout: 5) { print("DIAG-DATES calendar:\n\(app.debugDescription)") }
        XCTAssertTrue(day23.exists, "the calendar did not open")
        day23.tap()
        XCTAssertTrue(waitForLabel(dayValue, "2026-10-23", timeout: 10), "a picked day did not reach the signal: '\(dayValue.label)'")
        // Close the calendar popover by tapping OUTSIDE it, low on the screen,
        // below the page content. Not near the top: a tap at dy 0.04 lands in the
        // status bar, which the popover never sees, so it stays over the page and
        // every later element "exists" but is never hittable (the CI failure on
        // #4057). Verified on iOS 18.5 and 26.x, where no `PopoverDismissRegion`
        // element is exposed to query instead. Wait for the calendar to be GONE,
        // so a dismissal that did not take fails here, by name.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.9)).tap()
        let calendarGone = NSPredicate(format: "exists == false")
        expectation(for: calendarGone, evaluatedWith: day23)
        waitForExpectations(timeout: 5)

        // Program -> control.
        tapAfterScrolling(app.buttons["dates-christmas"].firstMatch, in: app)
        XCTAssertTrue(waitForLabel(dayValue, "2026-12-25", timeout: 10), "signal write: '\(dayValue.label)'")
        let showsChristmas = NSPredicate { _, _ in
            // The formatted date sits on the picker OR on a child element,
            // depending on the iOS version (18.x puts it on the DatePicker,
            // 26.x on an inner `Other`), and its text is locale-formatted:
            // "Dec 25, 2026" (en_US), "25. 12. 2026" (cs_CZ). Reading the
            // field's whole accessibility subtree covers every combination.
            let tree = dayField.debugDescription
            return tree.contains("Dec 25") || tree.contains("December 25") || tree.contains("25. 12.")
        }
        expectation(for: showsChristmas, evaluatedWith: nil)
        waitForExpectations(timeout: 10)

        // An empty time field shows its placeholder; tapping it starts a value.
        let timeValue = app.staticTexts["dates-time-value"].firstMatch
        XCTAssertEqual(timeValue.label, "empty")
        let start = app.buttons["Pick a time"].firstMatch
        XCTAssertTrue(start.exists, "the empty time field does not show its placeholder")
        start.tap()
        let startedNow = NSPredicate { _, _ in timeValue.label.range(of: "^\\d{2}:\\d{2}$", options: .regularExpression) != nil }
        expectation(for: startedNow, evaluatedWith: nil)
        waitForExpectations(timeout: 10)
        XCTAssertTrue(app.otherElements["dates-time"].firstMatch.datePickers.firstMatch.exists, "a started time field shows a picker")

        // The datetime field round-trips its initial value untouched.
        XCTAssertEqual(app.staticTexts["dates-when-value"].firstMatch.label, "2026-10-22T09:30")
    }

    /// `<Select>` (#3980) on the device: the native menu `Picker`.
    ///
    /// Control -> program: choosing "Apple" in the real menu must write
    /// `apple` through `onChange`. Program -> control: writing the signal must
    /// move the control. A disabled option ("Durian") is listed but cannot be
    /// chosen, as `<option disabled>` on the web. Replacing the option list with
    /// one that lacks the current value shows the placeholder while the signal
    /// keeps its value — the web `<select>` semantics.
    func test_selectChoosesThroughTheNativePicker() throws {
        let app = XCUIApplication()
        app.launchFresh()
        let username = app.textFields["login-username"].firstMatch
        XCTAssertTrue(username.waitToExist(timeout: 30), "Username field missing")
        username.tapAndType("abcde", in: app, expecting: "abcde")
        dismissKeyboard(app)
        app.buttons["login-submit"].firstMatch.tapWhenReady()
        XCTAssertTrue(app.otherElements["tasks-page"].firstMatch.waitToExist(timeout: 20), "Tasks page did not render after login")

        let nav = app.buttons["tasks-select"].firstMatch
        XCTAssertTrue(nav.waitToExist(timeout: 15), "Select button missing on tasks page")
        tapAfterScrolling(nav, in: app)
        XCTAssertTrue(app.otherElements["select-page"].firstMatch.waitToExist(timeout: 15), "Select page did not render")

        let value = app.staticTexts["select-value"].firstMatch
        XCTAssertTrue(waitForLabel(value, "none", timeout: 10), "initial selection: '\(value.label)'")
        let picker = app.descendants(matching: .any).matching(identifier: "select-fruit").firstMatch
        XCTAssertTrue(picker.waitToExist(timeout: 10), "picker missing:\n\(app.debugDescription)")

        // Control -> program, through the real menu.
        picker.tap()
        let apple = app.buttons["Apple"].firstMatch
        if !apple.waitToExist(timeout: 5) { print("DIAG-SELECT menu:\n\(app.debugDescription)") }
        XCTAssertTrue(apple.exists, "the menu did not open with the options")
        // The disabled option is listed but not enabled.
        let durian = app.buttons["Durian"].firstMatch
        XCTAssertTrue(durian.exists, "a disabled option must still be listed")
        XCTAssertFalse(durian.isEnabled, "a disabled option must not be selectable")
        apple.tap()
        XCTAssertTrue(waitForLabel(value, "apple", timeout: 10), "choosing Apple did not reach onChange: '\(value.label)'")

        // Program -> control.
        app.buttons["select-set-banana"].firstMatch.tapWhenReady()
        XCTAssertTrue(waitForLabel(value, "banana", timeout: 10), "signal write: '\(value.label)'")
        let showsBanana = NSPredicate { _, _ in
            (picker.value as? String)?.contains("Banana") == true || picker.label.contains("Banana")
        }
        expectation(for: showsBanana, evaluatedWith: nil)
        waitForExpectations(timeout: 10)

        // A list without the current value: the signal keeps it, the control shows the placeholder.
        app.buttons["select-citrus"].firstMatch.tapWhenReady()
        let showsPlaceholder = NSPredicate { _, _ in
            (picker.value as? String)?.contains("Pick a fruit") == true || picker.label.contains("Pick a fruit")
        }
        expectation(for: showsPlaceholder, evaluatedWith: nil)
        waitForExpectations(timeout: 10)
        XCTAssertEqual(value.label, "banana", "replacing the options must not write the value")
    }

    /// Requests that carry what the user ENTERED (#3978), asserted on what the
    /// fixture server REFLECTS — the wire, not the app's idea of what it sent.
    ///
    /// The draft is typed, mutated, then cleared by the same handler: a request
    /// that read its values late (or a body baked at compile time) shows up as
    /// the wrong name. The awaited direct call must resolve (`sent`), and a
    /// rejected one must end its handler before the next statement
    /// (`failing`, never `unreachable`).
    func test_requestsCarryRuntimeValuesAndRejectNon2xx() throws {
        let app = XCUIApplication()
        app.launchFresh()
        let username = app.textFields["login-username"].firstMatch
        XCTAssertTrue(username.waitToExist(timeout: 30), "Username field missing")
        username.tapAndType("abcde", in: app, expecting: "abcde")
        dismissKeyboard(app)
        app.buttons["login-submit"].firstMatch.tapWhenReady()
        XCTAssertTrue(app.otherElements["tasks-page"].firstMatch.waitToExist(timeout: 20), "Tasks page did not render after login")

        let nav = app.buttons["tasks-requests"].firstMatch
        XCTAssertTrue(nav.waitToExist(timeout: 15), "Requests button missing on tasks page")
        tapAfterScrolling(nav, in: app)
        // Either element type, in ONE wait: the page is an `Other` on the simulators CI
        // resolves, so asking for the ScrollView first waited its whole 15 s out on every run.
        XCTAssertTrue(app.descendants(matching: .any).matching(identifier: "requests-page").firstMatch.waitToExist(timeout: 20), "Requests page did not render")

        let draft = app.textFields["req-draft"].firstMatch
        XCTAssertTrue(draft.waitToExist(timeout: 10), "draft field missing")
        draft.tapAndType("Grace Hopper", in: app, expecting: "Grace Hopper")
        dismissKeyboard(app)
        tapAfterScrolling(app.buttons["req-mutate"].firstMatch, in: app)

        let status = app.staticTexts["req-status"].firstMatch
        if !waitForLabel(status, "Status: success", timeout: 30) {
            print("DIAG-REQUESTS:\n\(app.debugDescription)")
        }
        XCTAssertEqual(status.label, "Status: success", "the mutation did not succeed")
        XCTAssertEqual(app.staticTexts["req-method"].firstMatch.label, "Method: POST")
        XCTAssertEqual(app.staticTexts["req-query"].firstMatch.label, "Query: tag=Grace+Hopper&page=3")
        XCTAssertEqual(app.staticTexts["req-type"].firstMatch.label, "Type: application/json")
        XCTAssertEqual(app.staticTexts["req-client"].firstMatch.label, "Client: pyreon")
        // The call-level onSuccess wrote the reflected body: JSON.stringify byte for byte.
        XCTAssertTrue(waitForLabel(app.staticTexts["req-body"].firstMatch, #"Body: {"name":"Grace Hopper","n":2}"#, timeout: 10),
                      "reflected body: '\(app.staticTexts["req-body"].firstMatch.label)'")

        tapAfterScrolling(app.buttons["req-fail"].firstMatch, in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["req-fail-status"].firstMatch, "Failing: rejected", timeout: 20),
                      "a 500 did not put the mutation in error: '\(app.staticTexts["req-fail-status"].firstMatch.label)'")

        let direct = app.staticTexts["req-direct-status"].firstMatch
        tapAfterScrolling(app.buttons["req-direct"].firstMatch, in: app)
        XCTAssertTrue(waitForLabel(direct, "Direct: sent", timeout: 20), "the awaited endpoint call did not resolve: '\(direct.label)'")
        tapAfterScrolling(app.buttons["req-direct-fail"].firstMatch, in: app)
        XCTAssertTrue(waitForLabel(direct, "Direct: failing", timeout: 10), "the failing handler did not start: '\(direct.label)'")
        // Give a wrongly-continuing handler time to reach its next statement.
        Thread.sleep(forTimeInterval: 3)
        XCTAssertEqual(direct.label, "Direct: failing", "a rejected await did not end the handler")

        tapAfterScrolling(app.buttons["requests-back"].firstMatch, in: app)
        XCTAssertTrue(app.otherElements["tasks-page"].firstMatch.waitToExist(timeout: 15), "requests-back did not return to tasks")
    }

    /// `Intl` (#3980) on the device: the emitted `PyreonDateTimeFormat` /
    /// `PyreonNumberFormat` calls, run by the Simulator's own Foundation, must
    /// print what the web prints for the same (locale, options, zone) — the
    /// expected strings are Node's `Intl` output, and the differential table in
    /// the compiler shows these cases agree on every platform.
    ///
    /// The zone is a signal: "Show in UTC" must move the SAME instant to another
    /// wall-clock time, which a formatter whose zone was fixed at construction
    /// cannot do.
    func test_intlFormatsLikeTheWebAndFollowsARuntimeTimeZone() throws {
        let app = XCUIApplication()
        app.launchFresh()
        let username = app.textFields["login-username"].firstMatch
        XCTAssertTrue(username.waitToExist(timeout: 30), "Username field missing")
        username.tapAndType("abcde", in: app, expecting: "abcde")
        dismissKeyboard(app)
        app.buttons["login-submit"].firstMatch.tapWhenReady()
        XCTAssertTrue(app.otherElements["tasks-page"].firstMatch.waitToExist(timeout: 20), "Tasks page did not render after login")

        let nav = app.buttons["tasks-intl"].firstMatch
        XCTAssertTrue(nav.waitToExist(timeout: 15), "Intl button missing on tasks page")
        tapAfterScrolling(nav, in: app)
        XCTAssertTrue(app.otherElements["intl-page"].firstMatch.waitToExist(timeout: 15), "Intl page did not render")

        let meeting = app.staticTexts["intl-meeting"].firstMatch
        XCTAssertTrue(waitForLabel(meeting, "22.10.2026, 10:00", timeout: 10), "de-DE medium/short in Berlin: '\(meeting.label)'")
        XCTAssertEqual(app.staticTexts["intl-price"].firstMatch.label, "$1,234.50")
        XCTAssertEqual(app.staticTexts["intl-qty"].firstMatch.label, "1.234.567,891")
        XCTAssertEqual(app.staticTexts["intl-day"].firstMatch.label, "Thursday, October 22")
        XCTAssertEqual(app.staticTexts["intl-percent"].firstMatch.label, "26%")

        app.buttons["intl-utc"].firstMatch.tapWhenReady()
        XCTAssertTrue(waitForLabel(meeting, "22.10.2026, 08:00", timeout: 10), "a runtime timeZone change did not reach the formatter: '\(meeting.label)'")
    }

    /// `<Field multiline lines>` (#3980) — a text area, proven on the device in
    /// the two directions a text control has plus the one thing `lines` means.
    ///
    /// HEIGHT: `lines={4}` must make the field four rows tall whatever its
    /// content (`.lineLimit(n, reservesSpace: true)`), so it is measured EMPTY
    /// against the single-line field above it; then a reactive `lines` change
    /// to 2 must shrink it. An auto-growing field, or one whose `lines` was
    /// dropped, reads one row tall and fails the ratio.
    ///
    /// VALUE, program -> control: "Fill" writes a three-line string into the
    /// signal and the control must show it. VALUE, control -> program: typed
    /// text including a Return must reach the signal, newline and all — on a
    /// single-line field Return would submit instead, so `delta` landing on its
    /// own line is the proof that this is a text area.
    func test_multilineFieldIsATextAreaBothWays() throws {
        let app = XCUIApplication()
        app.launchFresh()
        let username = app.textFields["login-username"].firstMatch
        XCTAssertTrue(username.waitToExist(timeout: 30), "Username field missing")
        username.tapAndType("abcde", in: app, expecting: "abcde")
        dismissKeyboard(app)
        app.buttons["login-submit"].firstMatch.tapWhenReady()
        XCTAssertTrue(app.otherElements["tasks-page"].firstMatch.waitToExist(timeout: 20), "Tasks page did not render after login")

        let nav = app.buttons["tasks-fields"].firstMatch
        XCTAssertTrue(nav.waitToExist(timeout: 15), "Fields button missing on tasks page")
        tapAfterScrolling(nav, in: app)
        XCTAssertTrue(app.otherElements["fields-page"].firstMatch.waitToExist(timeout: 15), "Fields page did not render")

        let single = app.descendants(matching: .any).matching(identifier: "fields-single").firstMatch
        let notes = app.descendants(matching: .any).matching(identifier: "fields-notes").firstMatch
        XCTAssertTrue(notes.waitToExist(timeout: 10), "multiline field missing:\n\(app.debugDescription)")

        let oneRow = single.frame.height
        let fourRows = notes.frame.height
        XCTAssertGreaterThan(oneRow, 0, "single-line field has no height")
        XCTAssertGreaterThan(fourRows, oneRow * 2.5, "lines={4} did not make the EMPTY field four rows tall (single \(oneRow), multiline \(fourRows))")

        // Program -> control.
        app.buttons["fields-fill"].firstMatch.tapWhenReady()
        let echo = app.staticTexts["fields-notes-echo"].firstMatch
        XCTAssertTrue(waitForLabel(echo, "alpha\nbeta\ngamma", timeout: 10), "signal write did not render: '\(echo.label)'")
        XCTAssertEqual(notes.value as? String, "alpha\nbeta\ngamma", "the text area does not show the value written to its signal")

        // Reactive `lines`: 4 -> 2 must remove exactly two LINE HEIGHTS, measured
        // independently on the echo, which now holds three lines in the same
        // body style.
        let lineHeight = echo.frame.height / 3
        app.buttons["fields-rows-2"].firstMatch.tapWhenReady()
        let deadline = Date().addingTimeInterval(5)
        while notes.frame.height >= fourRows && Date() < deadline { usleep(100_000) }
        let twoRows = notes.frame.height
        XCTAssertTrue(
            lineHeight > 0 && (0.8...1.25).contains((fourRows - twoRows) / (2 * lineHeight)),
            "lines 4 -> 2 did not remove two line heights (four \(fourRows), two \(twoRows), line \(lineHeight))"
        )

        // Control -> program, newline included.
        notes.tapAndType("\ndelta", in: app)
        let length = app.staticTexts["fields-notes-length"].firstMatch
        XCTAssertTrue(waitForLabel(length, "22", timeout: 10), "typed text did not reach the signal (length '\(length.label)', echo '\(echo.label)')")
        XCTAssertTrue(echo.label.contains("\ndelta"), "Return did not insert a newline: '\(echo.label)'")

        // A SINGLE-line field stays one line however long its text — the
        // contract the Android lowering had to state explicitly.
        single.tapAndType(String(repeating: "word ", count: 30), in: app)
        XCTAssertEqual(single.frame.height, oneRow, "long text wrapped the single-line field")
    }

    /// #3979: a file resolved by `fileFromUri` goes out as a multipart part and as a raw body. The server parses the
    /// multipart with its own FormData parser and reports each part, so this asserts the bytes were READABLE as sent —
    /// the filename, the part type, the file's contents, a text part from the field, and an array as repeated parts.
    func test_uploadsAMultipartFormAndARawFile() throws {
        let app = XCUIApplication()
        app.launchFresh()
        let username = app.textFields["login-username"].firstMatch
        XCTAssertTrue(username.waitToExist(timeout: 30), "Username field missing")
        username.tapAndType("abcde", in: app, expecting: "abcde")
        dismissKeyboard(app)
        app.buttons["login-submit"].firstMatch.tapWhenReady()
        XCTAssertTrue(app.otherElements["tasks-page"].firstMatch.waitToExist(timeout: 20), "Tasks page did not render after login")
        tapAfterScrolling(app.buttons["tasks-requests"].firstMatch, in: app)

        let draft = app.textFields["req-draft"].firstMatch
        XCTAssertTrue(draft.waitToExist(timeout: 15), "draft field missing")
        draft.tapAndType("Ada L", in: app, expecting: "Ada L")
        dismissKeyboard(app)

        tapAfterScrolling(app.buttons["req-upload"].firstMatch, in: app)
        let parts = app.staticTexts["req-upload-parts"].firstMatch
        let want = "Parts: note=note.txt|text/plain|Hello Pyreon;caption=Ada L;n=1;n=2"
        if !waitForLabel(parts, want, timeout: 30) {
            print("DIAG-UPLOAD:\n\(app.debugDescription)")
        }
        XCTAssertEqual(parts.label, want, "the server did not read the multipart body as sent")
        XCTAssertEqual(app.staticTexts["req-upload-type"].firstMatch.label, "Upload type: multipart/form-data")

        tapAfterScrolling(app.buttons["req-raw"].firstMatch, in: app)
        let raw = app.staticTexts["req-raw-result"].firstMatch
        XCTAssertTrue(waitForLabel(raw, "Raw: PUT text/plain Hello Pyreon", timeout: 30), "raw file body: '\(raw.label)'")
    }

    /// Crash reporting, device-proven in the only way that means anything: a
    /// REAL process restart.
    ///
    /// `hadCrash` reflects the PREVIOUS session, so it cannot be asserted in the
    /// run that records. And the cheap alternative would be worthless -- this
    /// repo already has a `todosPersistAcrossActivityRecreation` that passed
    /// against an in-memory store, because activity recreation keeps the
    /// process. `terminate()` + `launch()` does not.
    ///
    /// Two halves, and both matter: the handler FIRES (the report survives to
    /// the next session) and the app SURVIVES recording one (a reporter that
    /// takes the process down with it is worse than none).
    func test_crashReporterRecordsPersistsAcrossRelaunchAndAppSurvives() throws {
        let app = XCUIApplication()
        app.launchFresh()
        navigateToToolkit(app)

        // Fresh session: nothing recorded yet. Asserted so the "true" below is a
        // CHANGE and not the value it always had. `launchFresh()` cleared any
        // report an earlier test or a failed first attempt left behind, so this
        // holds on a CI retry too (#4745).
        XCTAssertEqual(
            app.staticTexts["toolkit-crash-had"].firstMatch.label,
            "false",
            "hadCrash was already true before anything was recorded"
        )

        let record = app.buttons["toolkit-crash-record"].firstMatch
        XCTAssertTrue(record.waitToExist(timeout: 10), "Record-error button missing")
        record.tap()

        // SURVIVED: the statement after recordError still ran, and the app is
        // still answering.
        let note = app.staticTexts["toolkit-crash-note"].firstMatch
        XCTAssertTrue(
            note.waitToExist(timeout: 10),
            "Crash note missing after recording"
        )
        XCTAssertEqual(note.label, "survived", "App did not survive recordError")

        // FIRED: a real process restart that KEEPS the app's files (every other
        // launch in this suite starts fresh), then the report must be back.
        app.relaunchKeepingState()
        navigateToToolkit(app)

        let had = app.staticTexts["toolkit-crash-had"].firstMatch
        XCTAssertTrue(had.waitToExist(timeout: 15), "Crash flag missing after relaunch")
        XCTAssertEqual(
            had.label,
            "true",
            "Crash report did not survive a real process restart"
        )

    }

    /// useOidc (@pyreon/auth) on a real simulator. The issuer is under `.invalid`, which never
    /// resolves (RFC 2606), so the run needs no identity provider: the container is constructed
    /// at launch (reading any stored session from the Keychain), renders `signedOut`, and a tap
    /// drives the real async flow — discovery over the auth transport — to `error` with
    /// `network_error`, the code the web and Android report for the same failure.
    func test_ssoSignInReportsNetworkErrorWithoutAProvider() throws {
        let app = XCUIApplication()
        app.launchFresh()

        let status = app.staticTexts["sso-status"].firstMatch
        XCTAssertTrue(status.waitToExist(timeout: 30), "SSO status did not render — useOidc failed to construct")
        XCTAssertEqual(status.label, "signedOut", "a fresh install starts signed out")

        let signIn = app.buttons["sso-signin"].firstMatch
        XCTAssertTrue(signIn.waitToExist(timeout: 15), "SSO sign-in button missing")
        signIn.tap()

        let error = app.staticTexts["sso-error"].firstMatch
        XCTAssertTrue(
            error.waitToExist(timeout: 45),
            "no SSO error after sign-in against an unresolvable issuer; status=\(status.label)"
        )
        XCTAssertEqual(error.label, "network_error", "a DNS failure must surface as network_error")
        XCTAssertEqual(status.label, "error", "a failed sign-in ends in the error state")
    }

    func test_appLaunchesOnLoginPage() throws {
        let app = XCUIApplication()
        app.launchFresh()

        let loginPage = app.otherElements["login-page"].firstMatch
        XCTAssertTrue(
            loginPage.waitToExist(timeout: 30),
            "Login page did not render within 30s"
        )

        // Asset-pipeline arc: the branded header is a BUNDLED image —
        // `Image("pyreon-logo")` from the materialized Assets.xcassets.
        // A missing catalog (assets step didn't run) renders an empty
        // image NODE, so assert existence via the accessibility id the
        // emit threads (the testid contract).
        let brandLogo = app.images["brand-logo"].firstMatch
        XCTAssertTrue(
            brandLogo.waitToExist(timeout: 15),
            "Bundled brand logo missing — did scripts/build.sh materialize Assets.xcassets from examples/native-tasks/assets?"
        )

        // Font-pipeline arc (PR-1.4): the title uses the bundled Brand
        // font (Font.custom with the PostScript name from the manifest).
        // The glyph rendering isn't queryable, but the node's presence
        // proves the UIAppFonts registration + Font.custom didn't crash
        // (a bad PostScript name silently falls back; a bad bundle entry
        // is a launch-time console error, not a crash — so this is a
        // smoke, paired with the deterministic materializer unit test).
        let brandTitle = app.staticTexts["brand-title"].firstMatch
        XCTAssertTrue(
            brandTitle.waitToExist(timeout: 15),
            "Branded title missing — the custom-font Text did not render"
        )
    }

    /// A canvas can be hittable while the requested coordinate is below the screen.
    /// Exercise that geometry explicitly instead of depending on a swipe's final offset.
    /// The hosted EDITORS on device: `<CodeWebView>` (CodeMirror) and `<RichTextWebView>` (TipTap) lowered to a
    /// `PyreonWebView(src:)` pointed at pages `pyreon-native assets` built from the app's installed engines.
    ///
    /// Three things are proven here that no earlier gate could, because the editors had only ever been run in a
    /// browser with the engine injected by the test:
    ///   1. the page the build produced actually loads in WKWebView and boots the editor (no `onError`),
    ///   2. FORWARD — a value pushed from native lands in the editor's DOM,
    ///   3. REVERSE — a keystroke typed into the editor reaches a native signal over the `v:` / `c:` channel.
    func test_hostedEditorsRoundTrip() throws {
        let app = XCUIApplication()
        app.launchFresh()
        let username = app.textFields["login-username"].firstMatch
        XCTAssertTrue(username.waitToExist(timeout: 30))
        username.tapAndType("abcde", in: app, expecting: "abcde")
        dismissKeyboard(app)
        app.buttons["login-submit"].firstMatch.tapWhenReady()
        let gallery = app.buttons["tasks-gallery"].firstMatch
        XCTAssertTrue(gallery.waitToExist(timeout: 20))
        gallery.tap()

        // ── CodeMirror ───────────────────────────────────────────────────────────────────────────
        let codeView = app.descendants(matching: .any).matching(identifier: "gal-code-webview").firstMatch
        XCTAssertTrue(codeView.waitToExist(timeout: 20), "gal-code-webview missing on the gallery")
        scrollIntoView(codeView, in: app, maxSwipes: 40)
        let codeFailure = app.staticTexts["gal-code-failure"].firstMatch
        let codeValue = app.staticTexts["gal-code-value"].firstMatch
        // The editor boots inside the WebView: CodeMirror's content is exposed to accessibility as text.
        let bootedText = app.webViews.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "answer")).firstMatch
        XCTAssertTrue(bootedText.waitToExist(timeout: 30), "CodeMirror never rendered the pushed value (failure: \(codeFailure.label)); tree: \(app.webViews.firstMatch.debugDescription)")
        XCTAssertEqual(codeFailure.label, "none", "the hosted CodeMirror reported a host failure")

        // FORWARD: replace the value from native; the editor shows it.
        let replace = app.buttons["gal-code-replace"].firstMatch
        scrollIntoView(replace, in: app, maxSwipes: 16)
        replace.tap()
        let replacedText = app.webViews.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "replaced")).firstMatch
        XCTAssertTrue(replacedText.waitToExist(timeout: 15), "the value pushed from native never reached CodeMirror; tree: \(app.webViews.firstMatch.debugDescription)")

        // REVERSE: type into the editor; the keystrokes reach the native signal.
        scrollIntoView(codeView, in: app, maxSwipes: 16)
        let edits = app.staticTexts["gal-code-edits"].firstMatch
        let editsBefore = Int(edits.label) ?? 0
        codeView.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        XCTAssertTrue(app.waitForKeyboard(timeout: 10), "tapping CodeMirror raised no keyboard, so typed keys would go nowhere")
        app.typeText("QQ")
        XCTAssertTrue(waitForLabelContaining(codeValue, "QQ", timeout: 15), "typing in CodeMirror never reached the native signal (value label: \(codeValue.label))")
        XCTAssertGreaterThan(Int(edits.label) ?? 0, editsBefore, "the edit counter did not move")

        // ── TipTap ───────────────────────────────────────────────────────────────────────────────
        let richView = app.descendants(matching: .any).matching(identifier: "gal-rich-webview").firstMatch
        scrollIntoView(richView, in: app, maxSwipes: 16)
        let richFailure = app.staticTexts["gal-rich-failure"].firstMatch
        let richBooted = app.webViews.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "hosted")).firstMatch
        XCTAssertTrue(richBooted.waitToExist(timeout: 30), "TipTap never rendered the pushed HTML (failure: \(richFailure.label)); tree: \(app.webViews.firstMatch.debugDescription)")
        XCTAssertEqual(richFailure.label, "none", "the hosted TipTap reported a host failure")

        // FORWARD: the replacement HTML lands in the editor.
        let richReplace = app.buttons["gal-rich-replace"].firstMatch
        scrollIntoView(richReplace, in: app, maxSwipes: 16)
        richReplace.tap()
        let richReplaced = app.webViews.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "Replaced paragraph")).firstMatch
        XCTAssertTrue(richReplaced.waitToExist(timeout: 15), "the HTML pushed from native never reached TipTap; tree: \(app.webViews.firstMatch.debugDescription)")
        // A pushed replacement is NOT an edit: it must not echo back through onChange.
        let richEdits = app.staticTexts["gal-rich-edits"].firstMatch
        let richEditsAfterPush = Int(richEdits.label) ?? 0

        // REVERSE: typing reaches native as the document's JSON text.
        let reached = typeIntoHostedEditor(app, view: richView, text: "ZZ") {
            (Int(richEdits.label) ?? 0) > richEditsAfterPush
        }
        XCTAssertTrue(reached, "typing in TipTap never reached the native signal (edits label: \(richEdits.label), keyboardShown: \(app.keyboards.count > 0), view frame: \(richView.frame), code value: \(app.staticTexts["gal-code-value"].firstMatch.label), rich value: \(app.staticTexts["gal-rich-value"].firstMatch.label), focused: \(app.descendants(matching: .any).matching(NSPredicate(format: "hasKeyboardFocus == true")).firstMatch.debugDescription))")
    }

    func test_grammarBarSelectionAfterPartialVisibility() throws {
        let app = XCUIApplication()
        app.launchFresh()
        let username = app.textFields["login-username"].firstMatch
        XCTAssertTrue(username.waitToExist(timeout: 30))
        username.tapAndType("abcde", in: app, expecting: "abcde")
        dismissKeyboard(app)
        app.buttons["login-submit"].firstMatch.tapWhenReady()
        let gallery = app.buttons["tasks-gallery"].firstMatch
        XCTAssertTrue(gallery.waitToExist(timeout: 20))
        gallery.tap()

        let chart = app.descendants(matching: .any).matching(identifier: "gal-grammar-bars").firstMatch
        XCTAssertTrue(chart.waitToExist(timeout: 15))
        scrollIntoView(chart, in: app, maxSwipes: 16)
        let scroll = app.scrollViews["gal-scroll"].firstMatch
        let window = app.windows.firstMatch.frame
        // Leave only the top 50 points visible. XCUITest reports the canvas as
        // hittable, but its 60%-height selection coordinate lies off screen.
        for _ in 0..<6 {
            let point = chart.coordinate(withNormalizedOffset: CGVector(dx: 0.26, dy: 0.6))
            if chart.isHittable && !window.contains(point.screenPoint) { break }
            let delta = window.maxY - 50 - chart.frame.minY
            let distance = min(abs(delta), scroll.frame.height * 0.4)
            let direction: CGFloat = delta > 0 ? 1 : -1
            let start = scroll.coordinate(withNormalizedOffset: CGVector(dx: 0.02, dy: 0.5))
                .withOffset(CGVector(dx: 0, dy: -direction * distance / 2))
            // Hold before lifting so scroll inertia cannot overshoot the clipped fixture.
            start.press(forDuration: 0.1, thenDragTo: start.withOffset(CGVector(dx: 0, dy: direction * distance)), withVelocity: .slow, thenHoldForDuration: 0.3)
            waitForScrollToSettle(chart)
        }
        let clippedPoint = chart.coordinate(withNormalizedOffset: CGVector(dx: 0.26, dy: 0.6))
        XCTAssertTrue(chart.isHittable, "clipped fixture must remain hittable: frame=\(chart.frame)")
        XCTAssertFalse(window.contains(clippedPoint.screenPoint), "fixture must put the selection coordinate off screen: frame=\(chart.frame), point=\(clippedPoint.screenPoint), window=\(window)")
        selectFirstGrammarBar(chart, in: app)
    }

    private func selectFirstGrammarBar(_ chart: XCUIElement, in app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        // isHittable only guarantees that SOME part of the canvas is visible.
        // Keep the entire frame on screen and let scrolling settle before a single tap.
        scrollGalleryOnScreen(chart, in: app, file: file, line: line)
        let window = app.windows.firstMatch.frame
        let point = chart.coordinate(withNormalizedOffset: CGVector(dx: 0.26, dy: 0.6))
        XCTAssertTrue(window.contains(chart.frame), "grammar chart must be fully visible before a coordinate tap: frame=\(chart.frame), point=\(point.screenPoint), window=\(window)", file: file, line: line)
        point.tap()
        let picked = app.staticTexts["gal-grammar-pick"].firstMatch
        XCTAssertTrue(waitForLabel(picked, "0", timeout: 3), "grammar first-bar selection: label=\(picked.label), frame=\(chart.frame), point=\(point.screenPoint)", file: file, line: line)
    }

    /// #4482 — the SwiftUI emit states the cross-platform defaults instead of
    /// leaving SwiftUI's own: a `<Field>` is a bordered box, a `<Button>` has
    /// button chrome, stacks start at the leading / top edge (two columns of
    /// buttons share their top), and a routed screen starts under the nav bar
    /// rather than centred in the screen. Before the fix every line was
    /// centred, the page floated mid-screen and buttons were text links.
    func test_tasksScreenLayoutMatchesTheOtherTargets() throws {
        let app = XCUIApplication()
        app.launchFresh()

        let username = app.textFields["login-username"].firstMatch
        XCTAssertTrue(username.waitToExist(timeout: 30), "Username field missing on login page")
        // `.roundedBorder` draws a ~34pt box; a bare field is only its ~22pt line.
        XCTAssertGreaterThanOrEqual(username.frame.height, 30, "login field has no box: \(username.frame)")
        username.tapAndType("ada", in: app, expecting: "ada")
        dismissKeyboard(app)
        let submit = app.buttons["login-submit"].firstMatch
        XCTAssertGreaterThanOrEqual(submit.frame.height, 30, "Continue has no button chrome: \(submit.frame)")
        submit.tap()

        let page = app.otherElements["tasks-page"].firstMatch
        XCTAssertTrue(page.waitToExist(timeout: 15), "Tasks page did not render after login")
        let navBar = app.navigationBars.firstMatch
        XCTAssertTrue(navBar.exists, "no navigation bar on the pushed tasks screen")
        XCTAssertLessThan(
            page.frame.minY - navBar.frame.maxY, 24,
            "tasks screen is not pinned under the nav bar (page \(page.frame), nav bar \(navBar.frame))"
        )

        let field = app.textFields["new-task-title"].firstMatch
        XCTAssertGreaterThanOrEqual(field.frame.height, 30, "new-task field has no box: \(field.frame)")

        // The two action columns are top-aligned in their Inline (they were
        // centred against each other, so unequal columns staggered).
        let add = app.buttons["new-task-add"].firstMatch
        let stats = app.buttons["tasks-stats"].firstMatch
        XCTAssertTrue(add.exists && stats.exists, "action buttons missing")
        XCTAssertEqual(add.frame.minY, stats.frame.minY, accuracy: 1, "action columns are not top-aligned: \(add.frame) vs \(stats.frame)")
        XCTAssertGreaterThanOrEqual(add.frame.height, 30, "Add has no button chrome: \(add.frame)")

        // Leading-aligned: the header row, the field and the first action column
        // start at the page's leading edge (the element's frame is its content
        // box, inside the padding), not centred within the page.
        let icon = app.images["header-icon"].firstMatch
        XCTAssertTrue(icon.waitToExist(timeout: 15), "header icon missing")
        XCTAssertEqual(icon.frame.minX, page.frame.minX, accuracy: 4, "header is not leading-aligned: \(icon.frame) in \(page.frame)")
        XCTAssertEqual(field.frame.minX, page.frame.minX, accuracy: 2, "field is not leading-aligned: \(field.frame) in \(page.frame)")
        XCTAssertEqual(add.frame.minX, page.frame.minX, accuracy: 2, "action column is not leading-aligned: \(add.frame) in \(page.frame)")
    }

    func test_authGateStoreMutationAndTypedParamsDetail() throws {
        let app = XCUIApplication()
        app.launchFresh()

        // Phase 1: login — flips the store's auth flag, the beforeEnter
        // guard on /tasks reads it and admits the navigation.
        let username = app.textFields["login-username"].firstMatch
        XCTAssertTrue(
            username.waitToExist(timeout: 30),
            "Username field missing on login page"
        )
        username.tapAndType("ab", in: app, expecting: "ab")
        dismissKeyboard(app)

        let submit = app.buttons["login-submit"].firstMatch
        XCTAssertTrue(submit.exists, "Continue button missing")

        // Phase 1a: the ERROR path — "ab" fails the min-3 validator:
        // the error text renders, navigation is BLOCKED (form.submit()
        // gates on validateAll), and we stay on the login page. This is
        // the device-scope proof of the form-binding arc.
        submit.tap()

        let validationError = app.staticTexts["At least 3 characters"].firstMatch
        XCTAssertTrue(
            validationError.waitToExist(timeout: 15),
            "Validator error text did not render — form.submit() did not run the validator"
        )
        XCTAssertTrue(
            app.otherElements["login-page"].firstMatch.exists,
            "Navigation was not blocked by the failing validator"
        )

        // Phase 1b: typing more characters fixes the field — setValue
        // re-validates after an error, so the message clears live.
        username.tapAndType("cde", in: app, expecting: "abcde")
        dismissKeyboard(app)
        submit.tap()

        let tasksPage = app.otherElements["tasks-page"].firstMatch
        XCTAssertTrue(
            tasksPage.waitToExist(timeout: 15),
            "Tasks page did not render within 5s after login — the store-backed beforeEnter gate did not admit the navigation"
        )

        // Icon-mapping arc (PR-1.3): the header's canonical
        // <Icon name="star"> maps to SF Symbol star.fill via ICON_MAP.
        let headerIcon = app.images["header-icon"].firstMatch
        XCTAssertTrue(
            headerIcon.waitToExist(timeout: 15),
            "Header icon missing — the canonical icon name did not map to an SF Symbol"
        )

        // Phase 2: add a task — proves the STORE list mutation
        // (.set spread-append on the @Observable singleton) re-renders
        // the keyed list.
        let titleField = app.textFields["new-task-title"].firstMatch
        XCTAssertTrue(titleField.exists, "New-task field missing on tasks page")
        titleField.tapAndType("Verify on the simulator", in: app, expecting: "Verify on the simulator")
        dismissKeyboard(app)

        let add = app.buttons["new-task-add"].firstMatch
        XCTAssertTrue(add.exists, "Add button missing on tasks page")
        add.tap()

        let newRow = app.staticTexts["Verify on the simulator"].firstMatch
        XCTAssertTrue(
            newRow.waitToExist(timeout: 15),
            "Added task did not appear — store .set() list mutation did not re-render"
        )

        // Phase 3: typed-params route — /tasks/1 constructs
        // TaskDetailPageParam(id: "1") in the dispatcher (auth-gated).
        let openFirst = app.buttons["tasks-open-first"].firstMatch
        XCTAssertTrue(openFirst.exists, "Open-task-1 button missing on tasks page")
        tapAfterScrolling(openFirst, in: app)

        let detailPage = app.otherElements["task-detail-page"].firstMatch
        XCTAssertTrue(
            detailPage.waitToExist(timeout: 15),
            "Task-detail page did not render within 5s — typed-params dispatch did not match /tasks/1"
        )

        let paramText = app.staticTexts["Viewing task 1"].firstMatch
        XCTAssertTrue(
            paramText.waitToExist(timeout: 15),
            "Typed param text missing — TaskDetailPageParam(id:) was not constructed from the matched segment"
        )

        // Phase 4: back to the list.
        let back = app.buttons["detail-back"].firstMatch
        XCTAssertTrue(back.exists, "Back button missing on detail page")
        back.tap()

        XCTAssertTrue(
            tasksPage.waitToExist(timeout: 15),
            "Did not return to tasks page within 5s after Back"
        )

        // Phase 5: networked fetch (the fetch-arc device proof) — the
        // quotes screen runs useFetch<Quote[]> through the emitted
        // URLSession `.task {}` harness against the CI fixture server
        // (http://127.0.0.1:8787 — the Simulator shares the host
        // loopback; ATS allows it via NSAllowsLocalNetworking). The
        // decoded rows asserted BY CONTENT (a fixture quote's text), so
        // a 200-with-wrong-body can't pass.
        let quotesNav = app.buttons["tasks-quotes"].firstMatch
        XCTAssertTrue(quotesNav.exists, "Quotes button missing on tasks page")
        quotesNav.tap()

        let quotesPage = app.otherElements["quotes-page"].firstMatch
        XCTAssertTrue(
            quotesPage.waitToExist(timeout: 15),
            "Quotes page did not render — /quotes route dispatch failed"
        )

        let firstQuote = app.staticTexts["Make it work, make it right, make it fast."].firstMatch
        XCTAssertTrue(
            firstQuote.waitToExist(timeout: 20),
            "Fetched quote text did not render — the URLSession harness did not resolve data from the fixture server (is the CI file server on 8787 up?)"
        )

        let quotesBack = app.buttons["quotes-back"].firstMatch
        XCTAssertTrue(quotesBack.exists, "Back button missing on quotes page")
        quotesBack.tap()

        XCTAssertTrue(
            tasksPage.waitToExist(timeout: 15),
            "Did not return to tasks page after quotes Back"
        )

        // Vocabulary-completion proof: Scroll (ScrollView) + remote Image
        // (AsyncImage over the fixture server) + Modal (.sheet/Dialog).
        let vocabNav = app.buttons["tasks-vocab"].firstMatch
        XCTAssertTrue(vocabNav.exists, "Vocab button missing on tasks page")
        vocabNav.tap()

        // Scroll (ScrollView) renders the page; the open-modal button +
        // remote-image node are in the tree. iOS needs NO import changes
        // for Scroll/Modal/AsyncImage (all native SwiftUI) — the
        // androidx-import fix this change carries is Kotlin-only, fully
        // proven by the Android gradle build + Espresso below. iOS just
        // confirms the screen renders; async-image DECODE timing and the
        // .sheet present are render-timing-flaky on the Simulator and
        // orthogonal to the import fix, so they're asserted on Android
        // (Compose) where the fix actually lands.
        // Type-agnostic query: SwiftUI collapses the page's root VStack into
        // its dominant child — here the <Scroll>'s `ScrollView` (the
        // `EmptyView().sheet` Modal sibling is zero-size) — so the
        // `vocab-page` identifier lands on a ScrollView, NOT an `Other`.
        // `app.otherElements[…]` (type-specific) never matches it. Query
        // across all descendant types so the page-container's element TYPE
        // (Other vs ScrollView, content-dependent) doesn't break the assert.
        let vocabPage = app.descendants(matching: .any)["vocab-page"].firstMatch
        XCTAssertTrue(
            vocabPage.waitToExist(timeout: 15),
            "Vocab page did not render — /vocab dispatch failed (Scroll wrap broke the screen?)"
        )
        let openModal = app.buttons["vocab-open-modal"].firstMatch
        XCTAssertTrue(
            openModal.waitToExist(timeout: 15),
            "Open-dialog button missing — the Modal/Button subtree did not render inside the Scroll"
        )
        let vocabBack = app.buttons["vocab-back"].firstMatch
        XCTAssertTrue(vocabBack.exists, "Back button missing on vocab page")
        tapAfterScrolling(vocabBack, in: app)
        XCTAssertTrue(
            tasksPage.waitToExist(timeout: 15),
            "Did not return to tasks after vocab Back"
        )

        // Phase 5.5: lifecycle (Phase 2 real-semantics proof). The
        // ErrorBoundary wraps a fetch to a MISSING path → the container
        // rejects → hasError true → its fallback renders. That fallback
        // appearing is the DETERMINISTIC discriminator vs the old inert
        // wrapper, which never showed a fallback. The Suspense's content
        // (lc-quote, from the good fetch) also renders after it settles.
        // Flow-native proof: createFlow → PyreonFlowState on the device. Each
        // assertion reads a value the NATIVE engine produced — a count after
        // addNode, the zoom after zoomIn, the selection after selectNode. The
        // labels are read as text so a wrong VALUE fails, not just a missing
        // element.
        let flowNav = app.buttons["tasks-flow"].firstMatch
        XCTAssertTrue(flowNav.exists, "Flow button missing on tasks page")
        tapAfterScrolling(flowNav, in: app)
        let flowPage = app.otherElements["flow-page"].firstMatch
        XCTAssertTrue(flowPage.waitToExist(timeout: 15), "Flow page did not render")
        let nodeCount = app.staticTexts["flow-node-count"].firstMatch
        XCTAssertTrue(nodeCount.waitToExist(timeout: 10), "flow-node-count missing")
        XCTAssertEqual(nodeCount.label, "2", "seeded node count")
        XCTAssertEqual(app.staticTexts["flow-edge-count"].firstMatch.label, "2", "seeded edge count")
        XCTAssertEqual(app.staticTexts["flow-zoom"].firstMatch.label, "zoom 1.0", "initial zoom")
        tapAfterScrolling(app.buttons["flow-add"].firstMatch, in: app)
        XCTAssertTrue(waitForLabel(nodeCount, "3", timeout: 5), "addNode did not reach the native engine (label: \(nodeCount.label))")
        tapAfterScrolling(app.buttons["flow-select"].firstMatch, in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["flow-selected-count"].firstMatch, "1", timeout: 5), "selectNode did not reach the native engine")
        // The RENDERER half (F3/F4): the <Flow> canvas and its chrome, a node
        // DRAG, and the Controls driving the same engine the labels read.
        // The drag runs FIRST, at the initial zoom 1: accessibility frames do
        // not follow the canvas scaleEffect, so at any other zoom a node's
        // reported frame is distorted and a coordinate drag misses it.
        let canvas = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Task flow")).firstMatch
        XCTAssertTrue(canvas.waitToExist(timeout: 10), "Flow canvas (ariaLabel) did not render")
        // The `wire` custom edge draws ARBITRARY SVG path data (a template
        // literal), parsed by the native runtime: its #16a34a stroke must paint.
        let wireGreen = colorPixels(canvas.screenshot().pngRepresentation, 0x16, 0xa3, 0x4a)
        XCTAssertGreaterThan(wireGreen, 50, "the custom edge's arbitrary SVG path did not paint natively (\(wireGreen) green px)")
        // At the right SCALE: the path ends at node 'b', seeded at graph x = 200
        // with the viewport still the origin at zoom 1, so 200pt from the
        // canvas edge.
        if let wire = colorMaxX(canvas.screenshot().pngRepresentation, 0x16, 0xa3, 0x4a) {
            let scale = Double(wire.width) / Double(canvas.frame.width)
            XCTAssertLessThanOrEqual(abs(Double(wire.maxX) - 200 * scale), 20 * scale, "the custom edge ends at \(Double(wire.maxX) / scale)pt, node 'b' is at 200pt")
        }
        // The added node 'c' is a custom node with an inline <svg>: an 8-unit
        // viewBox drawn at 16x16. Measured by AREA, not bounding box, so a stray
        // antialiased pixel elsewhere cannot stretch it: a 16pt square is
        // (16·scale)² px, and a viewBox that was not applied paints an 8pt one.
        let badgePx = colorPixels(canvas.screenshot().pngRepresentation, 0x7c, 0x3a, 0xed)
        XCTAssertGreaterThan(badgePx, 0, "the custom node's inline <svg> did not paint natively")
        let shot = UIImage(data: canvas.screenshot().pngRepresentation)!.cgImage!
        let badgeScale = Double(shot.width) / Double(canvas.frame.width)
        let badgeSide = Double(badgePx).squareRoot() / badgeScale
        XCTAssertLessThanOrEqual(abs(badgeSide - 16), 1.5, "the <svg> badge measures \(badgeSide)pt a side (\(badgePx) px), its size is 16x16")
        XCTAssertTrue(app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "minimap")).firstMatch.exists, "MiniMap chrome missing")
        let startNode = app.staticTexts["Start"].firstMatch
        XCTAssertTrue(startNode.waitToExist(timeout: 5), "node 'Start' did not render on the canvas")
        XCTAssertTrue(app.staticTexts["End"].firstMatch.exists, "node 'End' did not render on the canvas")
        XCTAssertTrue(app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "source handle out")).firstMatch.waitToExist(timeout: 5), "source handle did not render")
        XCTAssertTrue(app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "target handle in")).firstMatch.exists, "target handle did not render")
        let aPos = app.staticTexts["flow-a-pos"].firstMatch
        XCTAssertTrue(aPos.waitToExist(timeout: 5), "flow-a-pos missing")
        let before = aPos.label
        // The label reacts to an engine-driven move — the discriminator that
        // separates "the position channel is live" from "the drag gesture ran".
        tapAfterScrolling(app.buttons["flow-move"].firstMatch, in: app)
        // Swift renders a Double as "25.0"; Android as "25". Either is the moved position.
        XCTAssertTrue(waitForLabel(aPos, "25.0,35.0", timeout: 5) || aPos.label == "25,35", "updateNodePosition did not reach the label (label: \(aPos.label))")
        let placed = aPos.label
        let grab = startNode.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        // Slow, with a hold at each end: a fast synthesized drag reaches SwiftUI
        // as a single jump, and a DragGesture that never sees an intermediate
        // move does not fire.
        grab.press(forDuration: 0.3, thenDragTo: grab.withOffset(CGVector(dx: 70, dy: 40)), withVelocity: .slow, thenHoldForDuration: 0.4)
        let moved = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label != %@", placed), object: aPos)
        if XCTWaiter().wait(for: [moved], timeout: 5) != .completed { print("DIAG-HIERARCHY:\n\(app.debugDescription)") }
        XCTAssertNotEqual(aPos.label, placed, "dragging node 'Start' did not move it in the native engine (still \(aPos.label))")

        // A long-press on a node is the native context-menu gesture: it reaches
        // `flow.onNodeContextMenu`, which writes the node id to `flow-menu`.
        let menu = app.staticTexts["flow-menu"].firstMatch
        XCTAssertEqual(menu.label, "none", "no context menu has been requested yet")
        app.staticTexts["End"].firstMatch.press(forDuration: 1.0)
        XCTAssertTrue(waitForLabel(menu, "menu b", timeout: 5), "a long-press on node 'End' did not reach onNodeContextMenu (label: \(menu.label))")
        // (Hover is asserted on Android only: XCUITest on iOS has no pointer
        // hover to synthesise, `XCUIElement.hover()` is macOS-only.)

        func labelled(_ label: String) -> XCUIElement {
            app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", label)).firstMatch
        }
        let edgeCount = app.staticTexts["flow-edge-count"].firstMatch
        let selectedIds = app.staticTexts["flow-selected-ids"].firstMatch

        // connectionMode 'strict' (the default), with B selected (raised): with e1 removed, a drag that
        // STARTS on node b's target handle and drops on node a's source handle
        // still creates the edge, in the source -> target direction.
        tapAfterScrolling(app.buttons["flow-drop-e1"].firstMatch, in: app)
        XCTAssertTrue(waitForLabel(edgeCount, "1", timeout: 5), "removeEdge('e1') did not reach the engine (label: \(edgeCount.label))")
        let vpBeforeConnect = app.staticTexts["flow-vp"].firstMatch.label
        let fromHandle = labelled("target handle in").coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        let toHandle = labelled("source handle out").coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        fromHandle.press(forDuration: 0.3, thenDragTo: toHandle, withVelocity: .slow, thenHoldForDuration: 0.3)
        XCTAssertTrue(waitForLabel(edgeCount, "2", timeout: 5), "a drag from a target handle to a source handle did not connect under strict mode (edges: \(edgeCount.label), connect: \(app.staticTexts["flow-connect"].firstMatch.label), viewport: \(vpBeforeConnect) -> \(app.staticTexts["flow-vp"].firstMatch.label))")

        // zIndex: A and B overlap, B later in the array, A raised to zIndex 5
        // with nothing selected. A tap where they overlap must reach A.
        tapAfterScrolling(app.buttons["flow-stack"].firstMatch, in: app)
        XCTAssertTrue(waitForLabel(aPos, "0.0,0.0", timeout: 5) || aPos.label == "0,0", "flow-stack did not move A (label: \(aPos.label))")
        XCTAssertTrue(waitForLabel(selectedIds, "none", timeout: 5), "flow-stack did not clear the selection (label: \(selectedIds.label))")
        app.staticTexts["Start"].firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        XCTAssertTrue(waitForLabel(selectedIds, "a", timeout: 5), "a tap where A (zIndex 5) overlaps B did not reach A (label: \(selectedIds.label))")

        // Auto-pan: holding the dragged node at the canvas edge pans the viewport.
        let vp = app.staticTexts["flow-vp"].firstMatch
        let vpBefore = vp.label
        let canvasEdge = labelled("Task flow").coordinate(withNormalizedOffset: CGVector(dx: 0.98, dy: 0.5))
        app.staticTexts["Start"].firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
            .press(forDuration: 0.3, thenDragTo: canvasEdge, withVelocity: .slow, thenHoldForDuration: 1.0)
        let panned = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label != %@", vpBefore), object: vp)
        XCTAssertEqual(XCTWaiter().wait(for: [panned], timeout: 5), .completed, "holding a node at the canvas edge did not auto-pan (viewport still \(vp.label))")

        tapAfterScrolling(app.buttons["flow-zoom-in"].firstMatch, in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["flow-zoom"].firstMatch, "zoom 1.2", timeout: 5), "zoomIn did not reach the native engine (label: \(app.staticTexts["flow-zoom"].firstMatch.label))")
        // Tapped past maxZoom (2) so the asserted value is the clamp, not a float product.
        let zoomIn = app.buttons["Zoom in"].firstMatch
        XCTAssertTrue(zoomIn.exists, "Controls zoom-in button missing")
        for _ in 0..<4 { zoomIn.tap() }
        XCTAssertTrue(waitForLabel(app.staticTexts["flow-zoom"].firstMatch, "zoom 2.0", timeout: 5), "Controls zoom-in did not clamp the engine at maxZoom (label: \(app.staticTexts["flow-zoom"].firstMatch.label))")
        app.buttons["Fit view"].firstMatch.tapWhenReady()

        tapAfterScrolling(app.buttons["flow-back"].firstMatch, in: app)
        XCTAssertTrue(app.otherElements["tasks-page"].firstMatch.waitToExist(timeout: 10), "flow-back did not return to tasks")

        // F6 scale proof: 400 nodes with culling on. Every assertion is a COUNT
        // or an identity, so it is deterministic on any simulator; a timing
        // would not be.
        tapAfterScrolling(app.buttons["tasks-flow-scale"].firstMatch, in: app)
        XCTAssertTrue(app.otherElements["flow-scale-page"].firstMatch.waitToExist(timeout: 15), "Flow scale page did not render")
        let scaleTotal = app.staticTexts["flow-scale-total"].firstMatch
        XCTAssertEqual(scaleTotal.label, "0", "the scale flow starts empty")
        app.buttons["flow-scale-load"].firstMatch.tapWhenReady()
        XCTAssertTrue(waitForLabel(scaleTotal, "400", timeout: 15), "loading the grid did not reach the engine (label: \(scaleTotal.label))")
        let gridNodes = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "grid node "))
        func node(_ index: Int) -> XCUIElement {
            app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "grid node \(index)")).firstMatch
        }
        XCTAssertTrue(node(0).waitToExist(timeout: 10), "the first grid node did not render at the origin viewport")
        // The ceiling: a phone canvas shows a few columns of 200pt-spaced nodes.
        // Mounting all 400 would mean culling is off.
        let mountedAtOrigin = gridNodes.count
        XCTAssertGreaterThan(mountedAtOrigin, 1, "culling kept too few nodes")
        XCTAssertLessThanOrEqual(mountedAtOrigin, 40, "culling mounted \(mountedAtOrigin) of 400 nodes at the origin viewport")
        // The grid renders through a CUSTOM node with its own handles, so its
        // renderer is culled too: one target handle per mounted node, no more.
        let targetHandles = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "target handle in"))
        XCTAssertEqual(targetHandles.count, mountedAtOrigin, "custom-node handles are not culled with their nodes")
        // Panning swaps WHICH nodes are mounted: node 0 leaves, node 170 (row 8,
        // column 10, placed exactly at the new viewport origin) arrives.
        app.buttons["flow-scale-pan"].firstMatch.tapWhenReady()
        XCTAssertTrue(node(170).waitToExist(timeout: 10), "panning did not mount the node now at the viewport origin")
        XCTAssertFalse(node(0).exists, "node 0 stayed mounted after it was panned far off screen")
        XCTAssertLessThanOrEqual(gridNodes.count, 40, "culling mounted \(gridNodes.count) nodes after the pan")
        // A node that scrolled in is live: dragging it reaches the engine.
        let farPos = app.staticTexts["flow-scale-far-pos"].firstMatch
        let farBefore = farPos.label
        let farGrab = node(170).coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        farGrab.press(forDuration: 0.3, thenDragTo: farGrab.withOffset(CGVector(dx: 60, dy: 30)), withVelocity: .slow, thenHoldForDuration: 0.4)
        let farMoved = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label != %@", farBefore), object: farPos)
        XCTAssertEqual(XCTWaiter().wait(for: [farMoved], timeout: 5), .completed, "dragging a panned-in node did not move it (still \(farPos.label))")
        // Pinching out zooms the engine and widens the culled set, and the set
        // stays bounded rather than falling back to every node.
        let scaleZoom = app.staticTexts["flow-scale-zoom"].firstMatch
        let zoomBefore = scaleZoom.label
        let scaleCanvas = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Scale flow")).firstMatch
        scaleCanvas.pinch(withScale: 0.5, velocity: -1)
        let zoomed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label != %@", zoomBefore), object: scaleZoom)
        XCTAssertEqual(XCTWaiter().wait(for: [zoomed], timeout: 5), .completed, "pinching did not zoom the scale flow (label: \(scaleZoom.label))")
        XCTAssertLessThan(gridNodes.count, 200, "culling mounted \(gridNodes.count) of 400 nodes after zooming out")
        tapAfterScrolling(app.buttons["flow-scale-back"].firstMatch, in: app)
        XCTAssertTrue(app.otherElements["tasks-page"].firstMatch.waitToExist(timeout: 10), "flow-scale-back did not return to tasks")

        let lifecycleNav = app.buttons["tasks-lifecycle"].firstMatch
        XCTAssertTrue(lifecycleNav.exists, "Lifecycle button missing on tasks page")
        lifecycleNav.tap()

        let lifecyclePage = app.otherElements["lifecycle-page"].firstMatch
        XCTAssertTrue(
            lifecyclePage.waitToExist(timeout: 15),
            "Lifecycle page did not render"
        )
        // DIAGNOSTIC: check the GOOD fetch (Suspense content) first — if it
        // renders, the fetch+observation pipeline works and the host
        // fixture server is reachable. Then the error path.
        let suspenseContent = app.staticTexts["lc-quote"].firstMatch
        if !suspenseContent.waitToExist(timeout: 20) {
            print("DIAG-HIERARCHY:\n\(app.debugDescription)")
        }
        XCTAssertTrue(
            suspenseContent.exists,
            "Suspense content did not render after the fetch settled"
        )
        let errorFallback = app.staticTexts["lc-error"].firstMatch
        if !errorFallback.waitToExist(timeout: 20) {
            print("DIAG-HIERARCHY-ERR:\n\(app.debugDescription)")
        }
        XCTAssertTrue(
            errorFallback.exists,
            "ErrorBoundary fallback did not show — the boundary did not observe the failed fetch's error (real semantics broken)"
        )
        let lifecycleBack = app.buttons["lifecycle-back"].firstMatch
        XCTAssertTrue(lifecycleBack.exists, "Back button missing on lifecycle page")
        lifecycleBack.tap()
        XCTAssertTrue(
            tasksPage.waitToExist(timeout: 15),
            "Did not return to tasks after lifecycle Back"
        )

        // Phase 5.6: stats — the 2026-07 P1-sprint vocabulary in one page:
        // Object.keys/values over a DECLARED struct (typeRef resolution),
        // seeded reduce, Double division, the filter-map flatMap idiom, a
        // 2-param indexed filter with Int×Double coercion + mixed
        // comparison, and an identity-keyed <For> over a string list
        // (id: \.self — the For-by fix this page surfaced). Int-derived
        // texts are asserted exactly ("247" / "2"); Double TEXT is not
        // (Swift/Kotlin stringify Doubles differently) — the average
        // rendering at all proves the Double pipeline.
        let statsNav = app.buttons["tasks-stats"].firstMatch
        XCTAssertTrue(statsNav.exists, "Stats button missing on tasks page")
        statsNav.tap()

        let statsPage = app.otherElements["stats-page"].firstMatch
        XCTAssertTrue(
            statsPage.waitToExist(timeout: 15),
            "Stats page did not render"
        )
        let statsTotal = app.staticTexts["stats-total"].firstMatch
        XCTAssertTrue(statsTotal.waitToExist(timeout: 10), "Stats total missing")
        XCTAssertEqual(statsTotal.label, "247", "Object.values reduce total wrong")
        let statsHigh = app.staticTexts["stats-high"].firstMatch
        XCTAssertTrue(statsHigh.exists, "Stats high-count missing")
        XCTAssertEqual(statsHigh.label, "2", "filter-map high count wrong")
        let statsAvg = app.staticTexts["stats-average"].firstMatch
        XCTAssertTrue(statsAvg.exists, "Stats average (Double pipeline) missing")
        // #3255: the plot engine's native HOST — `<SankeyChart>` lowers to a
        // SwiftUI Canvas walking the generated engine's draw list. The canvas
        // carries the testid as its identifier and the title as its label;
        // a Canvas is not a type-specific element, so query by ANY type. A
        // non-zero frame proves the host was laid out (GeometryReader +
        // .frame(height:)), not merely present in the tree.
        let statsFlow = app.descendants(matching: .any).matching(identifier: "stats-flow").firstMatch
        XCTAssertTrue(statsFlow.waitToExist(timeout: 10), "Sankey chart canvas missing on stats page")
        XCTAssertGreaterThan(statsFlow.frame.height, 100, "Sankey chart canvas has no height")
        XCTAssertGreaterThan(statsFlow.frame.width, 100, "Sankey chart canvas has no width")
        // #3257: `onSelectIndex` — a tap on the canvas runs the engine's hit test
        // (hitSankeyIndex over the same layout the canvas painted) and binds the
        // node index. The first band (Backlog) sits at x 80–96 inside the canvas
        // (the host's 80pt gutter) and spans nearly the full height, so a tap at
        // (88, 80) from the canvas origin lands on node 0; the bound text proves
        // the gesture reached the state, not merely that a gesture exists.
        let flowPick = app.staticTexts["stats-flow-pick"].firstMatch
        XCTAssertTrue(flowPick.waitToExist(timeout: 10), "flow pick text missing")
        XCTAssertEqual(flowPick.label, "-1", "no tap yet, pick should be -1")
        let flowPoint = statsFlow.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0)).withOffset(CGVector(dx: 88, dy: 80))
        assertPointsOnScreen([flowPoint], in: app)
        flowPoint.tap()
        XCTAssertTrue(
            waitForLabel(flowPick, "0", timeout: 10),
            "tap on the first Sankey band did not bind node 0 (label: \(flowPick.label))"
        )
        // #3263: `<PlotChart marks>` — the cartesian family natively. The bars
        // canvas carries the testid; a tap runs the engine's plotHitBars over
        // the same spec the canvas painted. Three category bands share the plot
        // (left gutter ~35pt for the y labels), so (90, 100) from the canvas
        // origin is inside the first bar — every bar spans that height, with
        // or without the preset strip that shortens the plot from below.
        let statsBars = app.descendants(matching: .any).matching(identifier: "stats-bars").firstMatch
        XCTAssertTrue(statsBars.waitToExist(timeout: 10), "bar chart canvas missing on stats page")
        XCTAssertGreaterThan(statsBars.frame.height, 100, "bar chart canvas has no height")
        // The canvas carries the engine's DATA DESCRIPTION as its accessibility
        // label — the sentence the web `aria-label` reads — so VoiceOver says
        // what the chart shows instead of announcing a blank rectangle. Built
        // from the same series the canvas painted, so the title, the series
        // label and the range are all in it.
        let barsLabel = statsBars.label
        XCTAssertTrue(
            barsLabel.contains("Scores by subject"),
            "bar chart canvas is not described for VoiceOver (label: \(barsLabel))"
        )
        XCTAssertTrue(
            barsLabel.contains("Score") && barsLabel.contains("3 categories"),
            "the description does not carry the painted series and categories (label: \(barsLabel))"
        )
        let barPick = app.staticTexts["stats-bars-pick"].firstMatch
        XCTAssertTrue(barPick.waitToExist(timeout: 10), "bar pick text missing")
        XCTAssertEqual(barPick.label, "-1", "no tap yet, bar pick should be -1")
        XCTAssertTrue(app.windows.firstMatch.frame.contains(statsBars.frame), "bar gestures require the whole canvas on screen: \(statsBars.frame)")
        statsBars.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0)).withOffset(CGVector(dx: 90, dy: 100)).tap()
        XCTAssertTrue(
            waitForLabel(barPick, "0", timeout: 10),
            "tap on the first bar did not bind index 0 (label: \(barPick.label))"
        )
        // #3268: `<PlotChart dataZoom>` — a pinch drives the engine's fraction
        // window through MagnificationGesture. 4.5x on three rows keeps only
        // row 1 (any scale in 3…6 does), so the sole band now IS 'art' and a
        // tap must report the GLOBAL index 1: gesture, slice and rebase, together.
        statsBars.pinch(withScale: 4.5, velocity: 2)
        statsBars.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0)).withOffset(CGVector(dx: 90, dy: 100)).tap()
        XCTAssertTrue(
            waitForLabel(barPick, "1", timeout: 10),
            "after the pinch, a tap on the sole band did not bind the GLOBAL index 1 (label: \(barPick.label))"
        )
        // #3270: `<PlotChart zoomPresets>` — the engine lays the strip out along
        // the canvas bottom (22pt), right-aligned: 'all' is the last button (~34pt
        // wide, centred ~25pt in from the right edge), 'last 1' sits left of it
        // (~49pt wide, centred ~72pt in). 'last 1' keeps only the LAST row, so the
        // sole band must report the GLOBAL index 2; 'all' restores every row and
        // the first band is row 0 again. A missed button leaves the previous
        // window in place, which the next band tap exposes as the wrong index.
        let barsW = statsBars.frame.width
        let barsH = statsBars.frame.height
        statsBars.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0)).withOffset(CGVector(dx: barsW - 72, dy: barsH - 11)).tap()
        statsBars.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0)).withOffset(CGVector(dx: 90, dy: 100)).tap()
        XCTAssertTrue(
            waitForLabel(barPick, "2", timeout: 10),
            "after the 'last 1' preset, a tap on the sole band did not bind the GLOBAL index 2 (label: \(barPick.label))"
        )
        statsBars.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0)).withOffset(CGVector(dx: barsW - 25, dy: barsH - 11)).tap()
        statsBars.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0)).withOffset(CGVector(dx: 90, dy: 100)).tap()
        XCTAssertTrue(
            waitForLabel(barPick, "0", timeout: 10),
            "after the 'all' preset, a tap on the first band did not bind index 0 again (label: \(barPick.label))"
        )
        // #3272: the legend tap toggle. The chart has no title chrome, so the
        // legend row sits at the canvas top INSET by the engine's 8pt pad
        // (`placeLegend`, #3416 — the emit used to draw it at x 0, y 0, which
        // is 8pt left and 8pt above where a browser puts it): the 'Score'
        // entry box spans x 8…~52, y 8…19, so a tap at (20, 13) is inside it.
        // Hiding the only series leaves no bar geometry, so the band tap reports
        // -1; a second entry tap brings the series back and the band is 0 again.
        statsBars.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0)).withOffset(CGVector(dx: 20, dy: 13)).tap()
        statsBars.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0)).withOffset(CGVector(dx: 90, dy: 100)).tap()
        XCTAssertTrue(
            waitForLabel(barPick, "-1", timeout: 10),
            "after hiding the series from the legend entry, the band tap did not report -1 (label: \(barPick.label))"
        )
        statsBars.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0)).withOffset(CGVector(dx: 20, dy: 13)).tap()
        statsBars.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0)).withOffset(CGVector(dx: 90, dy: 100)).tap()
        XCTAssertTrue(
            waitForLabel(barPick, "0", timeout: 10),
            "after showing the series again from the legend entry, the band tap did not bind 0 (label: \(barPick.label))"
        )
        // #3274: the navigator strip (x 8…W-8, centred 40pt above the canvas
        // bottom, above the preset strip). Dragging the LEFT handle right by 55%
        // of the strip leaves rows 1..2, so the first band is the GLOBAL index 1;
        // dragging the band left by 55% brings rows 0..1 back, so it is 0 again.
        let navY = barsH - 40
        let stripW = barsW - 16
        let navOrigin = statsBars.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0))
        navOrigin.withOffset(CGVector(dx: 10, dy: navY)).press(forDuration: 0.2, thenDragTo: navOrigin.withOffset(CGVector(dx: 10 + stripW * 0.55, dy: navY)))
        let zoomText = app.staticTexts["stats-zoom"].firstMatch
        XCTAssertTrue(
            waitForLabel(zoomText, "55-100", timeout: 10),
            "onZoom did not report the window the navigator drag produced (label: \(zoomText.label))"
        )
        statsBars.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0)).withOffset(CGVector(dx: 90, dy: 100)).tap()
        XCTAssertTrue(
            waitForLabel(barPick, "1", timeout: 10),
            "after dragging the navigator's left handle, the first band did not bind the GLOBAL index 1 (label: \(barPick.label))"
        )
        navOrigin.withOffset(CGVector(dx: 8 + stripW * 0.775, dy: navY)).press(forDuration: 0.2, thenDragTo: navOrigin.withOffset(CGVector(dx: 8 + stripW * 0.225, dy: navY)))
        statsBars.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0)).withOffset(CGVector(dx: 90, dy: 100)).tap()
        XCTAssertTrue(
            waitForLabel(barPick, "0", timeout: 10),
            "after dragging the navigator band left, the first band did not bind 0 again (label: \(barPick.label))"
        )
        // #3277: `<PlotChart brush>` — a plain drag across the brush-only line
        // chart's plot (x 50 → W-30, y 60) selects every row → '0-2' through the
        // named onBrush; a tap on the plot clears it → 'none'.
        let statsBrush = app.descendants(matching: .any).matching(identifier: "stats-brush").firstMatch
        XCTAssertTrue(statsBrush.waitToExist(timeout: 10), "brush chart canvas missing on stats page")
        let brushSel = app.staticTexts["stats-brush-sel"].firstMatch

        // The INDICATOR marks, on the device. `sma` lowers to the crossing
        // `smaValues` and the `bollinger` spread expands to a band plus its
        // middle line — so this is the only place that chain runs on a real
        // simulator rather than through a stub typecheck.
        //
        // The band is what makes the label decisive: "upper bound" appears only
        // if the two-channel a11y crossing worked AND the envelope arithmetic
        // produced numbers. A chart that emitted nothing would still have a
        // label, so the title alone would not prove anything.
        let indicators = app.descendants(matching: .any).matching(identifier: "stats-indicators").firstMatch
        XCTAssertTrue(indicators.waitToExist(timeout: 10), "indicator chart canvas missing on stats page")
        XCTAssertGreaterThan(indicators.frame.height, 60, "indicator chart canvas has no height")
        let indLabel = indicators.label
        XCTAssertTrue(indLabel.contains("Weekly load"), "indicator chart label lost its title: \(indLabel)")
        XCTAssertTrue(indLabel.contains("upper bound"), "the bollinger band did not describe its two bounds: \(indLabel)")
        XCTAssertTrue(indLabel.contains("lower bound"), "the bollinger band did not describe its two bounds: \(indLabel)")
        XCTAssertTrue(brushSel.waitToExist(timeout: 10), "brush selection text missing")
        XCTAssertEqual(brushSel.label, "none", "no brush yet, selection should be none")
        let brushOrigin = statsBrush.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0))
        let brushStart = brushOrigin.withOffset(CGVector(dx: 50, dy: 60))
        let brushEnd = brushOrigin.withOffset(CGVector(dx: statsBrush.frame.width - 30, dy: 60))
        let brushClear = brushOrigin.withOffset(CGVector(dx: 60, dy: 60))
        assertPointsOnScreen([brushStart, brushEnd, brushClear], in: app)
        brushStart.press(forDuration: 0.2, thenDragTo: brushEnd)
        XCTAssertTrue(
            waitForLabel(brushSel, "0-2", timeout: 10),
            "a drag across the plot did not brush every row (label: \(brushSel.label))"
        )
        brushClear.tap()
        XCTAssertTrue(
            waitForLabel(brushSel, "none", timeout: 10),
            "a tap did not clear the brush (label: \(brushSel.label))"
        )
        let statsBack = app.buttons["stats-back"].firstMatch
        XCTAssertTrue(statsBack.exists, "Back button missing on stats page")
        statsBack.tap()
        XCTAssertTrue(
            tasksPage.waitToExist(timeout: 15),
            "Did not return to tasks after stats Back"
        )

        // #3279: the DASHBOARD — the native wave's gate. Six families on one
        // shared-source page. Repaint: the funnel's data is a signal; the tap on
        // its top slab reads 'Leads', a button drops that stage, and the SAME tap
        // then reads 'Qualified' — the hit test ran over the re-laid-out canvas.
        let dashNav = app.buttons["tasks-dashboard"].firstMatch
        XCTAssertTrue(dashNav.waitToExist(timeout: 10), "Dashboard button missing on tasks page")
        dashNav.tap()
        let dashPage = app.otherElements["dash-page"].firstMatch
        XCTAssertTrue(dashPage.waitToExist(timeout: 15), "Dashboard page did not render")
        let dashFunnel = app.descendants(matching: .any).matching(identifier: "dash-funnel").firstMatch
        XCTAssertTrue(dashFunnel.waitToExist(timeout: 10), "funnel canvas missing on dashboard")
        let dashStage = app.staticTexts["dash-stage"].firstMatch
        XCTAssertEqual(dashStage.label, "none", "no funnel tap yet")
        let funnelTop = dashFunnel.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0)).withOffset(CGVector(dx: 0, dy: 30))
        assertPointsOnScreen([funnelTop], in: app)
        funnelTop.tap()
        XCTAssertTrue(waitForLabel(dashStage, "Leads", timeout: 10), "tap on the top slab did not select Leads (label: \(dashStage.label))")
        app.buttons["dash-drop"].firstMatch.tapWhenReady()
        assertPointsOnScreen([funnelTop], in: app)
        funnelTop.tap()
        XCTAssertTrue(waitForLabel(dashStage, "Qualified", timeout: 10), "after dropping the first stage, the same tap did not select Qualified — the funnel did not repaint (label: \(dashStage.label))")
        let dashLoad = app.staticTexts["dash-load"].firstMatch
        XCTAssertEqual(dashLoad.label, "40", "gauge load should start at 40")
        app.buttons["dash-load-up"].firstMatch.tapWhenReady()
        XCTAssertTrue(waitForLabel(dashLoad, "65", timeout: 10), "Load +25 did not move the gauge's signal (label: \(dashLoad.label))")
        for id in ["dash-gauge", "dash-pie", "dash-radar", "dash-heat", "dash-tree", "dash-box"] {
            XCTAssertTrue(app.descendants(matching: .any).matching(identifier: id).firstMatch.exists, "\(id) canvas missing on dashboard")
        }
        // The radar's tap (it had NONE on either target): the first axis points
        // straight up, the Core team scores 4 of 5 on it, the radius is
        // min(W, 200)/2 − 3·fontSize = 67 with the labels on, so the vertex sits
        // at (W/2, 100 − 67·0.8 ≈ 46) — inside the engine's 8pt tolerance.
        let dashRadar = app.descendants(matching: .any).matching(identifier: "dash-radar").firstMatch
        let radarHit = app.staticTexts["dash-radar-hit"].firstMatch
        XCTAssertEqual(radarHit.label, "none", "no radar tap yet")
        // A coordinate tap is relative to the element, so the element has to be
        // ON SCREEN first, then the exact vertex must also be visible.
        scrollIntoView(dashRadar, in: app)
        waitForScrollToSettle(dashRadar)
        XCTAssertTrue(dashRadar.isHittable, "radar canvas never became hittable")
        let radarVertex = { dashRadar.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0)).withOffset(CGVector(dx: 0, dy: 46)) }
        liftTapOnlyCanvas(dashRadar, until: radarVertex, in: app)
        let radarPoint = radarVertex()
        assertPointsOnScreen([radarPoint], in: app)
        radarPoint.tap()
        XCTAssertTrue(waitForLabel(radarHit, "S0A0", timeout: 10), "tap on the radar's first vertex did not report series 0 / axis 0 (label: \(radarHit.label))")
        // The boxplot host crossed: two bands, a tap in the left third is box 0, in the right third box 1.
        let dashBox = app.descendants(matching: .any).matching(identifier: "dash-box").firstMatch
        let boxPick = app.staticTexts["dash-box-pick"].firstMatch
        XCTAssertEqual(boxPick.label, "-1", "no boxplot tap yet")
        // The boxplot sits last on the dashboard, below the fold on a phone —
        // the first version of this assertion tapped an off-screen coordinate
        // and read the resulting -1 as a failed hit test.
        scrollIntoView(dashBox, in: app)
        waitForScrollToSettle(dashBox)
        XCTAssertTrue(dashBox.isHittable, "boxplot canvas never became hittable")
        liftTapOnlyCanvas(dashBox, until: { dashBox.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)) }, in: app)
        let boxPoint = dashBox.coordinate(withNormalizedOffset: CGVector(dx: 0.35, dy: 0.5))
        let boxRightPoint = dashBox.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.5))
        assertPointsOnScreen([boxPoint, boxRightPoint], in: app)
        boxPoint.tap()
        XCTAssertTrue(waitForLabel(boxPick, "0", timeout: 10), "tap on the left band did not select box 0 (label: \(boxPick.label))")
        boxRightPoint.tap()
        XCTAssertTrue(waitForLabel(boxPick, "1", timeout: 10), "tap on the right band did not select box 1 (label: \(boxPick.label))")
        app.buttons["dash-back"].firstMatch.tapWhenReady()
        XCTAssertTrue(tasksPage.waitToExist(timeout: 15), "Did not return to tasks after dashboard Back")

        // The GALLERY — the ten chart families that had never rendered on a
        // device. Nine of nineteen lowered hosts were device-proven before
        // this; the other ten rested on stub typechecking, which catches a
        // type error and cannot catch a chart that paints nothing.
        //
        // These assert that each family lays out a visible canvas from shared
        // source. The dashboard above proves interaction, and its taps are
        // tuned to ITS layout — which is why
        // these live on their own page rather than as more rows there.
        let galleryBtn = app.buttons["tasks-gallery"].firstMatch
        XCTAssertTrue(galleryBtn.exists, "Chart gallery button missing on tasks page")
        galleryBtn.tap()
        let galPage = app.otherElements["gal-page"].firstMatch
        XCTAssertTrue(galPage.waitToExist(timeout: 15), "Chart gallery page did not render")
        for id in [
            "gal-calendar", "gal-candlestick", "gal-gantt", "gal-graph", "gal-map",
            "gal-parallel", "gal-polar", "gal-river", "gal-sunburst", "gal-tree",
            "gal-grammar-bars", "gal-grammar-pie",
            "gal-direct-labels", "gal-date-axis", "gal-zoom-window", "gal-cell-visualmap",
        ] {
            let canvas = app.descendants(matching: .any).matching(identifier: id).firstMatch
            // Scrolled into view first: ten charts do not fit on a phone, and
            // an off-screen element's `exists` is true while its frame is not
            // meaningful — the same trap that made the boxplot assertion read
            // an off-screen tap as a failed hit test.
            XCTAssertTrue(canvas.waitToExist(timeout: 10), "\(id) canvas missing on the gallery")
            scrollGalleryOnScreen(canvas, in: app, fullyVisible: false)
            XCTAssertFalse(canvas.frame.isEmpty, "\(id) rendered with an empty frame — it laid out to nothing")
        }
        // The checks below run in PAGE ORDER, not in the order they were written. The
        // loop above ends at the last canvas, so they step back up to the grammar bars,
        // the route trail and the map, then go down once: toolbox, brush, series, growth,
        // the hosted flow, save, Back. Each drag of this page is 3–4 s on a simulator
        // (6–7 s on the CI runner); in written order the page was crossed four times, 39
        // drags. Every check owns its chart and its labels, so the order changes nothing
        // they assert.
        // The stable `<Chart>` grammar on device: a tap on the first bar
        // reaches the chart's `onSelect` with index 0, through the same host
        // the grammar desugars to at compile time.
        let grammarBars = app.descendants(matching: .any).matching(identifier: "gal-grammar-bars").firstMatch
        // (Checked before the chart tap below: it needs no gesture, so a flaky
        // tap cannot hide it.)
        // The framework-wide colour mode: under <ColorModeProvider mode="dark"> a
        // component's own useColorMode() reads "dark" whatever the Simulator's
        // appearance (it runs light), because the provider pins SwiftUI's
        // colorScheme for its subtree.
        let colorMode = app.staticTexts["gal-color-mode"].firstMatch
        XCTAssertTrue(colorMode.waitToExist(timeout: 10), "gal-color-mode missing on the gallery")
        XCTAssertEqual(colorMode.label, "dark", "useColorMode() under a pinned provider")
        selectFirstGrammarBar(grammarBars, in: app)
        // The geo route trail MOVES too: two screenshots half a second apart differ.
        let geoTrail = app.descendants(matching: .any).matching(identifier: "gal-geo-trail").firstMatch
        XCTAssertTrue(geoTrail.waitToExist(timeout: 10), "gal-geo-trail canvas missing on the gallery")
        // The animated chart must be visible before either screenshot. Reuse
        // the same bounded scroll path as gestures, including its safe label origin.
        scrollGalleryOnScreen(geoTrail, in: app)
        let geoTrailBefore = geoTrail.screenshot().pngRepresentation
        RunLoop.current.run(until: Date().addingTimeInterval(0.5))
        XCTAssertNotEqual(geoTrailBefore, geoTrail.screenshot().pngRepresentation, "gal-geo-trail did not move between frames (frame \(geoTrail.frame), window \(app.windows.firstMatch.frame))")
        // The map ROAMS: a horizontal drag pans it, so its canvas differs.
        let roamMap = app.descendants(matching: .any).matching(identifier: "gal-map").firstMatch
        XCTAssertTrue(roamMap.waitToExist(timeout: 10), "gal-map canvas missing on the gallery")
        scrollGalleryOnScreen(roamMap, in: app)
        let mapBefore = roamMap.screenshot().pngRepresentation
        let mapGrab = roamMap.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5))
        mapGrab.press(forDuration: 0.1, thenDragTo: mapGrab.withOffset(CGVector(dx: 90, dy: 0)), withVelocity: .slow, thenHoldForDuration: 0.2)
        RunLoop.current.run(until: Date().addingTimeInterval(0.4))
        XCTAssertNotEqual(mapBefore, roamMap.screenshot().pngRepresentation, "dragging the roaming map did not pan it")
        // The toolbox (dataZoom, back, dataView, line, bar, restore — right-aligned, 25pt apart at the top).
        let toolbox = app.descendants(matching: .any).matching(identifier: "gal-toolbox").firstMatch
        XCTAssertTrue(toolbox.waitToExist(timeout: 10), "gal-toolbox missing on the gallery")
        scrollGalleryOnScreen(toolbox, in: app)
        let tbOrigin = toolbox.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0))
        let tool = { (i: Int) -> XCUICoordinate in tbOrigin.withOffset(CGVector(dx: toolbox.frame.width - 9.5 - 25.0 * Double(5 - i), dy: 9.5)) }
        let tbZoom = app.staticTexts["gal-toolbox-zoom"].firstMatch
        tool(0).tap()
        tbOrigin.withOffset(CGVector(dx: toolbox.frame.width * 0.5, dy: toolbox.frame.height * 0.5)).press(forDuration: 0.1, thenDragTo: tbOrigin.withOffset(CGVector(dx: toolbox.frame.width * 0.58, dy: toolbox.frame.height * 0.5)), withVelocity: .slow, thenHoldForDuration: 0.2)
        let zoomedAway = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label != %@", "0-100"), object: tbZoom)
        XCTAssertEqual(XCTWaiter().wait(for: [zoomedAway], timeout: 5), .completed, "the toolbox box zoom did not zoom (label: \(tbZoom.label))")
        tool(1).tap()
        XCTAssertTrue(waitForLabel(tbZoom, "0-100", timeout: 5), "back did not undo the box zoom (label: \(tbZoom.label))")
        tool(2).tap()
        let dataView = app.descendants(matching: .any).matching(identifier: "pyreon-dataview").firstMatch
        XCTAssertTrue(dataView.waitToExist(timeout: 5), "the data view did not open")
        app.buttons["pyreon-dataview-close"].firstMatch.tapWhenReady()
        let closed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: dataView)
        XCTAssertEqual(XCTWaiter().wait(for: [closed], timeout: 5), .completed, "the data view did not close")
        // dispatchAction: the handle's dataZoom and restore move the window the toolbox moves.
        let hZoom = app.buttons["gal-h-zoom"].firstMatch
        scrollGalleryOnScreen(hZoom, in: app)
        hZoom.tap()
        XCTAssertTrue(waitForLabel(tbZoom, "0-50", timeout: 5), "the handle's dataZoom did not move the window (label: \(tbZoom.label))")
        let hReset = app.buttons["gal-h-reset"].firstMatch
        scrollGalleryOnScreen(hReset, in: app)
        hReset.tap()
        XCTAssertTrue(waitForLabel(tbZoom, "0-100", timeout: 5), "the handle's restore did not reset the window (label: \(tbZoom.label))")
        // The area brush: a lineX drag over the middle bars reports some of them; a tap clears it.
        let areaChart = app.descendants(matching: .any).matching(identifier: "gal-brush").firstMatch
        XCTAssertTrue(areaChart.waitToExist(timeout: 10), "gal-brush missing on the gallery")
        scrollGalleryOnScreen(areaChart, in: app)
        let areaOrigin = areaChart.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0))
        let areaCount = app.staticTexts["gal-brush-count"].firstMatch
        areaOrigin.withOffset(CGVector(dx: areaChart.frame.width * 0.4, dy: areaChart.frame.height * 0.5)).press(forDuration: 0.1, thenDragTo: areaOrigin.withOffset(CGVector(dx: areaChart.frame.width * 0.66, dy: areaChart.frame.height * 0.5)), withVelocity: .slow, thenHoldForDuration: 0.2)
        let areaBrushed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label IN %@", ["1:1", "1:2", "1:3", "1:4", "1:5"]), object: areaCount)
        XCTAssertEqual(XCTWaiter().wait(for: [areaBrushed], timeout: 5), .completed, "the lineX brush did not report a partial selection (label: \(areaCount.label))")
        areaOrigin.withOffset(CGVector(dx: areaChart.frame.width * 0.5, dy: areaChart.frame.height * 0.5)).tap()
        XCTAssertTrue(waitForLabel(areaCount, "1:0", timeout: 5), "a tap did not clear the brush (label: \(areaCount.label))")
        // selectedMode="series": a tap pins the whole series it lands on and still reports the datum under it.
        let seriesChart = app.descendants(matching: .any).matching(identifier: "gal-series-select").firstMatch
        XCTAssertTrue(seriesChart.waitToExist(timeout: 10), "gal-series-select missing on the gallery")
        scrollGalleryOnScreen(seriesChart, in: app)
        let seriesOrigin = seriesChart.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0))
        let seriesDatum = app.staticTexts["gal-series-select-datum"].firstMatch
        seriesOrigin.withOffset(CGVector(dx: seriesChart.frame.width * 0.15, dy: seriesChart.frame.height * 0.82)).tap()
        let seriesPicked = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label != %@", "none"), object: seriesDatum)
        XCTAssertEqual(XCTWaiter().wait(for: [seriesPicked], timeout: 5), .completed, "selectedMode series did not report a datum on tap (label: \(seriesDatum.label))")
        // universalTransition: toggling from 3 to 5 rows morphs instead of crashing, and settles on the new count.
        let growthChart = app.descendants(matching: .any).matching(identifier: "gal-growth").firstMatch
        XCTAssertTrue(growthChart.waitToExist(timeout: 10), "gal-growth missing on the gallery")
        scrollGalleryOnScreen(app.buttons["gal-growth-toggle"].firstMatch, in: app)
        app.buttons["gal-growth-toggle"].firstMatch.tapWhenReady()
        XCTAssertTrue(waitForLabel(app.staticTexts["gal-growth-count"].firstMatch, "5", timeout: 5), "universalTransition row-count toggle did not settle on 5 (label: \(app.staticTexts["gal-growth-count"].firstMatch.label))")
        app.buttons["gal-growth-toggle"].firstMatch.tapWhenReady()
        XCTAssertTrue(waitForLabel(app.staticTexts["gal-growth-count"].firstMatch, "3", timeout: 5), "universalTransition row-count toggle did not settle back on 3 (label: \(app.staticTexts["gal-growth-count"].firstMatch.label))")
        // `@pyreon/flow/webview` on device: the graph + `fit-view` command are pushed
        // INTO the WKWebView, the hosted renderer fits and posts `viewport-change`
        // BACK over the reverse bridge into native Text — page→host proven without
        // asserting inside the WebView. The button pushes a NEW command id, so the
        // count moving 1→2 (not 3) proves the reactive push AND that `initial-fit`
        // ran once only.
        let flowWebView = app.descendants(matching: .any).matching(identifier: "gal-flow-webview").firstMatch
        XCTAssertTrue(flowWebView.waitToExist(timeout: 10), "gal-flow-webview missing on the gallery")
        let flowWebEvent = app.staticTexts["gal-flow-webview-event"].firstMatch
        XCTAssertTrue(waitForLabel(flowWebEvent, "viewport-change", timeout: 20), "the hosted flow's initial fit-view never reached the host (label: \(flowWebEvent.label))")
        let flowWebEvents = app.staticTexts["gal-flow-webview-events"].firstMatch
        // A baseline, not a fixed "1": the WebView is tall enough now that the
        // swipes scrolling the gallery can cross it, and a drag over the hosted
        // flow is a pan that legitimately reports its own viewport-change.
        scrollGalleryOnScreen(app.buttons["gal-flow-webview-fit"].firstMatch, in: app)
        RunLoop.current.run(until: Date().addingTimeInterval(0.5))
        let eventsBeforeFit = Int(flowWebEvents.label) ?? 0
        XCTAssertGreaterThanOrEqual(eventsBeforeFit, 1, "the initial fit-view never reported (label: \(flowWebEvents.label))")
        app.buttons["gal-flow-webview-fit"].firstMatch.tapWhenReady()
        // Exactly ONE more: the new command id runs, and `initial-fit` does not
        // run a second time.
        XCTAssertTrue(waitForLabel(flowWebEvents, String(eventsBeforeFit + 1), timeout: 10), "pushing a second fit-view command did not round-trip exactly once (label: \(flowWebEvents.label), before: \(eventsBeforeFit))")
        // F5: a node tap INSIDE the WebView reaches native `onSelect`. The graph is
        // one symmetric row, so fit-view centres the middle node and a tap at the
        // WebView's centre hits it on every device.
        let flowWebSelected = app.staticTexts["gal-flow-webview-selected"].firstMatch
        XCTAssertEqual(flowWebSelected.label, "none")
        scrollGalleryOnScreen(flowWebView, in: app)
        // An unsized WebView used to collapse to a sliver, leaving the fitted graph
        // no room and the centre tap nowhere to land. It now takes the web
        // `<iframe>`'s 150pt default.
        XCTAssertGreaterThanOrEqual(flowWebView.frame.height, 149, "an unsized FlowWebView must get the iframe's 150pt default height (frame: \(flowWebView.frame))")
        flowWebView.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        XCTAssertTrue(waitForLabel(flowWebSelected, "transform", timeout: 10), "tapping the hosted flow's middle node did not reach onSelect (label: \(flowWebSelected.label), frame: \(flowWebView.frame))")
        // Swapping the graph re-renders IN PLACE: the same tap now lands on the new
        // middle node, so the update reached the page and its handlers.
        scrollGalleryOnScreen(app.buttons["gal-flow-webview-swap"].firstMatch, in: app)
        app.buttons["gal-flow-webview-swap"].firstMatch.tapWhenReady()
        scrollGalleryOnScreen(flowWebView, in: app)
        // The swapped graph crosses the JSON bridge asynchronously and the host
        // reports nothing when it has rendered, so a single tap after a fixed
        // wait can land on the OLD graph and select `transform` again (seen
        // once in CI-like load). Tap until the new node answers, within the
        // same 10s budget: every tap is harmless, and the assertion is still
        // that the swapped graph reached the page and its handlers.
        let swapDeadline = Date().addingTimeInterval(10)
        repeat {
            flowWebView.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
            if waitForLabel(flowWebSelected, "enrich", timeout: 1.5) { break }
        } while Date() < swapDeadline
        XCTAssertEqual(flowWebSelected.label, "enrich", "after swapping the graph the tap did not select the new middle node (label: \(flowWebSelected.label))")
        // A graph the hosted renderer cannot draw (a node with no position) reaches
        // native `onError` through the host-error bridge instead of failing silently.
        let flowWebFailure = app.staticTexts["gal-flow-webview-failure"].firstMatch
        XCTAssertTrue(waitForLabel(flowWebFailure, "error", timeout: 20), "the hosted flow's render failure never reached onError (label: \(flowWebFailure.label))")
        // RELOAD: swapping `html` reloads the hosted page, and the NEW page must
        // receive the graph again and answer over the reverse bridge. Each host
        // reports `<host>:<node count>` as a selection.
        let flowReloadStatus = app.staticTexts["gal-flow-webview-reload-status"].firstMatch
        XCTAssertTrue(waitForLabel(flowReloadStatus, "a:3", timeout: 20), "the first hosted page never reported the pushed graph (label: \(flowReloadStatus.label))")
        let flowReloadSwap = app.buttons["gal-flow-webview-reload-swap"].firstMatch
        scrollGalleryOnScreen(flowReloadSwap, in: app)
        flowReloadSwap.tap()
        XCTAssertTrue(waitForLabel(flowReloadStatus, "b:3", timeout: 20), "the reloaded page never received the graph and answered (label: \(flowReloadStatus.label))")
        // saveAsImage on a family chart: the offscreen PNG reaches onSaveImage.
        let saveChart = app.descendants(matching: .any).matching(identifier: "gal-save").firstMatch
        XCTAssertTrue(saveChart.waitToExist(timeout: 10), "gal-save missing on the gallery")
        scrollGalleryOnScreen(saveChart, in: app)
        app.buttons["pyreon-save-image"].firstMatch.tapWhenReady()
        XCTAssertTrue(waitForLabel(app.staticTexts["gal-saved"].firstMatch, "data:image/png;", timeout: 15), "saveAsImage did not hand onSaveImage a PNG (label: \(app.staticTexts["gal-saved"].firstMatch.label))")
        // gal-back is the LAST element on the gallery; the checks above leave the page
        // scrolled wherever their subject sat, so a bare tap can land off-screen on
        // nothing (intermittent "Did not return to tasks"). Android scrolls to it too.
        let galBack = app.buttons["gal-back"].firstMatch
        scrollGalleryOnScreen(galBack, in: app)
        galBack.tap()
        XCTAssertTrue(tasksPage.waitToExist(timeout: 15), "Did not return to tasks after gallery Back")

        // Phase 5b: the TOOLKIT screen — the one place eleven packages that had
        // only ever been snippet-proven actually run. The web e2e asserts the
        // same values in a browser; this is the native half, and until it
        // existed the screen was COMPILE-proven on device and nothing more.
        //
        // Values, not existence: a permissions container that wrongly denies
        // renders "false", which exists just as happily as "true".
        let toolkitBtn = app.buttons["tasks-toolkit"].firstMatch
        XCTAssertTrue(toolkitBtn.exists, "Toolkit button missing on tasks page")
        toolkitBtn.tap()

        let toolkitPage = app.otherElements["toolkit-page"].firstMatch
        XCTAssertTrue(
            toolkitPage.waitToExist(timeout: 15),
            "Toolkit page did not render"
        )

        // i18n: the TRANSLATED title. A missing catalogue renders the key.
        let toolkitTitle = app.staticTexts["toolkit-title"].firstMatch
        XCTAssertTrue(toolkitTitle.waitToExist(timeout: 10), "Toolkit title missing")
        XCTAssertEqual(toolkitTitle.label, "Toolkit", "i18n lookup did not resolve")

        // url-state: the default reaches the view through the router's query.
        XCTAssertEqual(
            app.staticTexts["toolkit-filter"].firstMatch.label,
            "all",
            "useUrlState default did not reach the view"
        )
        // permissions: seeded with tasks.write, so the check GRANTS.
        XCTAssertEqual(
            app.staticTexts["toolkit-perm"].firstMatch.label,
            "true",
            "PyreonPermissions denied a seeded grant"
        )
        // toast: the overlay shows on a PUSHED screen. `<Toaster />` sits beside
        // the RouterView, i.e. in the NavigationStack's ROOT content; while it
        // lowered to an inline stack, a toast fired from a pushed screen like
        // this one was covered by it and never visible. It now lives in its own
        // pass-through window above the app.
        let toolkitSave = app.buttons["toolkit-save"].firstMatch
        XCTAssertTrue(toolkitSave.waitToExist(timeout: 10), "Toolkit Save button missing")
        toolkitSave.tap()
        let toastCard = app.descendants(matching: .any)["pyreon-toast"].firstMatch
        XCTAssertTrue(
            toastCard.waitToExist(timeout: 3),
            "toast(i18n.t('saved')) fired on a pushed screen but no toast appeared"
        )
        XCTAssertTrue(
            toastCard.label.contains("Saved"),
            "the toast reads '\(toastCard.label)', expected 'Saved'"
        )
        // dismiss: the card's button removes it. The overlay window claims touches
        // only inside a card, so this tap reaching the button also proves the
        // card is hit-testable while the rest of the screen passes through.
        let dismissToast = app.buttons["pyreon-toast-dismiss"].firstMatch
        XCTAssertTrue(dismissToast.waitToExist(timeout: 3), "the toast has no dismiss button")
        dismissToast.tap()
        let gone = NSPredicate(format: "exists == false")
        expectation(for: gone, evaluatedWith: toastCard)
        waitForExpectations(timeout: 3)
        // sync: the CRDT-backed signal was RENDERED but asserted by neither device
        // test until now -- built, shipped, never verified, which is the class
        // this whole arc is about.
        // "0.0", NOT "0" -- and that is a REAL cross-platform divergence this
        // assertion exposed on its first device run, not a formatting nit.
        //
        // The web renders "0": JS has one number type and prints an integral
        // value without a decimal. Both native targets lower a syncedSignal
        // with an integer initial to a DOUBLE -- Kotlin because
        // PyreonScalar.Num carries a Double and has no Int case at all, Swift
        // because the emit follows it (`PyreonSyncedSignal<Double>`) -- so
        // `String(synced())` is "0.0" there. Any app displaying a synced number
        // shows a different string on mobile than on web.
        //
        // Asserted as it actually behaves rather than as it should, so the
        // divergence is RECORDED instead of hidden by having no assertion at
        // all -- which is exactly how it survived until now. Fixing it means
        // giving Kotlin's scalar an Int case, which is a wire-format change and
        // belongs in its own PR.
        XCTAssertEqual(
            app.staticTexts["toolkit-synced"].firstMatch.label,
            "0.0",
            "syncedSignal did not reach the view with its initial value"
        )
        // sync: CONVERGENCE through the map handle. The key is written ONLY on
        // the peer doc, so `has` can be true only if applyOps actually merged
        // the peer's ops into this one. Reading back our own write would pass
        // against a plain Map with no CRDT in it at all.
        XCTAssertEqual(
            app.staticTexts["toolkit-crdt-map"].firstMatch.label,
            "true",
            "CRDT ops did not converge through the map handle on device"
        )
        // table: one row at pageSize 10 is exactly one page.
        XCTAssertEqual(
            app.staticTexts["toolkit-tablepages"].firstMatch.label,
            "1",
            "PyreonTableState page count wrong"
        )
        // rx: [1,2,3,4] -> evens -> doubled, so a length of 2.
        XCTAssertEqual(
            app.staticTexts["toolkit-evens"].firstMatch.label,
            "2",
            "the rx chain did not lower to chained computeds"
        )
        // state-tree: the model's declared default.
        XCTAssertEqual(
            app.staticTexts["toolkit-pagesize"].firstMatch.label,
            "20",
            "state-tree model default did not reach the view"
        )

        // ui-system: styler + elements lower to native view modifiers. The
        // styling itself is not queryable from XCUITest, so assert what IS —
        // that each styled wrapper renders its CHILDREN. A wrapper that lowers
        // to nothing, or to an invented view, fails here. The web e2e asserts
        // the computed CSS, which is the half only a browser can see.
        XCTAssertTrue(
            app.staticTexts["toolkit-card-text"].firstMatch.waitToExist(timeout: 10),
            "styled() wrapper did not render its child"
        )
        XCTAssertTrue(
            app.staticTexts["toolkit-rocket-text"].firstMatch.exists,
            "rocketstyle .theme() wrapper did not render its child"
        )
        XCTAssertTrue(
            app.staticTexts["toolkit-el-a"].firstMatch.exists,
            "Element did not render its first child"
        )
        XCTAssertTrue(
            app.staticTexts["toolkit-el-b"].firstMatch.exists,
            "Element did not render its second child"
        )

        // attrs + coolgrid: both are structural wrappers, so what a device can
        // see is that each renders its leaf. A wrapper that lowers to nothing,
        // or to an invented view, fails here; the web e2e asserts attrs' baked
        // `gap` default, which only a computed style can show.
        XCTAssertTrue(
            app.staticTexts["toolkit-attrs-text"].firstMatch.exists,
            "attrs() wrapper did not render its child"
        )
        XCTAssertTrue(
            app.staticTexts["toolkit-grid-cell"].firstMatch.exists,
            "coolgrid Container > Row > Col did not render its leaf"
        )
        // hotkeys: the counter renders at its initial value. The PRESS is not
        // asserted here — `.keyboardShortcut` needs a hardware keyboard the
        // simulator has no reliable way to drive from XCUITest, so the web e2e
        // owns that half and presses the real combo.
        XCTAssertEqual(
            app.staticTexts["toolkit-hotkey"].firstMatch.label,
            "0",
            "useHotkey's bound counter did not render"
        )

        // validation: the schema-driven form. `isValid` is derived from errors
        // and an untouched field has none, so its initial value proves nothing —
        // submit is what runs the schema.
        let schemaName = app.textFields["toolkit-schema-name"].firstMatch
        XCTAssertTrue(schemaName.exists, "Schema form field missing on toolkit page")
        tapAfterScrolling(schemaName, in: app)
        schemaName.typeWhenFocused("ab", in: app, expecting: "ab")
        dismissKeyboard(app)
        tapAfterScrolling(app.buttons["toolkit-schema-submit"].firstMatch, in: app)
        XCTAssertEqual(
            app.staticTexts["toolkit-schema-valid"].firstMatch.label,
            "false",
            "the zodSchema declaration did not reject a too-short value"
        )

        // WebView bridge — the mechanism charts / code / flow / rich-text ride
        // on, and the one with no device proof at all until now. The hosted
        // page echoes the host-pushed `__pyreonData` back over the reverse
        // channel, so BOTH directions land in a native Text this test can read.
        // That indirection is the point: asserting INSIDE a WKWebView is what
        // XCUITest cannot do reliably.
        let bridge = app.staticTexts["toolkit-bridge"].firstMatch
        XCTAssertTrue(bridge.waitToExist(timeout: 15), "Bridge readout missing")
        // The page loads asynchronously, so poll rather than assert once.
        let echoed = NSPredicate(format: "label == %@", "ping")
        expectation(for: echoed, evaluatedWith: bridge, handler: nil)
        waitForExpectations(timeout: 20) { error in
            XCTAssertNil(
                error,
                "WebView bridge did not round-trip: host data never reached the page, or pyreonPostMessage never reached the host (label was \(bridge.label))"
            )
        }

        // The screen scrolls (see <Scroll> in the shared source), so a control
        // below the fold has to be brought into view before it can be tapped —
        // XCUITest's implicit scroll-to-visible is what failed here when the
        // container did not scroll at all.
        let machineToggleBtn = app.buttons["toolkit-machine-toggle"].firstMatch
        if !machineToggleBtn.isHittable {
            app.swipeUp()
        }

        // machine: the declared initial state, then a transition that must
        // actually MOVE it — the initial value alone would pass against a
        // machine that ignores every event.
        XCTAssertEqual(
            app.staticTexts["toolkit-machine"].firstMatch.label,
            "off",
            "PyreonMachine did not start in its declared initial state"
        )
        let machineToggle = app.buttons["toolkit-machine-toggle"].firstMatch
        XCTAssertTrue(machineToggle.exists, "Machine toggle missing on toolkit page")
        tapAfterScrolling(machineToggle, in: app)
        XCTAssertEqual(
            app.staticTexts["toolkit-machine"].firstMatch.label,
            "on",
            "PyreonMachine did not transition on send()"
        )
        // storage: the default, since nothing has persisted a value yet.
        XCTAssertEqual(
            app.staticTexts["toolkit-storage"].firstMatch.label,
            "light",
            "useStorage default did not reach the view"
        )

        // url-state WRITE: flipping it must move the value, which is the half a
        // default-only assertion cannot see.
        let filterDone = app.buttons["toolkit-filter-done"].firstMatch
        XCTAssertTrue(filterDone.exists, "Filter button missing on toolkit page")
        tapAfterScrolling(filterDone, in: app)
        XCTAssertEqual(
            app.staticTexts["toolkit-filter"].firstMatch.label,
            "done",
            "useUrlState write did not reach the router query"
        )
        // The write is a query-only navigation: it must keep the SCREEN. The
        // stack element used to carry the query, so SwiftUI saw a new
        // destination, rebuilt the page and dropped the machine's state back
        // to "off" (native twin of web #4814).
        XCTAssertEqual(
            app.staticTexts["toolkit-machine"].firstMatch.label,
            "on",
            "useUrlState write rebuilt the screen and dropped its state"
        )

        let toolkitBack = app.buttons["toolkit-back"].firstMatch
        XCTAssertTrue(toolkitBack.exists, "Back button missing on toolkit page")
        tapAfterScrolling(toolkitBack, in: app)
        XCTAssertTrue(
            tasksPage.waitToExist(timeout: 15),
            "Did not return to tasks after toolkit Back"
        )

        // Phase 6: logout — flips the store flag back; lands on /login.
        let logout = app.buttons["tasks-logout"].firstMatch
        XCTAssertTrue(logout.exists, "Logout button missing on tasks page")
        logout.tap()

        let loginAfterLogout = app.otherElements["login-page"].firstMatch
        XCTAssertTrue(
            loginAfterLogout.waitToExist(timeout: 15),
            "Did not return to login page within 5s after Logout — store flag flip + navigate did not commit"
        )
    }

    // MARK: Hosted web flow — browser chrome + fill sizing (#3982, #3956 item 5)

    /// Login -> tasks -> the /webhost screen.
    private func navigateToWebHost(_ app: XCUIApplication) {
        let username = app.textFields["login-username"].firstMatch
        XCTAssertTrue(username.waitToExist(timeout: 30), "Username field missing")
        username.tapAndType("abcde", in: app, expecting: "abcde")
        dismissKeyboard(app)
        app.buttons["login-submit"].firstMatch.tapWhenReady()
        XCTAssertTrue(app.otherElements["tasks-page"].firstMatch.waitToExist(timeout: 20), "Tasks page did not render after login")
        let open = app.buttons["tasks-webhost"].firstMatch
        XCTAssertTrue(open.waitToExist(timeout: 20), "Web host button missing")
        open.tap()
        XCTAssertTrue(app.otherElements["webhost-page"].firstMatch.waitToExist(timeout: 15), "Web host page did not render")
    }

    /// A page hosted in `<WebView grow>` on a REAL simulator:
    ///
    /// - SIZING: the web view takes the screen height its header and footer
    ///   leave — far more than the 150-point unsized default — and the page's
    ///   own viewport (`window.innerHeight`) agrees.
    /// - alert / confirm / prompt: presented as native alerts by the
    ///   WKUIDelegate, with the page receiving each answer (without a delegate
    ///   WebKit drops alert, and confirm/prompt return false/null).
    /// - geolocation: WebKit's per-site prompt appears and the page gets a
    ///   position. The location permission and a fixed location are set up by
    ///   the harness (`simctl privacy grant location` + `simctl location set`).
    /// - file input: tapping it opens the system chooser (built in on iOS).
    /// - target="_blank": hands the URL to Safari instead of doing nothing.
    func test_webHostChromeAndFill() throws {
        let app = XCUIApplication()
        app.launchFresh()
        navigateToWebHost(app)

        let result = app.staticTexts["webhost-result"].firstMatch
        let web = app.webViews.firstMatch
        XCTAssertTrue(web.waitToExist(timeout: 20), "hosted WKWebView missing")

        // ── SIZING ─────────────────────────────────────────────────────────
        // The page posts its viewport height on load.
        XCTAssertTrue(waitForLabelContaining(result, "size:", timeout: 20), "page never reported its size (label: \(result.label))")
        let viewport = Int(result.label.replacingOccurrences(of: "size:", with: "")) ?? 0
        let frame = web.frame
        let screen = app.windows.firstMatch.frame
        XCTAssertGreaterThan(frame.height, 300, "grow did not fill: web view is \(frame.height)pt high (unsized default is 150)")
        XCTAssertGreaterThan(frame.height, screen.height * 0.5, "grow left most of the screen unused (\(frame.height) of \(screen.height))")
        XCTAssertGreaterThan(viewport, 300, "the page's own viewport is \(viewport) — the frame grew but the page did not")

        // ── alert ──────────────────────────────────────────────────────────
        web.buttons["Alert"].firstMatch.tap()
        let alert = app.alerts.firstMatch
        XCTAssertTrue(alert.waitToExist(timeout: 10), "alert() presented nothing")
        XCTAssertTrue(alert.staticTexts["hello from the page"].exists, "alert shows the page's message")
        alert.buttons["OK"].tap()
        XCTAssertTrue(waitForLabel(result, "alert:done", timeout: 10), "alert() never returned (label: \(result.label))")

        // ── confirm: Cancel, then OK ───────────────────────────────────────
        web.buttons["Confirm"].firstMatch.tap()
        XCTAssertTrue(alert.waitToExist(timeout: 10), "confirm() presented nothing")
        XCTAssertTrue(alert.staticTexts["Proceed?"].exists, "confirm shows the page's question")
        alert.buttons["Cancel"].tap()
        XCTAssertTrue(waitForLabel(result, "confirm:false", timeout: 10), "confirm() Cancel (label: \(result.label))")
        web.buttons["Confirm"].firstMatch.tap()
        XCTAssertTrue(alert.waitToExist(timeout: 10), "second confirm() presented nothing")
        alert.buttons["OK"].tap()
        XCTAssertTrue(waitForLabel(result, "confirm:true", timeout: 10), "confirm() OK (label: \(result.label))")

        // ── prompt: replace the default text ───────────────────────────────
        web.buttons["Prompt"].firstMatch.tap()
        XCTAssertTrue(alert.waitToExist(timeout: 10), "prompt() presented nothing")
        let field = alert.textFields.firstMatch
        XCTAssertTrue(field.exists, "prompt has a text field")
        XCTAssertEqual(field.value as? String, "guest", "prompt carries the page's default text")
        field.tapAndType(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 8) + "pyreon", in: app, expecting: "pyreon")
        alert.buttons["OK"].tap()
        XCTAssertTrue(waitForLabel(result, "prompt:pyreon", timeout: 10), "prompt() OK (label: \(result.label))")

        // ── geolocation ────────────────────────────────────────────────────
        web.buttons["Locate"].firstMatch.tap()
        // WebKit asks per site. The app-level permission is pre-granted by the
        // harness; if it was not, SpringBoard's prompt appears too.
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let deadline = Date().addingTimeInterval(20)
        while Date() < deadline && !result.label.hasPrefix("geo:ok") && !result.label.hasPrefix("geo:err") {
            for button in ["Allow", "Allow While Using App", "Allow Once"] {
                let site = app.alerts.buttons[button].firstMatch
                if site.exists { site.tap() }
                let system = springboard.alerts.buttons[button].firstMatch
                if system.exists { system.tap() }
            }
            RunLoop.current.run(until: Date().addingTimeInterval(0.5))
        }
        XCTAssertEqual(result.label, "geo:ok", "the page did not get a position")

        // ── target="_blank" ────────────────────────────────────────────────
        let link = web.links["External link"].firstMatch
        XCTAssertTrue(link.waitToExist(timeout: 10), "external link missing: \(app.debugDescription.prefix(2000))")
        link.tap()
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        XCTAssertTrue(
            safari.wait(for: .runningForeground, timeout: 20),
            "target=_blank did not hand the URL to Safari (page said \(result.label), app state \(app.state.rawValue))"
        )
        app.activate()
        XCTAssertTrue(app.otherElements["webhost-page"].firstMatch.waitToExist(timeout: 15), "the hosted page was replaced instead of kept")

        // ── file input ─────────────────────────────────────────────────────
        // WKWebView presents its own chooser on iOS (no delegate needed). Its
        // options are a menu, not an alert; finding any of them proves the
        // input is live. Choosing a file needs a photo library / Files content
        // the simulator does not reliably have, so it is dismissed instead.
        let fileControl = web.buttons["Pick a file"].firstMatch.exists ? web.buttons["Pick a file"].firstMatch : web.staticTexts["Pick a file"].firstMatch
        let choices = ["Photo Library", "Choose File", "Take Photo", "Take Photo or Video", "Choose Files"]
        let chooserDeadline = Date().addingTimeInterval(10)
        var shown: String?
        // The app has only just come back from Safari, and a tap that lands while
        // it is still returning to the foreground is dropped: no chooser, and the
        // page is unchanged. So the tap is repeated, every 3 s inside the same
        // 10 s budget, until a chooser answers. (The old `waitForExistence` above
        // hid this behind its one-second first poll.)
        while Date() < chooserDeadline && shown == nil {
            fileControl.tap()
            let tapDeadline = min(chooserDeadline, Date().addingTimeInterval(3))
            while Date() < tapDeadline && shown == nil {
                shown = choices.first { app.buttons[$0].exists || app.otherElements[$0].exists || app.staticTexts[$0].exists }
                if shown == nil { RunLoop.current.run(until: Date().addingTimeInterval(0.3)) }
            }
        }
        XCTAssertNotNil(shown, "tapping the file input presented no chooser: \(app.debugDescription.prefix(1500))")
        // Dismiss: tap outside the menu.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.05)).tap()
    }

    /// A download the hosted page starts (#4828): before, WKWebView had no
    /// download handling and the page's "export" did nothing at all. The page
    /// builds a CSV in a `blob:` URL behind `<a download="pyreon-tasks.csv">`;
    /// the host must report it to `onDownload` (read in a NATIVE Text) and then
    /// offer the finished file through the share sheet.
    func test_webHostDownloadReachesOnDownloadAndTheShareSheet() throws {
        let app = XCUIApplication()
        app.launchFresh()
        navigateToWebHost(app)

        let web = app.webViews.firstMatch
        XCTAssertTrue(web.waitToExist(timeout: 20), "hosted WKWebView missing")
        let button = web.buttons["Download CSV"].firstMatch
        XCTAssertTrue(button.waitToExist(timeout: 15), "the page's download button is missing")
        button.tap()

        let readout = app.staticTexts["webhost-download"].firstMatch
        XCTAssertTrue(
            waitForLabelContaining(readout, "pyreon-tasks.csv|", timeout: 20),
            "onDownload never reported the page's download (label: \(readout.label))"
        )
        print("[PyreonTasksUITests] onDownload reported: \(readout.label)")

        // The share sheet: its activity list (the identifier and the Close
        // button have been stable since iOS 13), or its "Save to Files" entry.
        let deadline = Date().addingTimeInterval(20)
        var sheet = false
        while Date() < deadline && !sheet {
            sheet = app.otherElements["ActivityListView"].exists
                || app.navigationBars["UIActivityContentView"].exists
                || app.buttons["Save to Files"].exists
                || app.cells["Save to Files"].exists
            if !sheet { RunLoop.current.run(until: Date().addingTimeInterval(0.3)) }
        }
        XCTAssertTrue(sheet, "the finished download presented no share sheet: \(app.debugDescription.prefix(2000))")
        let close = app.buttons["Close"].firstMatch
        if close.exists { close.tap() } else { app.swipeDown() }
        XCTAssertTrue(app.otherElements["webhost-page"].firstMatch.waitToExist(timeout: 15), "the hosted page did not survive the share sheet")
        // Closing the sheet is the user's choice, not a failed download (#4957).
        let downloadError = app.staticTexts["webhost-download-error"].firstMatch
        XCTAssertTrue(downloadError.waitToExist(timeout: 5), "the onDownloadError readout is missing")
        XCTAssertEqual(downloadError.label, "none", "no download error may be reported")
    }
}
