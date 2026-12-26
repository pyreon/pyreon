// PyreonRouterDemoUITests — launch + multi-route navigation smoke
// for the iOS router demo.
//
// Closes Gap 7 part (a) from the 2026-06-05 native-readiness audit:
// adds XCUITest coverage to native-router-demo/ios (was absent — only
// TodoMVC had iOS UI tests before this).
//
// Beyond `xcodebuild build` (proves PMTC emit + the @pyreon/native-
// router-swift SPM dep link), this asserts the navigation contract:
//   - The app launches on a real iOS Simulator
//   - The home page renders (`accessibilityIdentifier=home-page`
//     emitted from `<Stack data-testid="home-page">` in RouterApp.tsx)
//   - Tapping "Go to About" navigates to the about page
//     (`accessibilityIdentifier=about-page`)
//   - Tapping "Back to Home" navigates back to home
//
// The chain proves R1.3's "3 routes + Link navigation + native router
// state" claim at real-simulator scope. R1.1 (home renders at launch)
// + the navigation transitions are both asserted by this single test.
//
// 30s waits — same rationale as native-counter/ios UI tests (first
// launch + scene hand-off on freshly booted Simulator can take a few
// seconds; 30s ceiling for CI noise). Post-launch transitions get a
// shorter 5s ceiling because they're synchronous within an already-
// running app.
//
// Status: advisory CI gate. Runs on the `native-device`-labelled PR
// path + nightly schedule, NOT on every PR. Promote to required once
// green across multiple consecutive nightly runs.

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

final class PyreonRouterDemoUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    func test_appLaunchesOnHomeRoute() throws {
        let app = XCUIApplication()
        app.launchFresh()

        // PMTC emits `<Stack data-testid="home-page">` →
        // `.accessibilityIdentifier("home-page")` via the canonical
        // data-testid transform. `otherElements` queries non-control
        // views; `.firstMatch` avoids ambiguity if the identifier
        // somehow appears more than once in the tree.
        let homePage = app.otherElements["home-page"].firstMatch
        XCTAssertTrue(
            homePage.waitToExist(timeout: 30),
            "Home page (accessibilityIdentifier=\"home-page\") did not appear within 30s — R1.1 (home renders at launch) regressed"
        )
    }

    func test_navigatesHomeToAbout() throws {
        let app = XCUIApplication()
        app.launchFresh()

        // Wait for home, then tap the "Go to About" button.
        let homePage = app.otherElements["home-page"].firstMatch
        XCTAssertTrue(
            homePage.waitToExist(timeout: 30),
            "Home page did not render within 30s"
        )

        // The button text is the literal label from RouterApp.tsx —
        // `<Button onPress={() => navigate('/about')}>Go to About</Button>`.
        // SwiftUI Button labels appear as accessibility labels on the
        // button element.
        let goToAbout = app.buttons["Go to About"]
        XCTAssertTrue(
            goToAbout.exists,
            "\"Go to About\" button missing on home page"
        )
        goToAbout.tap()

        // Assert the about-page identifier appears post-navigation.
        let aboutPage = app.otherElements["about-page"].firstMatch
        XCTAssertTrue(
            aboutPage.waitToExist(timeout: 15),
            "About page did not render within 5s after tapping \"Go to About\" — router push did not commit"
        )

        // Round-trip back to home to assert reverse navigation.
        let backToHome = app.buttons["Back to Home"]
        XCTAssertTrue(
            backToHome.exists,
            "\"Back to Home\" button missing on about page"
        )
        backToHome.tap()

        XCTAssertTrue(
            homePage.waitToExist(timeout: 15),
            "Did not return to home page within 5s after tapping \"Back to Home\""
        )
    }

    func test_navigatesToUserDetailWithParam() throws {
        // Tap "View user 42" → assert user-page renders. This
        // exercises the `:id` dynamic route segment + useParams()
        // emit path.
        let app = XCUIApplication()
        app.launchFresh()

        let homePage = app.otherElements["home-page"].firstMatch
        XCTAssertTrue(
            homePage.waitToExist(timeout: 30),
            "Home page did not render within 30s"
        )

        let viewUser = app.buttons["View user 42"]
        XCTAssertTrue(
            viewUser.exists,
            "\"View user 42\" button missing on home page"
        )
        viewUser.tap()

        let userPage = app.otherElements["user-page"].firstMatch
        XCTAssertTrue(
            userPage.waitToExist(timeout: 15),
            "User page did not render within 5s after tapping \"View user 42\""
        )

        // Assert the parameter rendered. RouterApp.tsx emits
        // `<Text>Profile for user {props.params.id}</Text>` — the
        // string-interpolated `Profile for user 42` appears as a
        // single accessibility text node when params.id resolves to
        // "42" from the route segment.
        let profileText = app.staticTexts["Profile for user 42"]
        XCTAssertTrue(
            profileText.waitToExist(timeout: 2),
            "Expected \"Profile for user 42\" text not found — useParams() did not populate id=\"42\" from the route segment"
        )
    }

    // MARK: - Core-UI row closure: Link
    //
    // `Link` was the last of the four canonical primitives the capability
    // matrix listed as "not individually asserted" — and it had no usage in ANY
    // gated app, so there was nothing to assert against.
    //
    // It was also structurally unassertable until now: `<Link>` is a
    // SPECIAL-CASE emitter that returned before the generic modifier tail, so
    // `data-testid` never became `.accessibilityIdentifier` and the element
    // could not be selected by XCUITest at all. This test therefore covers both
    // the identifier reaching the emit AND the navigation behaving.
    func test_linkNavigatesToAbout() throws {
        let app = XCUIApplication()
        app.launchFresh()

        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )

        // Selecting BY IDENTIFIER is the load-bearing half: before the emit fix
        // this query timed out against a link that rendered perfectly.
        // PyreonLink wraps its label in a Button, so it surfaces as a button.
        // The identifier lands on the CONTAINER, not the Button: the emit adds
        // `.accessibilityElement(children: .contain)` so PyreonLink's wrapper is
        // not flattened out of the a11y tree. Device-read shape:
        //   Other  identifier: 'home-link-about'
        //     Button  label: 'About via Link'
        let link = app.otherElements["home-link-about"]
        XCTAssertTrue(
            link.waitToExist(timeout: 10),
            "home-link-about not queryable — data-testid did not reach "
                + "accessibilityIdentifier on the emitted PyreonLink"
        )
        link.tap()

        XCTAssertTrue(
            app.otherElements["about-page"].firstMatch.waitToExist(timeout: 15),
            "About page did not render after tapping the Link — PyreonLink "
                + "resolved no router from the environment, so router?.push "
                + "silently no-oped"
        )
        // The push transition can still show Home when About appears: wait for it to leave.
        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitForNonExistence(timeout: 10),
            "Home page still present after Link navigation — the route did not "
                + "actually swap"
        )
    }

    // Core-UI residual closure — Layer / Spacer / Heading, the last three
    // canonical primitives without a dedicated behavioural assertion. Each is
    // asserted by GEOMETRY read off the live accessibility tree (frames), not
    // by mere existence, so a mis-emit is visible. They live in THIS app
    // because the router home screen holds everything in the first screenful;
    // the counter's overflowing column makes tail geometry unmeasurable.
    // The #2593 lesson — an element's a11y frame HUGS its content — is
    // exactly what makes the Heading height and the Spacer gap measurable.

    // <Heading level={2}> lowers to `.font(.title).bold()`. A semantic font
    // role is not directly readable via XCUITest — but the glyph-box HEIGHT
    // is: a .title heading is measurably taller than a body-size Text. A
    // Heading that mis-emitted as plain body text collapses the difference.
    func test_headingRendersLargerThanBodyText() throws {
        let app = XCUIApplication()
        app.launchFresh()

        let heading = app.staticTexts["core-heading"]
        XCTAssertTrue(
            heading.waitToExist(timeout: 30),
            "core-heading missing — <Heading> did not render or its "
                + "data-testid did not reach accessibilityIdentifier"
        )
        XCTAssertEqual(heading.label, "Core heading")
        let body = app.staticTexts["spacer-left"]
        XCTAssertTrue(body.exists, "body-size reference Text missing")
        XCTAssertGreaterThan(
            heading.frame.height,
            body.frame.height + 2,
            "Heading glyph box is not taller than body text — the level→font "
                + "lowering (.title) did not apply"
        )
    }

    // <Spacer /> inside an <Inline> (HStack) is the flexible gap: it PUSHES
    // the siblings to the row's edges. If the Spacer were dropped the two
    // texts would sit adjacent (single-digit-pt gap), so the measured
    // left-to-right gap IS the assertion.
    func test_spacerPushesInlineSiblingsApart() throws {
        let app = XCUIApplication()
        app.launchFresh()

        let left = app.staticTexts["spacer-left"]
        let right = app.staticTexts["spacer-right"]
        XCTAssertTrue(
            left.waitToExist(timeout: 30),
            "spacer-left missing — the <Inline> row did not render"
        )
        XCTAssertTrue(right.exists, "spacer-right missing")
        let gap = right.frame.minX - left.frame.maxX
        XCTAssertGreaterThan(
            gap,
            100,
            "Spacer did not push the Inline siblings apart (gap \(gap)pt) — "
                + "adjacent texts mean the Spacer was dropped from the emit"
        )
    }

    // <Layer> lowers to ZStack: children stack on the Z axis, so their
    // frames INTERSECT. A mis-emit to a linear container (VStack) lays them
    // out disjoint — frame intersection is the discriminator.
    func test_layerChildrenOverlapOnZAxis() throws {
        let app = XCUIApplication()
        app.launchFresh()

        let under = app.staticTexts["layer-under"]
        let over = app.staticTexts["layer-over"]
        XCTAssertTrue(
            under.waitToExist(timeout: 30),
            "layer-under missing — the <Layer> subtree did not render"
        )
        XCTAssertTrue(over.exists, "layer-over missing")
        XCTAssertTrue(
            under.frame.intersects(over.frame),
            "Layer children do not overlap (under \(under.frame), over "
                + "\(over.frame)) — ZStack lowering did not apply"
        )
    }

    // Forms row — useFieldArray device-proven on iOS: add + REMOVE-FIRST
    // drive re-rendering of the emitted `ForEach(tags.items, id: \.key)` —
    // append renders the new row, remove-first drops exactly row 0 with the
    // SURVIVOR still rendered, and the count text pins length reactivity
    // (`tags.length` over the @Observable items array). HONEST SCOPE:
    // text-level assertions prove the mutation→re-render chain, not key
    // IDENTITY (a positional list renders the same texts) — key STABILITY
    // across removals is pinned by the runtime contract suites on both
    // platforms (survivor keys asserted directly).
    func test_fieldArrayAddAndRemoveFirstKeepSurvivorRow() throws {
        let app = XCUIApplication()
        app.launchFresh()

        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )
        app.buttons["Go to About"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["about-page"].firstMatch.waitToExist(timeout: 15),
            "About page did not render"
        )

        let count = app.staticTexts["tag-count"]
        XCTAssertTrue(count.waitToExist(timeout: 10), "tag-count missing")
        XCTAssertEqual(count.label, "Tags: 1")
        XCTAssertTrue(app.staticTexts["tag: alpha"].exists, "initial row missing")

        app.buttons["tag-add"].tapWhenReady()
        XCTAssertTrue(
            app.staticTexts["tag: beta"].waitToExist(timeout: 10),
            "appended row did not render"
        )
        XCTAssertEqual(count.label, "Tags: 2")

        app.buttons["tag-remove"].tapWhenReady()
        XCTAssertTrue(
            app.staticTexts["Tags: 1"].waitToExist(timeout: 10),
            "count did not drop after remove-first"
        )
        XCTAssertTrue(app.staticTexts["tag: alpha"].waitForNonExistence(timeout: 10), "removed row still rendered")
        XCTAssertTrue(
            app.staticTexts["tag: beta"].exists,
            "SURVIVOR row vanished — stable keys did not hold across remove-first"
        )
    }

    // Animations row — the CONFIGURED animation path runs on-device
    // (show → hide → show through the emitted
    // `.animation(.linear(duration: 2.5), value:)`), with the honest
    // MEASUREMENT LIMIT named: SwiftUI removes the view from the
    // ACCESSIBILITY tree the moment the `if` gate flips — the 2500ms fade
    // is visual-only, so exit TIMING is not observable through XCUITest
    // existence (measured: the box reads gone 0.8s into a 2.5s exit). The
    // same instrument class as rendered colours; screenshot-diff is the
    // tracked follow-up. The DEVICE-LEVEL timing proof for duration config
    // lives in the Android half (virtual-clock, deterministic); the iOS
    // config emit is locked by emit specs + the real-SDK typecheck gate.
    func test_transitionConfigAnimatesShowHide() throws {
        let app = XCUIApplication()
        app.launchFresh()

        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )
        app.buttons["View motion"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["motion-page"].firstMatch.waitToExist(timeout: 15),
            "Motion page did not render"
        )
        let box = app.staticTexts["slow-box"]
        XCTAssertTrue(box.waitToExist(timeout: 10), "slow box missing pre-toggle")

        app.buttons["motion-toggle"].tapWhenReady()
        XCTAssertTrue(
            box.waitForNonExistence(timeout: 6),
            "slow box never left after hide — the configured animation gate did not flip"
        )
        app.buttons["motion-toggle"].tapWhenReady()
        XCTAssertTrue(
            box.waitToExist(timeout: 6),
            "slow box did not return after show — the configured animation gate is stuck"
        )
    }

    // Animations row (ANI-1) — the slide and scale presets run their show →
    // hide → show cycle on iOS, and useReducedMotion reports the Simulator's
    // setting (Reduce Motion is off on a fresh Simulator). As the test above
    // explains, XCUITest cannot read a SwiftUI transition mid-flight, so the
    // GEOMETRY of the presets is the Android half's assertion; this proves the
    // emitted `.transition(.move(edge: .trailing))` and `.transition(.scale)`
    // build and gate the views on a device.
    func test_slideAndScalePresetsShowAndHideAndReducedMotionReads() throws {
        let app = XCUIApplication()
        app.launchFresh()
        XCTAssertTrue(app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30), "Home page did not render")
        app.buttons["View presets"].tapWhenReady()
        XCTAssertTrue(app.otherElements["presets-page"].firstMatch.waitToExist(timeout: 15), "Presets page did not render")
        XCTAssertEqual(app.staticTexts["reduced-motion"].label, "Reduced motion: false")

        for (box, toggle) in [("slide-box", "slide-toggle"), ("scale-box", "scale-toggle")] {
            let el = app.staticTexts[box]
            XCTAssertTrue(el.waitToExist(timeout: 10), "\(box) missing before the toggle")
            app.buttons[toggle].tap()
            XCTAssertTrue(el.waitForNonExistence(timeout: 6), "\(box) did not leave after hide")
            app.buttons[toggle].tap()
            XCTAssertTrue(el.waitToExist(timeout: 6), "\(box) did not return after show")
        }
    }

    // Adaptive row — the COMPACT half of the responsive-prop proof on the
    // iPhone simulator: the A→B vertical gap carries the compact token
    // (2 → 8pt; a regular resolution would read 24pt, a dropped adaptive
    // prop the Stack default 12pt — all three separable). The REGULAR half
    // is Android's live wm-resize flip (deterministic on one device); the
    // size-class READ on iPad is already device-proven (M2.2).
    func test_adaptivePropsResolveCompactOnPhone() throws {
        let app = XCUIApplication()
        app.launchFresh()

        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )
        let a = app.staticTexts["adaptive-a"]
        let b = app.staticTexts["adaptive-b"]
        XCTAssertTrue(a.waitToExist(timeout: 10), "adaptive-a missing")
        XCTAssertTrue(b.exists, "adaptive-b missing")
        let gap = b.frame.minY - a.frame.maxY
        XCTAssertEqual(
            gap, 8, accuracy: 3,
            "compact gap is \(gap)pt, expected the compact token (2 → 8pt); "
                + "24 would mean regular resolved on an iPhone, ~12 the "
                + "adaptive prop was dropped for the Stack default"
        )
    }

    // Styling row — defineTheme tokens + styled(Prim) device-proven by
    // GEOMETRY. iOS measurement reality (read off a live frame dump, per
    // the #2593 discipline): a11y frames HUG the glyphs — a container's
    // frame equals its child's, so padding is HORIZONTALLY invisible to
    // XCUITest. But padded boxes consume VERTICAL space exactly, so the
    // token values are pinned through the stack's y-gaps:
    //   title → sm-child gap = stack spacing (12) + sm top pad (8)  = 20
    //   sm-child → xl-child gap = sm bottom (8) + 12 + xl top (40)  = 60
    // The FIRST gap pins spacing.sm individually, so the pair is not
    // swap-symmetric; the second pins the sum. Wrong, defaulted, or
    // dropped tokens shift both. (The Android half asserts the horizontal
    // start-aligned offsets — Compose Columns start-align where SwiftUI
    // VStacks center, which is why the iOS shape is vertical.)
    func test_themeTokenPaddingDrivesLayout() throws {
        let app = XCUIApplication()
        app.launchFresh()

        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )
        app.buttons["View styles"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["styles-page"].firstMatch.waitToExist(timeout: 15),
            "Styles page did not render"
        )

        let title = app.staticTexts["Styles"]
        let sm = app.staticTexts["card-sm-child"]
        let xl = app.staticTexts["card-xl-child"]
        XCTAssertTrue(sm.waitToExist(timeout: 10), "card-sm-child missing")
        XCTAssertTrue(xl.exists, "card-xl-child missing")

        let titleToSm = sm.frame.minY - title.frame.maxY
        XCTAssertEqual(
            titleToSm, 20, accuracy: 4,
            "title→sm gap is \(titleToSm)pt, expected spacing(12) + sm pad(8) "
                + "= 20 — spacing.sm did not drive the styled() layout"
        )
        let smToXl = xl.frame.minY - sm.frame.maxY
        XCTAssertEqual(
            smToXl, 60, accuracy: 4,
            "sm→xl gap is \(smToXl)pt, expected sm(8) + spacing(12) + xl(40) "
                + "= 60 — the defineTheme literals did not drive the layout"
        )
    }

    // Networking row — useWebSocket device-proven: a full frame ROUND TRIP
    // through the REAL network stack against the loopback echo server
    // (scripts/ws-echo-server.ts; the iOS Simulator shares the host
    // loopback). The LOAD-BEARING assertion is the echo: send "ping-42" →
    // server replies "echo:ping-42" → received() re-renders the text. The
    // ws-status gate is deliberately NOT the proof — the Swift runtime
    // marks isConnected optimistically on task.resume(), before any
    // handshake completes, so "WS: open" alone would pass against a dead
    // server; only the echo proves a live socket.
    //
    // Requires the echo server: `bun examples/native-router-demo/scripts/ws-echo-server.ts`
    // (CI starts it in the workflow step; locally the device-test recipe does).
    func test_webSocketEchoRoundTripsOnDevice() throws {
        let app = XCUIApplication()
        app.launchFresh()

        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )
        app.buttons["View user 42"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["user-page"].firstMatch.waitToExist(timeout: 15),
            "User page did not render"
        )
        XCTAssertTrue(
            app.staticTexts["ws-status"].waitToExist(timeout: 10),
            "ws-status missing — the WebSocket section did not render"
        )

        app.buttons["ws-send"].tapWhenReady()
        if !app.staticTexts["Echo: echo:ping-42"].waitToExist(timeout: 10) {
            XCTFail(
                "echo never rendered — live state: "
                    + "\"\(app.staticTexts["ws-status"].label) / "
                    + "\(app.staticTexts["ws-last"].label)\" (is the echo "
                    + "server running? bun scripts/ws-echo-server.ts)"
            )
        }
    }

    // Networking row — HTTP VERBS device-proven. The assertion is on what the
    // SERVER SAW: `/echo` reflects the request back, so a POST that silently
    // degraded to a GET — exactly what every version before this arc emitted,
    // because the parser never read `useFetch`'s second argument — renders
    // "Method: GET" and fails here rather than passing quietly.
    //
    // Three things are proven together: the verb reached the wire, the BODY
    // reached it too (a header-only fix would still drop the payload), and a
    // non-2xx REJECTS instead of being handed to the decoder (the /boom PUT).
    // The decode itself is implied by any of the three rendering at all — the
    // reply is only readable as EchoReply if PyreonHttp -> JSONDecoder ran.
    //
    // Requires the fixture: `bun examples/native-router-demo/scripts/ws-echo-server.ts`
    func test_httpVerbAndBodyReachTheWire() throws {
        let app = XCUIApplication()
        app.launchFresh()

        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )
        app.buttons["View http"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["http-page"].firstMatch.waitToExist(timeout: 15),
            "http page did not render"
        )

        // The server echoes the METHOD it received.
        if !app.staticTexts["Method: POST"].waitToExist(timeout: 15) {
            XCTFail(
                "the server did not see a POST — live state: "
                    + "\"\(app.staticTexts["http-method"].label) / "
                    + "\(app.staticTexts["http-body"].label) / "
                    + "\(app.staticTexts["http-id"].label)\" (is the fixture "
                    + "server running? bun scripts/ws-echo-server.ts)"
            )
        }

        // ...and the BODY. Asserted separately because a fix that carried the
        // verb but dropped the payload would pass the check above.
        XCTAssertTrue(
            app.staticTexts["Body: {\"name\":\"pyreon\"}"].waitToExist(timeout: 10),
            "the request body never reached the server — got "
                + "\"\(app.staticTexts["http-body"].label)\""
        )

        // ...and a header whose VALUE is built at runtime (a signal-backed Bearer token). A literal-only lowering would
        // drop it and the server would echo an empty authorization.
        XCTAssertTrue(
            app.staticTexts["Auth: Bearer tok-42"].waitToExist(timeout: 10),
            "the runtime Authorization header never reached the server — got "
                + "\"\(app.staticTexts["http-auth"].label)\""
        )

        // A non-2xx must surface as an ERROR, not as a decode failure.
        XCTAssertTrue(
            app.staticTexts["Bad: rejected"].waitToExist(timeout: 10),
            "the 500 from /boom did not reject — got "
                + "\"\(app.staticTexts["http-bad"].label)\""
        )
    }

    // Storage row — useSecureStorage device-proven: the secret SURVIVES a
    // genuine terminate + relaunch, which only the Keychain can explain.
    //
    // The home page's `onMount` seeds the rendered value from
    // `secrets.read("demo-secret")` — on the relaunched process that read is
    // the ONLY source of "s3cret" (the signal's initial is "none"), so the
    // post-relaunch assertion proves the write landed in the real Keychain
    // (`KeychainSecureBackend`, SecItemAdd/SecItemCopyMatching), not an
    // in-memory map. Bisect: swapping the emitted default for
    // `InMemorySecureBackend` makes exactly the post-relaunch half fail
    // ("Secret: none") while the same-process round trip still passes —
    // the discriminator between "works" and "persists".
    //
    // First-run tolerant BY CONSTRUCTION: the Keychain outlives even app
    // reinstalls, so the pre-tap value may be "none" (fresh Simulator) or
    // "s3cret" (any prior run) — the test never asserts the initial state,
    // only post-tap and post-relaunch.
    func test_secureStorageWriteSurvivesRelaunch() throws {
        let app = XCUIApplication()
        app.launchFresh()

        XCTAssertTrue(
            app.staticTexts["secure-value"].waitToExist(timeout: 30),
            "secure-value missing — the secure-storage section did not render"
        )
        app.buttons["secure-save"].tapWhenReady()
        // The save handler reads BACK through the store, so this label proves
        // the same-process write→read round trip.
        if !app.staticTexts["Secret: s3cret"].waitToExist(timeout: 10) {
            // Name the failing HALF in the message: the app renders
            // "Secret: write-failed" / "Secret: read-failed" / the value.
            XCTFail(
                "post-save read-back did not render s3cret — live state: "
                    + "\"\(app.staticTexts["secure-value"].label)\""
            )
        }

        app.relaunchKeepingState()

        XCTAssertTrue(
            app.staticTexts["secure-value"].waitToExist(timeout: 30),
            "secure-value missing after relaunch"
        )
        if !app.staticTexts["Secret: s3cret"].waitToExist(timeout: 10) {
            XCTFail(
                "secret did not survive terminate+relaunch — live state: "
                    + "\"\(app.staticTexts["secure-value"].label)\""
            )
        }
    }

    // Gestures row — the swipe vocabulary, injected as REAL XCUITest
    // swipes (coordinate drags through the compositor, not synthetic
    // events). The status text is three-way separable: 'left'/'right'
    // proves the simultaneous DragGesture fired with the right threshold
    // SIGN; 'tap' after a swipe would mean the drag degraded to the
    // Button's press (the coexistence failure mode); a final REAL tap
    // must still read 'tap' — the drag recognizer must not swallow taps.
    func test_swipeGesturesFireDirectionalHandlers() throws {
        let app = XCUIApplication()
        app.launchFresh()

        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )
        app.buttons["View motion"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["motion-page"].firstMatch.waitToExist(timeout: 15),
            "Motion page did not render"
        )
        let zone = app.buttons["swipe-zone"].firstMatch
        XCTAssertTrue(zone.waitToExist(timeout: 10), "swipe zone missing")
        XCTAssertTrue(
            app.staticTexts["Swiped: none"].firstMatch.exists,
            "status should start at none"
        )

        zone.swipeLeft()
        XCTAssertTrue(
            app.staticTexts["Swiped: left"].firstMatch.waitToExist(timeout: 5),
            "left swipe did not fire onSwipeLeft (status: \(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Swiped:'")).firstMatch.label))"
        )

        zone.swipeRight()
        XCTAssertTrue(
            app.staticTexts["Swiped: right"].firstMatch.waitToExist(timeout: 5),
            "right swipe did not fire onSwipeRight"
        )

        zone.tap()
        XCTAssertTrue(
            app.staticTexts["Swiped: tap"].firstMatch.waitToExist(timeout: 5),
            "tap no longer fires onPress — the drag gesture swallowed it"
        )
    }

    // Continuous gestures — <Gesture onPan onPinch>, injected as REAL
    // XCUITest gestures (a coordinate press-and-drag through the compositor,
    // and a two-finger pinch). The handlers record a discrete verdict only on
    // the 'end' phase, so each assertion proves the whole start/change/end
    // sequence reached the shared source with the right SIGN: 'right' needs a
    // positive cumulative dx past 40pt, 'in' a cumulative scale above 1.2.
    func test_continuousGesturesReportPanAndPinch() throws {
        let app = XCUIApplication()
        app.launchFresh()

        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )
        app.buttons["View motion"].tapWhenReady()
        let zone = app.otherElements["gesture-zone"].firstMatch
        XCTAssertTrue(zone.waitToExist(timeout: 15), "gesture zone missing")
        XCTAssertTrue(app.staticTexts["Pan: none"].firstMatch.exists, "pan should start at none")
        // The vector <Canvas> inside the region renders (its <CanvasText> label
        // is a real Text in the accessibility tree).
        XCTAssertTrue(
            app.staticTexts["Drag or pinch here"].firstMatch.waitToExist(timeout: 5),
            "the <Canvas> inside the gesture zone did not render its CanvasText"
        )

        let from = zone.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.5))
        let to = zone.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.5))
        from.press(forDuration: 0.1, thenDragTo: to)
        XCTAssertTrue(
            app.staticTexts["Pan: right"].firstMatch.waitToExist(timeout: 5),
            "a rightward drag did not end as 'right' (status: \(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Pan:'")).firstMatch.label))"
        )

        zone.pinch(withScale: 2.5, velocity: 1)
        XCTAssertTrue(
            app.staticTexts["Pinch: in"].firstMatch.waitToExist(timeout: 5),
            "a spreading pinch did not end as 'in' (status: \(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Pinch:'")).firstMatch.label))"
        )
    }

    // Lists-at-scale row — 10,000 keyed rows through <Scroll><For>. Three
    // claims, each separable: (1) CREATION at scale — Row 0 renders inside
    // the timeout (an EAGER 10k build hangs far past it); (2) LAZINESS —
    // the LazyVStack wrap means a deep row is NOT in the a11y tree at
    // launch (a bare ForEach in a ScrollView materializes all 10k);
    // (3) SCROLLING works — after swiping, Row 0 leaves the tree (lazy
    // lists drop off-screen rows). Deep-jump to Row 9999 is Android's half
    // (XCUITest has no scroll-to-element primitive for untagged rows —
    // disclosed, not implied).
    func test_tenThousandRowListIsLazyAndScrolls() throws {
        let app = XCUIApplication()
        app.launchFresh()

        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )
        app.buttons["View big list"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["biglist-page"].firstMatch.waitToExist(timeout: 15),
            "Big list page did not render"
        )
        XCTAssertTrue(
            app.staticTexts["Row 0"].firstMatch.waitToExist(timeout: 10),
            "Row 0 missing — 10k-row creation failed or hung"
        )
        XCTAssertFalse(
            app.staticTexts["Row 9999"].firstMatch.exists,
            "Row 9999 is materialized at launch — the list is EAGER (LazyVStack wrap lost)"
        )
        let scroll = app.scrollViews.firstMatch
        scroll.swipeUp()
        scroll.swipeUp()
        scroll.swipeUp()
        XCTAssertFalse(
            app.staticTexts["Row 0"].firstMatch.exists,
            "Row 0 still on screen after three swipes — the list did not scroll"
        )
    }

    // Accessibility row — the ROLE prop landing in the real accessibility
    // tree. The discriminating shape: a plain Text carrying
    // accessibilityRole="button" + accessibilityLabel. XCUITest derives an
    // element's TYPE from its accessibility traits, so that text is
    // queryable under app.buttons ONLY if .isButton actually landed — and
    // by "Add item" ONLY if the label override landed on the same element.
    // The plain sibling is the negative control (a staticText, not a
    // button). `.isHeader` and .accessibilityHidden stay emit-locked on
    // iOS: XCUITest surfaces neither as a queryable property (disclosed
    // tooling limitation; both are device-asserted on Android, where the
    // Compose semantics tree exposes them directly).
    func test_a11yButtonTraitSurfacesInAccessibilityTree() throws {
        let app = XCUIApplication()
        app.launchFresh()

        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )
        app.buttons["View a11y"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["a11y-page"].firstMatch.waitToExist(timeout: 15),
            "A11y page did not render"
        )
        if !app.buttons["Add item"].firstMatch.exists {
            // Self-diagnosing failure: dump the live tree so the element's
            // actual type/label is in the artifact (the read-the-device rule).
            print(app.debugDescription)
        }
        XCTAssertTrue(
            app.buttons["Add item"].firstMatch.exists,
            "Text with accessibilityRole=button + label is not queryable as a button — trait or label emit lost"
        )
        XCTAssertFalse(
            app.buttons["plain sibling"].firstMatch.exists,
            "Plain sibling text surfaces as a button — the trait leaked to siblings"
        )
        XCTAssertTrue(
            app.staticTexts["plain sibling"].firstMatch.exists,
            "Plain sibling text missing entirely"
        )
    }

    // Media row — a REMOTE image through the real network stack. The
    // fixture (ws-echo server /dot.png) serves a solid-RED PNG; the
    // assertion samples the RENDERED element's pixels (screenshot of the
    // element scaled to 1x1 = its average colour), so it can only pass if
    // the bytes were fetched over HTTP, decoded, and drawn. A placeholder,
    // an ATS-blocked fetch, or a dropped AsyncImage emit all read white /
    // not-red. Requires NSAllowsLocalNetworking (this page is what
    // surfaced that ATS gates URLSession cleartext even to localhost —
    // the ws test never saw it because the ws runtime rides
    // Network.framework, which ATS does not cover).
    func test_remoteImageRendersFetchedPixels() throws {
        let app = XCUIApplication()
        app.launchFresh()

        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )
        app.buttons["View media"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["media-page"].firstMatch.waitToExist(timeout: 15),
            "Media page did not render"
        )
        let el = app.descendants(matching: .any)["remote-dot"].firstMatch
        XCTAssertTrue(el.waitToExist(timeout: 15), "remote-dot element missing")

        var sawRed = false
        let deadline = Date().addingTimeInterval(20)
        while Date() < deadline {
            if let px = Self.averageColor(of: el.screenshot().image),
               px.r > 200, px.g < 80, px.b < 80 {
                sawRed = true
                break
            }
            usleep(500_000)
        }
        if !sawRed { print(app.debugDescription) }
        XCTAssertTrue(
            sawRed,
            "remote image never rendered red — fetch/decode/draw failed (dead server, ATS block, or lost AsyncImage emit)"
        )
    }

    // Media — Image `fit` GEOMETRY. The square red fixture goes into two
    // frames twice as wide as they are tall. `contain` keeps the whole
    // square, so the edges of its frame are empty; `cover` fills the frame,
    // so the same spots are red. `cover` must also stay INSIDE its frame:
    // `.scaledToFill()` draws a 96x96 image over a 96x48 frame, and without
    // `.clipped()` the extra 24 points paint over whatever is above and below.
    //
    // Every reading is a SCREEN pixel at a position computed from the row's
    // layout: the 48-point dot, then the two 96x48 frames, 8 points apart,
    // top-aligned. The elements' own accessibility frames are not used for
    // that, because an image's accessibility frame is the drawn image, not
    // the layout frame around it — the first version of this test read a
    // contained image as "painted edge to edge" for that reason.
    func test_imageFitGeometryFollowsTheProp() throws {
        let app = XCUIApplication()
        app.launchFresh()

        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )
        app.buttons["View media"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["media-page"].firstMatch.waitToExist(timeout: 15),
            "Media page did not render"
        )
        let dot = app.descendants(matching: .any)["remote-dot"].firstMatch
        XCTAssertTrue(dot.waitToExist(timeout: 15), "remote-dot element missing")
        XCTAssertTrue(
            app.descendants(matching: .any)["fit-contain"].firstMatch.waitToExist(timeout: 15),
            "fit-contain element missing"
        )
        XCTAssertTrue(
            app.descendants(matching: .any)["fit-cover"].firstMatch.waitToExist(timeout: 15),
            "fit-cover element missing"
        )

        let window = app.windows.firstMatch.frame
        let origin = dot.frame
        XCTAssertEqual(origin.width, 48, accuracy: 1, "the dot is not the 48-point anchor the layout maths assumes")
        let containLeft = origin.minX + 48 + 8
        let coverLeft = containLeft + 96 + 8
        let midY = origin.midY

        // Red within a 6-point box centred on a screen point.
        func isRed(_ screen: UIImage, x: CGFloat, y: CGFloat) -> Bool {
            let unit = CGRect(
                x: (x - 3) / window.width, y: (y - 3) / window.height,
                width: 6 / window.width, height: 6 / window.height
            )
            guard let px = Self.averageColor(of: screen, in: unit) else { return false }
            return px.r > 200 && px.g < 80 && px.b < 80
        }

        // Both images have loaded once the centres of their frames are red.
        var screen = XCUIScreen.main.screenshot().image
        let deadline = Date().addingTimeInterval(20)
        while Date() < deadline {
            screen = XCUIScreen.main.screenshot().image
            if isRed(screen, x: containLeft + 48, y: midY), isRed(screen, x: coverLeft + 48, y: midY) { break }
            usleep(500_000)
        }
        XCTAssertTrue(isRed(screen, x: containLeft + 48, y: midY), "the contained image never rendered red")
        XCTAssertTrue(isRed(screen, x: coverLeft + 48, y: midY), "the covering image never rendered red")

        XCTAssertFalse(
            isRed(screen, x: containLeft + 8, y: midY),
            "fit=contain painted the left edge of its frame — the image was cropped or stretched"
        )
        XCTAssertFalse(
            isRed(screen, x: containLeft + 88, y: midY),
            "fit=contain painted the right edge of its frame — the image was cropped or stretched"
        )
        XCTAssertTrue(
            isRed(screen, x: coverLeft + 8, y: midY),
            "fit=cover left the left edge of its frame empty — the image was not scaled to fill"
        )
        XCTAssertTrue(
            isRed(screen, x: coverLeft + 88, y: midY),
            "fit=cover left the right edge of its frame empty — the image was not scaled to fill"
        )
        // Overflow: 9 points above and below the cover frame. An unclipped
        // cover image is 24 points taller than its frame on each side.
        XCTAssertFalse(
            isRed(screen, x: coverLeft + 48, y: origin.minY - 9),
            "fit=cover drew above its frame — the scaled image is not clipped"
        )
        XCTAssertFalse(
            isRed(screen, x: coverLeft + 48, y: origin.maxY + 9),
            "fit=cover drew below its frame — the scaled image is not clipped"
        )
    }

    /// Average colour of a region of a UIImage. `unit` is the region in unit
    /// coordinates (0...1 on both axes, origin top-left).
    private static func averageColor(of image: UIImage, in unit: CGRect) -> (r: Int, g: Int, b: Int)? {
        guard let cg = image.cgImage else { return nil }
        let w = CGFloat(cg.width)
        let h = CGFloat(cg.height)
        let rect = CGRect(x: unit.minX * w, y: unit.minY * h, width: unit.width * w, height: unit.height * h).integral
        guard let cropped = cg.cropping(to: rect) else { return nil }
        return averageColor(of: UIImage(cgImage: cropped))
    }

    /// Average colour of a UIImage: draw the whole image into a 1x1 RGBA
    /// context — for the solid-red fixture the average IS the fixture
    /// colour, and averaging is immune to off-by-center sampling.
    private static func averageColor(of image: UIImage) -> (r: Int, g: Int, b: Int)? {
        guard let cg = image.cgImage else { return nil }
        var pixel = [UInt8](repeating: 0, count: 4)
        guard let ctx = CGContext(
            data: &pixel, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4,
            space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else { return nil }
        ctx.interpolationQuality = .medium
        ctx.draw(cg, in: CGRect(x: 0, y: 0, width: 1, height: 1))
        return (Int(pixel[0]), Int(pixel[1]), Int(pixel[2]))
    }

    // Animations row — ASYMMETRIC enter/leave. iOS asserts the BEHAVIOUR of
    // the configured path (both boxes hide and come back), not the timing.
    //
    // That limit is measured, not assumed, and it is the same one the
    // symmetric duration proof already records: SwiftUI drops a view from the
    // ACCESSIBILITY tree the instant the `if` gate flips, so the fade is
    // visual-only and no XCUITest query can distinguish a 200ms removal from
    // a 2500ms one. The asymmetric TIMING is proven on Android's virtual
    // clock instead, where two boxes with opposite configs give opposite
    // answers at one instant; here the load-bearing claim is that
    // `.transition(.asymmetric(insertion:removal:))` — a different emit shape
    // from the symmetric `.animation(_:value:)` container — still mounts and
    // unmounts correctly, which a broken transition modifier would not.
    func test_asymmetricTransitionShowsAndHides() throws {
        let app = XCUIApplication()
        app.launchFresh()

        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )
        app.buttons["View anim"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["anim-page"].firstMatch.waitToExist(timeout: 15),
            "Anim page did not render"
        )

        let slow = app.staticTexts["asym-slow-leave"]
        let fast = app.staticTexts["asym-fast-leave"]
        XCTAssertTrue(slow.waitToExist(timeout: 10), "asymmetric slow-leave box missing")
        XCTAssertTrue(fast.waitToExist(timeout: 10), "asymmetric fast-leave box missing")

        app.buttons["anim-toggle"].tapWhenReady()
        XCTAssertTrue(
            slow.waitForNonExistence(timeout: 15),
            "asymmetric slow-leave box never left — the .asymmetric transition did not drive the removal"
        )
        XCTAssertTrue(
            fast.waitForNonExistence(timeout: 15),
            "asymmetric fast-leave box never left"
        )

        // Let the 2500ms removal FINISH before re-showing. This is not
        // padding: re-showing 100ms into an in-flight leave leaves every
        // transition child absent from the accessibility tree on iOS, and it
        // does not return (measured: still absent after 15s, including the
        // pre-existing symmetric slow-box — so it is not specific to the
        // asymmetric emit). The Compose half recovers from the identical
        // interruption on the virtual clock
        // (`reShowingDuringAnInFlightLeaveRecovers`), so the shared source and
        // the emit are sound and this is SwiftUI transition-interruption
        // behaviour. Whether the view is genuinely gone or merely dropped from
        // the a11y tree is NOT determinable with XCUITest — the same
        // instrument limit this row already records for fade timing — so it is
        // disclosed in the matrix as an open question rather than asserted
        // either way.
        Thread.sleep(forTimeInterval: 3.5)
        app.buttons["anim-toggle"].tapWhenReady()
        XCTAssertTrue(
            slow.waitToExist(timeout: 15),
            "asymmetric slow-leave box never came back — the insertion side is broken"
        )
        XCTAssertTrue(
            fast.waitToExist(timeout: 15),
            "asymmetric fast-leave box never came back"
        )
    }

    // Offline/sync row — the DURABILITY half on iOS, across REAL process
    // death. The mounted read seeds the count and state from the DATABASE, so
    // a record still there after `app.terminate()` plus a cold launch can only
    // have come off disk — the second launch shares nothing else with the
    // first.
    //
    // The row's CONNECTIVITY half is Android-only and that is a tooling limit,
    // not an omission: the iOS Simulator has no supported per-app network
    // toggle, so a `useOnline()` flip cannot be driven here. Android proves it
    // as a live radio flip on one device. Asserting the online state alone
    // would be worthless — it passes on a hook hard-wired to `true`, which is
    // exactly what Android's was until this arc.
    //
    // "State: restored" is reachable only through the `if (db.get(...))`
    // presence check, which compiled on NEITHER target until `database.get`
    // joined SERVICE_METHOD_RETURNS.
    func test_offlineWritesSurviveProcessDeath() throws {
        let app = XCUIApplication()
        app.launchFresh()

        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )
        app.buttons["View offline"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["offline-page"].firstMatch.waitToExist(timeout: 15),
            "Offline page did not render"
        )

        // Known-empty start so the counts below are unambiguous.
        app.buttons["clear-note"].tapWhenReady()
        XCTAssertTrue(
            app.staticTexts["Notes: 0"].waitToExist(timeout: 10),
            "Could not clear the store before the durability check"
        )

        app.buttons["write-note"].tapWhenReady()
        XCTAssertTrue(
            app.staticTexts["Notes: 1"].waitToExist(timeout: 10),
            "The write did not land in the database"
        )

        app.relaunchKeepingState()
        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render after relaunch"
        )
        app.buttons["View offline"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["offline-page"].firstMatch.waitToExist(timeout: 15),
            "Offline page did not render after relaunch"
        )

        XCTAssertTrue(
            app.staticTexts["Notes: 1"].waitToExist(timeout: 15),
            "The record did not survive process death — the database is not persisting"
        )
        XCTAssertTrue(
            app.staticTexts["State: restored"].waitToExist(timeout: 10),
            "The presence check did not resolve the stored record after relaunch"
        )

        // Leave the store clean for whichever test runs next.
        app.buttons["clear-note"].tapWhenReady()
        _ = app.staticTexts["Notes: 0"].waitToExist(timeout: 10)
    }

    // Platform-APIs row — INBOUND deep links, which had no vocabulary at all
    // (`useLinking()` is outbound-only, so an app could not be opened at a
    // route). Both arrival shapes are asserted, because they take different
    // paths through the runtime and only one of them is the obvious case:
    //
    //   COLD — the app is launched BY the URL. No router exists yet, so
    //          PyreonDeepLink holds the path and the first router consumes it
    //          through its `initialPath` default.
    //   WARM — the app is already running and is handed another URL. A router
    //          exists, so the link is delivered straight to it.
    //
    // A cold-only test would pass on an implementation that drops every link
    // after launch, which is the more common real interaction (tapping a link
    // while the app sits in the background).
    func test_deepLinkOpensTheRouteColdAndWarm() throws {
        let app = XCUIApplication()

        // Install/launch once, then terminate so the URL exercises a cold start.
        // XCTest delivers through the OS without depending on Safari UI.
        app.launchFresh()
        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )
        app.terminate()

        XCUIDevice.shared.system.open(try XCTUnwrap(URL(string: "pyreondemo://about")))
        XCTAssertTrue(
            app.otherElements["about-page"].firstMatch.waitToExist(timeout: 30),
            "A cold launch via pyreondemo://about did not open the about route — the "
                + "pending link was not consumed by the router's initialPath"
        )

        // WARM: the app is already running; hand it a different link.
        XCUIDevice.shared.system.open(try XCTUnwrap(URL(string: "pyreondemo://styles")))
        XCTAssertTrue(
            app.otherElements["styles-page"].firstMatch.waitToExist(timeout: 20),
            "A warm deep link did not navigate — the live router is not receiving "
                + "links, so every link after launch is dropped"
        )
    }

    // Styling row — @pyreon/coolgrid, listed as supported since it landed but
    // never rendered on a device. The 12-column split is ASYMMETRIC (3/9) so
    // the geometry discriminates: a dropped grid leaves both columns at the
    // row's left edge, and a defaulted or swapped span puts the boundary at
    // the wrong fraction — neither of which a 6/6 split could reveal.
    //
    // iOS reads the wide column's x-ORIGIN rather than any width: XCUITest
    // a11y frames hug their glyphs, so a container's WIDTH is invisible here
    // (the #2593 lesson, which the token-padding proof re-measured before
    // asserting), but where a glyph STARTS is a real layout fact. The wide
    // column begins after the narrow one's 3/12, so its text must sit at
    // roughly a quarter of the screen — and far to the right of the narrow
    // column's text, which a collapsed grid would not do.
    func test_coolgridColumnsSplitTheRowByTheirSpans() throws {
        let app = XCUIApplication()
        app.launchFresh()

        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )
        app.buttons["View styles"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["styles-page"].firstMatch.waitToExist(timeout: 15),
            "Styles page did not render"
        )

        let narrow = app.staticTexts["grid-text-narrow"].firstMatch
        let wide = app.staticTexts["grid-text-wide"].firstMatch
        XCTAssertTrue(narrow.waitToExist(timeout: 10), "narrow column text missing")
        XCTAssertTrue(wide.waitToExist(timeout: 10), "wide column text missing")

        // The measurement is each glyph's CENTRE, not a column edge:
        // `containerRelativeFrame(count:span:)` sizes the column and the
        // stack centres its content, so the text sits mid-column. A first
        // reading of 249.75pt on a 402pt screen looked like a broken grid
        // until that was accounted for — it is exactly the midpoint of a
        // column spanning 25%->100%. Centres pin BOTH spans at once:
        // narrow (0->3/12) centres at 12.5% of the screen, wide (3/12->12/12)
        // at 62.5%. A collapsed grid puts both glyphs together near the left.
        let screen = app.windows.firstMatch.frame.width
        let narrowCentre = narrow.frame.midX
        let wideCentre = wide.frame.midX
        XCTAssertEqual(
            narrowCentre, screen * 0.125, accuracy: screen * 0.06,
            "The 3/12 column's text centres at \(narrowCentre) on a \(screen)pt screen; "
                + "a 3/12 span centres near \(screen * 0.125)"
        )
        XCTAssertEqual(
            wideCentre, screen * 0.625, accuracy: screen * 0.06,
            "The 9/12 column's text centres at \(wideCentre) on a \(screen)pt screen; "
                + "a span from 3/12 to 12/12 centres near \(screen * 0.625). A collapsed "
                + "grid would leave both columns bunched at the row's left edge"
        )
        XCTAssertGreaterThan(
            wideCentre, narrow.frame.maxX,
            "The wide column's text is not to the right of the narrow column's — the "
                + "columns are not being laid out side by side at all"
        )
    }


    // Styling row — @pyreon/elements' Element, the other named gap with no
    // native example. `padding={4}` is scale step 4 -> 16pt. Padded boxes
    // consume VERTICAL space exactly on iOS (horizontal padding is invisible
    // to a11y frames, vertical is not), so the assertion is the offset from
    // the marker above: the 12pt stack gap plus 16pt of padding.
    func test_elementPaddingConsumesRealVerticalSpace() throws {
        let app = XCUIApplication()
        app.launchFresh()

        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )
        app.buttons["View styles"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["styles-page"].firstMatch.waitToExist(timeout: 15),
            "Styles page did not render"
        )

        let marker = app.staticTexts["element-marker"].firstMatch
        let child = app.staticTexts["element-child"].firstMatch
        XCTAssertTrue(marker.waitToExist(timeout: 10), "marker text missing")
        XCTAssertTrue(child.waitToExist(timeout: 10), "element child text missing")

        let gap = child.frame.minY - marker.frame.maxY
        XCTAssertEqual(
            gap, 28, accuracy: 6,
            "marker->child offset is \(gap)pt; expected ~28 (12pt stack gap + 16pt "
                + "Element padding). A bare ~12 means the padding never reached layout"
        )
    }

    // Media — VIDEO playback state through the REAL AVPlayer pipeline. The
    // media page's <Video> lowers to PyreonVideoPlayer (AVKit VideoPlayer
    // over AVPlayer); autoPlay+muted+loop against the fixture server's 1s
    // clip, and the KVO timeControlStatus observation drives the status
    // text. "Video: playing" can only render if the player FETCHED the
    // clip over HTTP, buffered it, and entered .playing — a dead server, a
    // dropped emit, or a never-started player all park it at "waiting".
    // Rendered video FRAMES are deliberately not asserted: video draws on
    // a surface layer XCUITest cannot capture (disclosed in the matrix).
    // Requires the ws-echo fixture server on :8790 (same as the remote-dot
    // and websocket tests — one server, all fixtures).
    func test_videoPlaybackStateReachesUI() throws {
        let app = XCUIApplication()
        app.launchFresh()

        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )
        app.buttons["View media"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["media-page"].firstMatch.waitToExist(timeout: 15),
            "Media page did not render"
        )

        XCTAssertTrue(
            app.staticTexts["Video: playing"].waitToExist(timeout: 30),
            "Video status never reached playing — the AVPlayer pipeline did "
                + "not start (observed: \(app.staticTexts["video-status"].firstMatch.label))"
        )
    }

    // Media — AUDIO playback state through the real iOS audio pipeline. The
    // media page's <Audio> has no view on iOS; autoPlay+loop against the
    // fixture server's clip and its onStatusChange drives the status text.
    // "Audio: playing" can only render if the clip was fetched over HTTP and
    // playback started; a dead server, a dropped emit or a player that never
    // starts leaves the text at "Audio: waiting".
    func test_audioPlaybackStateReachesUI() throws {
        let app = XCUIApplication()
        app.launchFresh()

        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )
        app.buttons["View media"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["media-page"].firstMatch.waitToExist(timeout: 15),
            "Media page did not render"
        )

        XCTAssertTrue(
            app.staticTexts["Audio: playing"].waitToExist(timeout: 30),
            "Audio status never reached playing — the audio pipeline did "
                + "not start (observed: \(app.staticTexts["audio-status"].firstMatch.label))"
        )
    }

    // Error handling — `throw` and `try`/`catch`/`finally` through the real
    // Swift error model. `parseQuantity` throws; `describeQuantity` calls it
    // WITHOUT catching, so it must be emitted `throws` (the fixed point) and
    // the call marked `try` — or this file does not compile at all. The page
    // catches and renders the message; `finally` (a `defer`) increments a
    // counter on the success AND the failure path, so it reads 1, 2, 3.
    func test_throwTryCatchFinallyRunOnDevice() throws {
        let app = XCUIApplication()
        app.launchFresh()

        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )
        app.buttons["Go to About"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["about-page"].firstMatch.waitToExist(timeout: 15),
            "About page did not render"
        )
        app.buttons["View lifecycle"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["lifecycle-page"].firstMatch.waitToExist(timeout: 15),
            "Lifecycle page did not render"
        )
        app.buttons["View errors"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["errors-page"].firstMatch.waitToExist(timeout: 15),
            "Errors page did not render"
        )
        XCTAssertTrue(app.staticTexts["Result: none"].waitToExist(timeout: 10))

        app.buttons["Parse valid"].tapWhenReady()
        XCTAssertTrue(
            app.staticTexts["Result: qty 3"].waitToExist(timeout: 10),
            "The non-throwing path did not render its value"
        )
        XCTAssertTrue(app.staticTexts["Finally: 1"].waitToExist(timeout: 10), "finally did not run on success")

        app.buttons["Parse empty"].tapWhenReady()
        XCTAssertTrue(
            app.staticTexts["Result: error: required"].waitToExist(timeout: 10),
            "The thrown error was not caught, or its message was lost"
        )
        XCTAssertTrue(app.staticTexts["Finally: 2"].waitToExist(timeout: 10), "finally did not run on failure")

        app.buttons["Parse negative"].tapWhenReady()
        XCTAssertTrue(
            app.staticTexts["Result: error: negative: -2"].waitToExist(timeout: 10),
            "A RangeError's interpolated message was not carried"
        )
        XCTAssertTrue(app.staticTexts["Finally: 3"].waitToExist(timeout: 10))

        // JSON.parse: a typed decode (the unknown `note` key ignored, as on the web) and a malformed input that
        // throws into the page's catch.
        XCTAssertTrue(app.staticTexts["JSON: none"].waitToExist(timeout: 10))
        app.buttons["Decode order"].tapWhenReady()
        XCTAssertTrue(
            app.staticTexts["JSON: A1 x2"].waitToExist(timeout: 10),
            "JSON.parse did not decode into the named type"
        )
        app.buttons["Decode malformed"].tapWhenReady()
        XCTAssertTrue(
            app.staticTexts["JSON: malformed"].waitToExist(timeout: 10),
            "A malformed JSON.parse was not caught"
        )

        // A schema's .parse(x): the native struct's own parse, which throws on a constraint violation — caught, with
        // a message naming the field and rule.
        XCTAssertTrue(app.staticTexts["Schema: none"].waitToExist(timeout: 10))
        app.buttons["Check order"].tapWhenReady()
        XCTAssertTrue(
            app.staticTexts["Schema: ok B7"].waitToExist(timeout: 10),
            "A valid schema .parse(x) did not return the parsed value"
        )
        app.buttons["Check empty SKU"].tapWhenReady()
        XCTAssertTrue(
            app.staticTexts["Schema: rejected sku"].waitToExist(timeout: 10),
            "A failing schema .parse(x) did not return { ok: false, issues } naming the field"
        )
    }

    // Platform APIs — app LIFECYCLE through the REAL UIApplication
    // notifications. The lifecycle page renders the STICKY wasBackgrounded
    // flag; backgrounding via the Home button and re-activating must flip it
    // "false" → "true" — an end-state a frozen (never-started) container can
    // never reach, independent of how many transition notifications the OS
    // fires on this path. The third member of the never-wired class:
    // PyreonAppState.start() wired these notifications from inception and no
    // emit ever called it, so useAppState() reported "active" forever.
    func test_appLifecycleBackgroundingSetsStickyFlag() throws {
        let app = XCUIApplication()
        app.launchFresh()

        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )
        // Reached from ABOUT, not home: the home nav column is at its fold
        // budget on the Android emulator (a 24th button pushed the adaptive
        // markers past the fold, where Compose measures zero height and the
        // size-class assertion read 0.0dp). The shared source is one file, so
        // the button lives where it costs no budget and both platforms
        // navigate the same way.
        app.buttons["Go to About"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["about-page"].firstMatch.waitToExist(timeout: 15),
            "About page did not render"
        )
        app.buttons["View lifecycle"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["lifecycle-page"].firstMatch.waitToExist(timeout: 15),
            "Lifecycle page did not render"
        )
        XCTAssertTrue(
            app.staticTexts["BG: false"].waitToExist(timeout: 10),
            "Initial sticky flag not rendered — the container reads did not lower"
        )
        XCTAssertTrue(
            app.staticTexts["Phase: active"].exists,
            "Initial phase is not active"
        )

        XCUIDevice.shared.press(.home)
        // Give the OS a beat to deliver didEnterBackground before returning.
        Thread.sleep(forTimeInterval: 2)
        app.activate()

        XCTAssertTrue(
            app.otherElements["lifecycle-page"].firstMatch.waitToExist(timeout: 15),
            "Lifecycle page did not restore after re-activation"
        )
        XCTAssertTrue(
            app.staticTexts["BG: true"].waitToExist(timeout: 10),
            "Sticky wasBackgrounded never flipped — the lifecycle observers "
                + "did not start (observed: \(app.staticTexts["bg-flag"].firstMatch.label), "
                + "\(app.staticTexts["phase-text"].firstMatch.label))"
        )
        XCTAssertTrue(
            app.staticTexts["Phase: active"].waitToExist(timeout: 10),
            "Phase did not return to active after re-activation"
        )
    }

    // Styling — `@pyreon/attrs`, the row's last named absent with no native
    // example at all. `attrs(Stack).attrs({ gap: 5 })` accumulates a DEFAULT
    // prop over a base; the use site passes only `padding`, so the card's
    // child spacing can ONLY come from the attrs default surviving the merge
    // (gap 5 → 20pt). A dropped chain lays the children out at the parent
    // page's gap (12pt) instead — a decisive 8pt difference. iOS a11y frames
    // hug glyphs, so the gap between two sibling text frames is real layout.
    func test_attrsDefaultPropsReachLayout() throws {
        let app = XCUIApplication()
        app.launchFresh()

        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )
        app.buttons["View styles"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["styles-page"].firstMatch.waitToExist(timeout: 15),
            "Styles page did not render"
        )

        let a = app.staticTexts["attrs-a"].firstMatch
        let b = app.staticTexts["attrs-b"].firstMatch
        XCTAssertTrue(a.waitToExist(timeout: 10), "attrs-a missing")
        XCTAssertTrue(b.waitToExist(timeout: 10), "attrs-b missing")

        let gap = b.frame.minY - a.frame.maxY
        XCTAssertEqual(
            gap, 20, accuracy: 5,
            "attrs children are \(gap)pt apart; expected ~20 (the gap:5 DEFAULT). "
                + "~12 means the attrs chain was dropped and the parent page's "
                + "gap applied instead"
        )
    }

    // Styling — TYPOGRAPHY from theme tokens, by glyph-box GEOMETRY. The two
    // lines render the SAME glyph ("Aa") at sizes from DIFFERENT token leaves
    // (fontSize.body=16, fontSize.display=34 — both deliberately absent from
    // the compiler's DEFAULT scale, so a rendered 16/34 can only be the app's
    // declaration surviving parse→merge→resolve; the collectTheme bug dropped
    // exactly these while fontWeight kept "working" off the default). iOS
    // a11y frames HUG glyphs, so unlike container widths the glyph HEIGHT is
    // real geometry here: the display line's box must be decisively taller,
    // ~in the 34/16 ratio. A dropped/defaulted token collapses the ratio
    // to ~1.0. The colour chip is asserted by EXISTENCE only on iOS —
    // XCUITest cannot read pixels (the Android twin reads the rendered ARGB
    // via captureToImage; an iOS screenshot-diff instrument stays tracked).
    func test_typographyTokensScaleGlyphGeometry() throws {
        let app = XCUIApplication()
        app.launchFresh()

        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )
        app.buttons["View styles"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["styles-page"].firstMatch.waitToExist(timeout: 15),
            "Styles page did not render"
        )

        let body = app.staticTexts["typo-body"].firstMatch
        let display = app.staticTexts["typo-display"].firstMatch
        XCTAssertTrue(body.waitToExist(timeout: 10), "typo-body text missing")
        XCTAssertTrue(display.waitToExist(timeout: 10), "typo-display text missing")

        let bodyH = body.frame.height
        let displayH = display.frame.height
        XCTAssertGreaterThan(bodyH, 0, "body glyph box has no height")
        let ratio = displayH / bodyH
        XCTAssertGreaterThan(
            ratio, 1.6,
            "display/body glyph-height ratio is \(ratio) (\(displayH)/\(bodyH))pt; "
                + "expected ~2.1 (34/16). A ratio near 1.0 means the fontSize "
                + "tokens never reached the rendered font"
        )

        XCTAssertTrue(
            app.staticTexts["accent-chip"].firstMatch.waitToExist(timeout: 10),
            "accent chip missing — the colour-token styled(Text) did not render"
        )
    }

    // Background/push — the RECEIPT half device-asserted through the REAL
    // system pipeline. The shared PushPage renders
    // `Push: {push.lastNotification?.title ?? 'none'}`; the emit's
    // `.onAppear { push.start() }` installs a container-owned
    // UNUserNotificationCenter delegate, and `xcrun simctl push` injects an
    // actual APNs payload through that delegate — no credentials involved.
    //
    // Two-part like the geolocation coordinate assert:
    //   - Plain CI run: page renders, the container starts without crashing,
    //     the initial "Push: none" state is committed. The system permission
    //     alert (requestAuthorization fires on appear) is dismissed via
    //     Springboard so it cannot wedge later launches (the modal-wedge
    //     class, #2314).
    //   - Under scripts/push-device-test.sh (TEST_RUNNER_PYREON_PUSH_INJECTED):
    //     the script pushes a payload every 3s while this test polls for the
    //     rendered title — asserting delivery -> delegate -> container ->
    //     SwiftUI re-render, the full chain.
    func test_pushReceiptRendersInjectedPayload() throws {
        let app = XCUIApplication()
        app.launchFresh()

        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )
        app.buttons["View push"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["push-page"].firstMatch.waitToExist(timeout: 15),
            "Push page did not render"
        )

        // The no-arg start() requests notification authorization on appear —
        // answer the Springboard-owned alert so it can't linger over later
        // tests. "Allow" specifically: an authorized app is also the shape
        // the injected-payload half needs for the banner presentation path.
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        for label in ["Allow", "OK"] {
            let button = springboard.buttons[label]
            if button.waitToExist(timeout: 3) {
                button.tap()
                break
            }
        }

        guard ProcessInfo.processInfo.environment["PYREON_PUSH_INJECTED"] == "1" else {
            // No injector running — assert the committed INITIAL state: the
            // container started without crashing and the reads rendered.
            // This assert is only valid here: under the injector the first
            // payload lands within ~3s of page-appear, so "Push: none" is a
            // transient the poll below has usually already missed (the first
            // local run failed exactly that way — the tree showed
            // "Push: Hello from Pyreon" / "Count: 4" while the test was
            // still waiting for "none"). The delivery assertion needs
            // scripts/push-device-test.sh (it passes
            // TEST_RUNNER_PYREON_PUSH_INJECTED — a bare env var does NOT
            // reach the runner).
            XCTAssertTrue(
                app.staticTexts["Push: none"].waitToExist(timeout: 10),
                "Push page did not commit its initial state — the container "
                    + "start() crashed or the reads never rendered"
            )
            return
        }

        // The injector loops `simctl push` with this title every 3s; the
        // delegate's willPresent must land it in the container and SwiftUI
        // must re-render the read. 60s is ~20 injection attempts.
        XCTAssertTrue(
            app.staticTexts["Push: Hello from Pyreon"].waitToExist(timeout: 60),
            "Injected APNs payload never rendered — delivery through the "
                + "UNUserNotificationCenter delegate did not reach the container "
                + "(observed: \(app.staticTexts["push-title"].firstMatch.label))"
        )
    }

    /// Route loader data, read through its accessor (`data().title`). The page
    /// must render only once the loader's data exists (`PyreonRouteLoader`
    /// holds it back), with both fields read, and its `onMount` must see the
    /// loaded title — on the web the loader runs before the component mounts,
    /// and this is the same order. Before, `useLoaderData` reads were optional
    /// and did not compile.
    func test_routeLoaderDataIsReadAndReadyBeforeMount() throws {
        let app = XCUIApplication()
        app.launchFresh()
        XCTAssertTrue(
            app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30),
            "Home page did not render"
        )
        app.buttons["Go to About"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["about-page"].firstMatch.waitToExist(timeout: 15),
            "About page did not render"
        )
        app.buttons["View loaded"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["loaded-page"].firstMatch.waitToExist(timeout: 15),
            "Loaded page did not render — did the route loader store its data?"
        )
        XCTAssertEqual(app.staticTexts["loaded-title"].firstMatch.label, "Title: Loaded title")
        XCTAssertEqual(app.staticTexts["loaded-views"].firstMatch.label, "Views: 42")
        XCTAssertTrue(
            app.staticTexts["Mounted with: Loaded title"].waitToExist(timeout: 10),
            "onMount ran without the loader data (observed: \(app.staticTexts["loaded-mounted"].firstMatch.label))"
        )
    }

    // Navigation row (#3983) — <Tabs> lowers to TabView, <Split> to a pushed
    // compact detail. The load-bearing assertions are the STATE ones: the draft
    // is typed into the Feed tab and the counter lives in a child component's
    // own `@State` inside the Me tab, so a tab rebuilt on every switch would come
    // back empty / at 0. Tab bar buttons carry no identifier in SwiftUI, so they
    // are queried by their label (documented on TabProps).
    func test_tabsKeepEachTabsStateAndSplitPushesDetail() throws {
        let app = XCUIApplication()
        app.launchFresh()
        XCTAssertTrue(app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30))
        app.buttons["home-to-navigation"].tapWhenReady()

        XCTAssertTrue(
            app.staticTexts["nav-feed-title"].waitToExist(timeout: 15),
            "Feed tab content did not render after navigating to /navigation"
        )
        let tabBar = app.tabBars.firstMatch
        XCTAssertTrue(tabBar.waitToExist(timeout: 10), "no tab bar — <Tabs> did not lower to a TabView")
        XCTAssertTrue(tabBar.buttons["Mail"].exists && tabBar.buttons["Me"].exists, "tab bar items missing")

        let draft = app.textFields["nav-feed-draft"]
        XCTAssertTrue(draft.waitToExist(timeout: 10))
        // Return submits the field, which dismisses the keyboard. The keyboard
        // has to be gone before the tab switch: iOS lays it OVER the tab bar,
        // and XCUITest still reports the occluded tab button as existing, so a
        // tap on "Me" would land on the keyboard and leave the Feed tab on
        // screen. A user has to dismiss the keyboard first too.
        draft.tapAndType("hello\n", in: app)
        XCTAssertEqual(app.staticTexts["nav-feed-echo"].label, "Draft: hello")
        XCTAssertTrue(
            app.keyboards.firstMatch.waitForNonExistence(timeout: 5),
            "keyboard still up after Return, so it covers the tab bar"
        )

        tabBar.buttons["Me"].tap()
        let tap = app.buttons["nav-me-tap"]
        XCTAssertTrue(tap.waitToExist(timeout: 10), "Me tab did not render")
        tap.tap()
        tap.tap()
        XCTAssertEqual(tap.label, "Tapped 2")

        tabBar.buttons["Feed"].tap()
        XCTAssertTrue(app.staticTexts["nav-feed-echo"].waitToExist(timeout: 10))
        XCTAssertEqual(
            app.staticTexts["nav-feed-echo"].label, "Draft: hello",
            "the Feed tab lost its typed draft across a tab switch"
        )
        tabBar.buttons["Me"].tap()
        XCTAssertTrue(tap.waitToExist(timeout: 10))
        XCTAssertEqual(
            tap.label, "Tapped 2",
            "the Me tab's child @State reset across a tab switch — the tab was rebuilt"
        )

        // <Split> on a compact iPhone: list → push detail → system back.
        tabBar.buttons["Mail"].tap()
        let row = app.buttons["nav-mail-row-welcome"]
        XCTAssertTrue(row.waitToExist(timeout: 10), "Split sidebar did not render")
        row.tap()
        let subject = app.staticTexts["nav-mail-subject"]
        XCTAssertTrue(subject.waitToExist(timeout: 10), "Split detail was not pushed")
        XCTAssertEqual(subject.label, "Subject: Welcome")
        let back = app.navigationBars.buttons.element(boundBy: 0)
        XCTAssertTrue(back.waitToExist(timeout: 10), "no navigation back button on the pushed detail")
        back.tap()
        XCTAssertTrue(
            app.buttons["nav-mail-row-invoice"].waitToExist(timeout: 10),
            "system back did not return to the Split sidebar"
        )
        // onBack cleared the selection, so the row can be picked again.
        app.buttons["nav-mail-row-invoice"].tapWhenReady()
        XCTAssertTrue(subject.waitToExist(timeout: 10))
        XCTAssertEqual(subject.label, "Subject: Invoice")
    }

    // ADP-2 — the WIDE half of <Tabs> and <Split>, on an iPad (CI's iPad
    // lane runs it with `-only-testing`; it skips on an iPhone). The test above
    // proves the phone layout. In a regular-width window:
    //   <Split> inside the router lays out two panes side by side, the detail
    //           shown with no selection, and a row tap updates the detail while
    //           the list stays on screen (nothing is pushed);
    //   <Tabs>  is the iPad tab bar at the TOP of the window (iOS 18's
    //           `.sidebarAdaptable`), where the phone's sits at the bottom.
    // Asserted by frames, so a host that ignored the size class fails on
    // geometry rather than on a missing element.
    func test_splitShowsTwoPanesAndTabsMoveToTheTopOnPad() throws {
        try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .pad, "iPad lane only")
        let app = XCUIApplication()
        app.launchFresh()
        XCTAssertTrue(app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30))
        app.buttons["home-to-navigation"].tapWhenReady()
        XCTAssertTrue(app.staticTexts["nav-feed-title"].waitToExist(timeout: 15), "Feed tab did not render")

        let window = app.windows.firstMatch.frame
        let mailTab = app.buttons["Mail"].firstMatch
        XCTAssertTrue(mailTab.waitToExist(timeout: 10), "no Mail tab item")
        XCTAssertLessThan(
            mailTab.frame.midY, window.midY,
            "the iPad tab bar is not at the top of the window: Mail tab \(mailTab.frame) in window \(window)"
        )
        mailTab.tap()

        let welcome = app.buttons["nav-mail-row-welcome"]
        let subject = app.staticTexts["nav-mail-subject"]
        XCTAssertTrue(welcome.waitToExist(timeout: 10), "Split list did not render")
        XCTAssertTrue(subject.waitToExist(timeout: 10), "Split detail is not shown beside the list with no selection")
        XCTAssertEqual(subject.label, "Subject: none")
        XCTAssertLessThanOrEqual(
            welcome.frame.maxX, subject.frame.minX,
            "the Split panes are not side by side: list row \(welcome.frame), detail \(subject.frame)"
        )

        app.buttons["nav-mail-row-invoice"].tapWhenReady()
        let deadline = Date().addingTimeInterval(10)
        while subject.label != "Subject: Invoice" && Date() < deadline {
            RunLoop.current.run(until: Date().addingTimeInterval(0.1))
        }
        XCTAssertEqual(subject.label, "Subject: Invoice", "the detail did not follow the row tap")
        XCTAssertTrue(welcome.isHittable, "a row tap pushed over the list instead of updating the detail pane")
    }

    /// Tab-bar router (#4060): `createRouter({ tabs })` + `<Tabs router>` — each tab is its own
    /// `NavigationStack` inside the `TabView`. Before, the router's one stack wrapped the TabView, so a push from
    /// inside a tab COVERED the tab bar; here it stays, every tab keeps its stack across a switch, and re-tapping
    /// the active tab pops it to its root.
    func test_tabRouterKeepsAStackPerTabAndTheTabBarOnPush() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-pyreonTabsDemo"]
        app.launchFresh()
        XCTAssertTrue(
            app.staticTexts["tabs-feed-title"].waitToExist(timeout: 30),
            "TabsApp did not open on the Feed tab's root"
        )
        let tabBar = app.tabBars.firstMatch
        XCTAssertTrue(tabBar.waitToExist(timeout: 10), "no tab bar — <Tabs router> did not lower to a TabView")

        // Push inside Feed: the detail renders AND the tab bar is still on screen.
        app.buttons["tabs-feed-open"].tapWhenReady()
        XCTAssertTrue(app.staticTexts["tabs-feed-post-title"].waitToExist(timeout: 15), "push inside the Feed tab did not render")
        XCTAssertTrue(
            tabBar.buttons["Me"].isHittable,
            "the tab bar is not hittable after a push — the push covered it instead of staying inside the tab"
        )

        // Switch to Me and push there.
        tabBar.buttons["Me"].tap()
        XCTAssertTrue(app.staticTexts["tabs-me-title"].waitToExist(timeout: 10), "Me tab root did not render")
        app.buttons["tabs-me-open"].tapWhenReady()
        XCTAssertTrue(app.staticTexts["tabs-me-settings-title"].waitToExist(timeout: 15), "push inside the Me tab did not render")

        // Back to Feed: its stack was kept — still on the post.
        tabBar.buttons["Feed"].tap()
        XCTAssertTrue(
            app.staticTexts["tabs-feed-post-title"].waitToExist(timeout: 10),
            "the Feed tab lost its pushed post across a tab switch"
        )

        // Re-tapping the active tab pops it to its root.
        tabBar.buttons["Feed"].tap()
        XCTAssertTrue(app.staticTexts["tabs-feed-title"].waitToExist(timeout: 10), "re-tapping Feed did not pop to its root")
        let gone = expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: app.staticTexts["tabs-feed-post-title"])
        XCTAssertEqual(XCTWaiter().wait(for: [gone], timeout: 10), .completed, "the post is still on the Feed stack after a re-tap")

        // Me still holds its settings page.
        tabBar.buttons["Me"].tap()
        XCTAssertTrue(
            app.staticTexts["tabs-me-settings-title"].waitToExist(timeout: 10),
            "the Me tab lost its pushed settings page"
        )
    }

    /// The label of a native text, read once, or "<absent>".
    private func label(_ app: XCUIApplication, _ id: String) -> String {
        let element = app.staticTexts[id].firstMatch
        return element.exists ? element.label : "<absent>"
    }

    /// Wait until a native text reads `expected`; the last value is in the failure message.
    private func waitForLabel(_ app: XCUIApplication, _ id: String, _ expected: String, _ what: String) {
        let deadline = Date().addingTimeInterval(30)
        var last = label(app, id)
        while last != expected && Date() < deadline {
            RunLoop.current.run(until: Date().addingTimeInterval(0.2))
            last = label(app, id)
        }
        XCTAssertEqual(last, expected, what)
    }

    /// The web tab (#4827, #4829): a followed in-page link is an entry of the PAGE's history (what the
    /// back / forward edge swipe walks), a page the app replaced is not in it, `onLoad` runs once per
    /// document, and an unreachable page reports `onError` with kind 'load' that a new `reloadKey` retries.
    ///
    /// The swipe itself is not driven here: XCUITest cannot start WebKit's back swipe. Measured on an
    /// iOS 26.3 simulator: an edge drag of every shape (from x 0-5, press 0.01-0.3 s, slow to 1500 pt/s,
    /// and `swipeRight`) pops a NavigationStack but never moved a WKWebView back, even one whose
    /// `goBack()` worked. `allowsBackForwardNavigationGestures` and the history entry are held by
    /// `PyreonWebViewTests.backNavigation` on a real WKWebView; this test walks the same history from the
    /// page (`history.back()`).
    func test_webTabBackHistoryLoadErrorAndRetry() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-pyreonTabsDemo"]
        app.launchFresh()
        XCTAssertTrue(app.staticTexts["tabs-feed-title"].waitToExist(timeout: 30), "TabsApp did not open")
        app.tabBars.firstMatch.buttons["Web"].tap()
        waitForLabel(app, "tabs-web-state", "at:#one", "page one never loaded")

        // onError 'load' for the unreachable page, and a retry through reloadKey.
        waitForLabel(app, "tabs-web-errors", "errors:1 load", "no onError for an unreachable page")
        app.buttons["tabs-web-retry"].tapWhenReady()
        waitForLabel(app, "tabs-web-errors", "errors:2 load", "a new reloadKey did not load the page again")

        // Follow the page's link: one entry of history; not a new document for onLoad.
        let link = app.webViews.links["Go to two"].firstMatch
        XCTAssertTrue(link.waitToExist(timeout: 20), "the page's link is not in the web view")
        link.tap()
        waitForLabel(app, "tabs-web-state", "at:#two", "the link was not followed")
        XCTAssertEqual(label(app, "tabs-web-loads"), "loads:1", "onLoad ran for an in-page navigation")

        // The link left one entry of history: going back returns to #one, in the same document. Under
        // loadHTMLString it replaced the only entry, so neither this nor the swipe had anywhere to go.
        let back = app.webViews.buttons["Back in page"].firstMatch
        XCTAssertTrue(back.waitToExist(timeout: 20), "the page's Back button is not in the web view")
        back.tap()
        waitForLabel(app, "tabs-web-state", "at:#one", "the followed link left no history to go back to")
        XCTAssertEqual(label(app, "tabs-web-loads"), "loads:1", "going back in the page loaded a new document")

        // After the app swaps the page, its history starts again: nothing to go back to.
        app.buttons["tabs-web-swap"].tapWhenReady()
        waitForLabel(app, "tabs-web-state", "at:page-two", "the swapped page never loaded")
        let backOnTwo = app.webViews.buttons["Back in page"].firstMatch
        XCTAssertTrue(backOnTwo.waitToExist(timeout: 20), "the swapped page's Back button is not in the web view")
        backOnTwo.tap()
        RunLoop.current.run(until: Date().addingTimeInterval(2))
        XCTAssertEqual(label(app, "tabs-web-state"), "at:page-two", "going back returned to the page the app replaced")
    }

    /// A global `beforeEach` guard written INLINE (`(to) => to.path !== GUARDED_PATH`) blocks navigation in the real
    /// native router. Before, an inline guard was dropped with a warning, so this route was reachable on iOS.
    func test_inlineBeforeEachGuardBlocksNavigation() throws {
        let app = XCUIApplication()
        app.launchFresh()
        XCTAssertTrue(app.otherElements["home-page"].firstMatch.waitToExist(timeout: 30), "Home page did not render")
        app.buttons["Go to About"].tapWhenReady()
        XCTAssertTrue(app.otherElements["about-page"].firstMatch.waitToExist(timeout: 15), "About page did not render")
        app.buttons["Try guarded"].tapWhenReady()
        // The guard answers synchronously; give a blocked navigation every chance to (wrongly) render.
        XCTAssertFalse(
            app.otherElements["guarded-page"].firstMatch.waitToExist(timeout: 3),
            "The beforeEach guard did not block /guarded"
        )
        XCTAssertTrue(app.otherElements["about-page"].firstMatch.exists, "A blocked navigation must leave the current page")
        // And the guard blocks only that path: an allowed navigation still goes through.
        app.buttons["View loaded"].tapWhenReady()
        XCTAssertTrue(app.otherElements["loaded-page"].firstMatch.waitToExist(timeout: 15), "An allowed navigation was blocked")
    }

    /// An app that starts signed out (SignInApp.tsx). The guard refuses the launch link and the start page; signing in
    /// changes state the guard reads, which makes SwiftUI evaluate the view that builds the router again; a link to the
    /// running app must still open in the router that is on screen.
    func test_signInStartThenALinkToTheRunningApp() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-pyreonSignInDemo"]
        app.launchFresh()
        XCTAssertTrue(app.buttons["signin-button"].waitToExist(timeout: 30), "a refused start did not lead to the sign-in page")
        XCTAssertFalse(app.staticTexts["signin-notes-title"].exists, "the refused launch link opened")
        XCTAssertFalse(app.navigationBars.buttons.firstMatch.exists, "the sign-in page offers a way back to the refused start page")

        app.buttons["signin-button"].tapWhenReady()
        XCTAssertTrue(app.staticTexts["signin-account-title"].waitToExist(timeout: 15), "signing in did not open the start page")

        XCUIDevice.shared.system.open(try XCTUnwrap(URL(string: "pyreondemo://signin/notes")))
        XCTAssertTrue(
            app.staticTexts["signin-notes-title"].waitToExist(timeout: 20),
            "a link to the running app did not reach the router on screen"
        )
        app.navigationBars.buttons.firstMatch.tapWhenReady()
        XCTAssertTrue(app.staticTexts["signin-account-title"].waitToExist(timeout: 15), "Back did not return to the start page")

        app.buttons["signout-button"].tapWhenReady()
        XCTAssertTrue(app.buttons["signin-button"].waitToExist(timeout: 15), "signing out did not open the sign-in page")
        XCTAssertFalse(app.navigationBars.buttons.firstMatch.exists, "a signed-in page is one step back")
    }
}
