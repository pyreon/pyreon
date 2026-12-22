// REAL-APP device proof for PMTC.
//
// Every other device assertion in this repo runs against a DEMO app: the
// counter (one screen, one hook per assertion), todomvc (one list),
// router-demo (navigation only), tasks (fetch + form). Each proves a hook in
// isolation. None proves that a realistic app — multiple screens, a shared
// store, an auth gate, derived state — actually composes on a device.
//
// This suite does. The shared `examples/native-finance/src/FinanceApp.tsx`
// compiles to SwiftUI and the flow below exercises, in one pass:
//
//   useForm validation  →  the useAuth<User> state transition
//   →  a store-backed route guard  →  a computed balance over store state
//   →  a keyed <For> list mutation with a useDatabase side-channel
//
// `useAuth` in particular had NEVER been device-asserted (the per-hook audit
// listed it R1–R2): the tasks app's login is useForm + a guard, not useAuth.
//
// Seed ledger (from the store): Salary +4200, Rent −1500 → balance 2700.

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

final class PyreonFinanceUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    /// Terminate between tests so each starts from a cold launch. Without
    /// this, a test that leaves the app on the dashboard makes the next
    /// test's "login page is showing" assertion pass or fail depending on
    /// ordering — and a left-open modal can wedge the Simulator for every
    /// later test (the documented modal-wedge cascade).
    override func tearDownWithError() throws {
        XCUIApplication().terminate()
    }

    /// Sign out if the app is on the dashboard, so this test leaves the
    /// persisted session CLEARED for the next one.
    ///
    /// Once the Keychain actually persists (it silently did not while the CI
    /// step built the app unsigned — securityd denies SecItemAdd), a test that
    /// ends signed in leaves a session the NEXT test rehydrates. The
    /// `launchOnLoginScreen` self-heal covers that, but it decides by PROBING
    /// for the dashboard on a timeout, and a slow cold launch can land the
    /// rehydrate after the probe — an intermittent failure, which is worse
    /// than none. Clearing here makes the steady state deterministic and
    /// leaves the probe as a crash-recovery net rather than the mechanism.
    private func signOutIfSignedIn(_ app: XCUIApplication) {
        guard app.otherElements["dashboard-page"].exists else { return }
        app.buttons["dash-logout"].tapWhenReady()
        _ = app.otherElements["login-page"].waitToExist(timeout: 15)
    }

    /// Launch, and guarantee we start on the LOGIN screen.
    ///
    /// Session rehydration writes a real Keychain entry, and the Keychain
    /// outlives both the app process and the test method — so a test that
    /// assumes a signed-out launch cannot trust JUnit/XCTest ordering. Rather
    /// than adding a test-only reset hatch to the shipped app, this self-heals
    /// through the UI: if the launch rehydrated onto the dashboard, sign out
    /// (which clears the token) and continue from login.
    ///
    /// The dashboard probe has to come AFTER a settle window, not before: a
    /// rehydrating launch mounts LoginPage and navigates away within a frame
    /// or two, so `login-page` exists transiently even when we are about to
    /// land on the dashboard.
    @discardableResult
    private func launchOnLoginScreen(
        file: StaticString = #filePath, line: UInt = #line,
    ) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchFresh()
        XCTAssertTrue(
            app.otherElements["login-page"].waitToExist(timeout: 30)
                || app.otherElements["dashboard-page"].exists,
            "App did not render either screen", file: file, line: line,
        )
        if app.otherElements["dashboard-page"].waitToExist(timeout: 3) {
            app.buttons["dash-logout"].tapWhenReady()
            XCTAssertTrue(
                app.otherElements["login-page"].waitToExist(timeout: 15),
                "Could not sign out of a rehydrated session", file: file, line: line,
            )
        }
        return app
    }

    // The useAuth READ. `<Text data-testid="auth-status">{auth.status}</Text>`
    // emits `Text("\(auth.status)")` over the PyreonAuth container's enum, so
    // the rendered string is the live container state — not a literal in the
    // shared source.
    func test_launchesOnLoginWithSignedOutAuthState() throws {
        XCTFail("TEMPORARY (PR #5322): a deliberately failing test in iOS shard b, to prove the iOS aggregator fails closed. Reverted by the next commit.")
        let app = launchOnLoginScreen()

        XCTAssertTrue(
            app.otherElements["login-page"].waitToExist(timeout: 30),
            "Login page did not render — the RouterProvider's initial route did not mount"
        )
        XCTAssertTrue(
            app.staticTexts["auth-status"].waitToExist(timeout: 10),
            "auth-status text missing — the useAuth<User> container did not emit"
        )
        XCTAssertEqual(
            app.staticTexts["auth-status"].label,
            "signedOut",
            "Expected the PyreonAuth container's initial state to render as signedOut"
        )
    }

    // The useForm validation GATE — a short username must keep us on the login
    // screen. This is the negative half: proving the guard actually blocks,
    // not just that the happy path works.
    func test_shortUsernameIsRejectedAndDoesNotNavigate() throws {
        let app = launchOnLoginScreen()

        let field = app.textFields["login-username"]
        XCTAssertTrue(field.waitToExist(timeout: 30), "Username field did not render")
        field.tapAndType("ab", in: app, expecting: "ab")
        app.buttons["login-submit"].tapWhenReady()

        XCTAssertTrue(
            app.staticTexts["login-error"].waitToExist(timeout: 10),
            "Expected the useForm validator's message — a <3-character username should be rejected"
        )
        XCTAssertFalse(
            app.otherElements["dashboard-page"].exists,
            "Navigated to the dashboard despite failing validation — the submit gate did not hold"
        )
    }

    // THE COMPOSITION PROOF. A valid submit runs, in one tap:
    //   form.submit() → validators pass → onSubmit → auth.beginSignIn()
    //   → store.isAuthed.set(true) → navigate('/dashboard')
    //   → the route's beforeEnter guard reads the store flag and admits us
    //   → the dashboard's `computed` balance derives from store.txns
    // Any broken link in that chain leaves us on the login screen or renders
    // a wrong balance.
    func test_signInNavigatesToDashboardWithComputedBalance() throws {
        let app = launchOnLoginScreen()

        let field = app.textFields["login-username"]
        XCTAssertTrue(field.waitToExist(timeout: 30), "Username field did not render")
        field.tapAndType("alice", in: app, expecting: "alice")
        app.buttons["login-submit"].tapWhenReady()

        XCTAssertTrue(
            app.otherElements["dashboard-page"].waitToExist(timeout: 15),
            "Did not reach the dashboard — useAuth.beginSignIn / the store flag / the "
                + "route guard / navigate() broke somewhere in the chain"
        )
        // 4200 + (-1500). Proves the computed re-derived over the STORE's
        // seeded ledger on-device, not a constant.
        XCTAssertEqual(
            app.staticTexts["dash-balance"].label,
            "2700",
            "Computed balance is wrong — the reduce over store.txns did not run on-device"
        )

        signOutIfSignedIn(app)
    }

    /// The chart crossing: `<PieChart>` from @pyreon/charts lowered to
    /// the runtime PyreonPieChart over the GENERATED engine — this asserts the
    /// chart ELEMENT is on the dashboard on a real Simulator (the geometry is
    /// execution-proven by PyreonChartEngineTests; this is the device half).
    func test_spendingPieChartRendersOnDashboard() throws {
        let app = launchOnLoginScreen()

        let field = app.textFields["login-username"]
        XCTAssertTrue(field.waitToExist(timeout: 30), "Username field did not render")
        field.tapAndType("alice", in: app, expecting: "alice")
        app.buttons["login-submit"].tapWhenReady()

        XCTAssertTrue(
            app.otherElements["dashboard-page"].waitToExist(timeout: 15),
            "Did not reach the dashboard"
        )
        XCTAssertTrue(
            app.descendants(matching: .any)["spend-pie"].waitToExist(timeout: 10),
            "PieChart did not render — the @pyreon/charts lowering or the "
                + "PyreonPieChart runtime view broke on-device"
        )

        signOutIfSignedIn(app)
    }

    // Keyed-<For> mutation through a store, with the useDatabase side-channel
    // firing on the same path (`db.delete('tx', String(id))`). The balance is
    // the observable: removing Rent (−1500) must leave Salary alone → 4200.
    func test_removingATransactionUpdatesTheComputedBalance() throws {
        let app = launchOnLoginScreen()

        let field = app.textFields["login-username"]
        XCTAssertTrue(field.waitToExist(timeout: 30), "Username field did not render")
        field.tapAndType("alice", in: app, expecting: "alice")
        app.buttons["login-submit"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["dashboard-page"].waitToExist(timeout: 15),
            "Did not reach the dashboard"
        )

        let removeButtons = app.buttons.matching(identifier: "tx-remove")
        XCTAssertEqual(removeButtons.count, 2, "Expected the two seeded ledger rows")

        // Row order follows the store array: [Salary, Rent]. Remove the
        // SECOND (Rent, −1500) so the expected balance is unambiguous.
        removeButtons.element(boundBy: 1).tap()

        let balance = app.staticTexts["dash-balance"]
        let updated = NSPredicate(format: "label == %@", "4200")
        expectation(for: updated, evaluatedWith: balance, handler: nil)
        waitForExpectations(timeout: 10) { error in
            XCTAssertNil(
                error,
                "Balance did not update to 4200 after removing Rent — the keyed <For> "
                    + "store mutation did not re-derive the computed on-device "
                    + "(balance was \"\(balance.label)\")"
            )
        }

        signOutIfSignedIn(app)
    }

    // The SELF-REFERENCING onSubmit — `onSubmit: () => form.setFieldValue(…)`,
    // the "clear the field after submit" idiom, where the handler names the
    // form it belongs to. Swift has always assigned `form.onSubmit` post-init
    // from `.onAppear`; the Kotlin emit passed it as a CONSTRUCTOR argument,
    // where the body is a self-reference inside the form's own initializer, so
    // the shape did not COMPILE on Android at all. This is the iOS half of the
    // parity assertion: the same source line, proven on both targets.
    //
    // The add form is the right place for it because it clears IN PLACE. The
    // login form clears too, but navigates away — an assertion after that round
    // trip cannot tell "the handler cleared it" from "the page remounted".
    func test_selfReferencingSubmitClearsTheFormInPlace() throws {
        let app = launchOnLoginScreen()

        let field = app.textFields["login-username"]
        XCTAssertTrue(field.waitToExist(timeout: 30), "Username field did not render")
        field.tapAndType("alice", in: app, expecting: "alice")
        app.buttons["login-submit"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["dashboard-page"].waitToExist(timeout: 15),
            "Did not reach the dashboard"
        )

        let desc = app.textFields["new-tx-desc"]
        XCTAssertTrue(desc.waitToExist(timeout: 10), "Add-transaction field did not render")
        desc.tapAndType("Coffee", in: app, expecting: "Coffee")
        let amount = app.textFields["new-tx-amount"]
        amount.tapAndType("-5", in: app, expecting: "-5")
        app.buttons["new-tx-add"].tapWhenReady()

        // The handler ran: 2700 + (−5).
        let balance = app.staticTexts["dash-balance"]
        expectation(
            for: NSPredicate(format: "label == %@", "2695"),
            evaluatedWith: balance,
            handler: nil
        )
        waitForExpectations(timeout: 10) { error in
            XCTAssertNil(
                error,
                "onSubmit did not append the transaction (balance was \"\(balance.label)\")"
            )
        }

        // ...and we never left the screen, so an empty field is the handler's
        // own `txForm.setFieldValue(…, '')` and not a fresh mount.
        XCTAssertTrue(app.otherElements["dashboard-page"].exists)
        // An empty SwiftUI TextField reports its PLACEHOLDER as the value, so
        // "" and the placeholder both mean cleared; "Coffee" means it is not.
        let clearedDesc = desc.value as? String ?? ""
        XCTAssertTrue(
            clearedDesc.isEmpty || clearedDesc == "Description",
            "Description field was not cleared by the self-referencing onSubmit "
                + "(value was \"\(clearedDesc)\")"
        )
        let clearedAmount = amount.value as? String ?? ""
        XCTAssertTrue(
            clearedAmount.isEmpty || clearedAmount == "Amount",
            "Amount field was not cleared by the self-referencing onSubmit "
                + "(value was \"\(clearedAmount)\")"
        )

        signOutIfSignedIn(app)
    }

    // Auth row — SESSION REHYDRATION, the row's remaining reachable gap, and
    // its inverse. `PyreonAuth` is pure reactive state with no platform edge;
    // durability comes from composing it with `PyreonSecureStorage`. Nothing
    // gated exercised that pairing, and writing it found a real emit bug
    // (`secrets.read()` is `String?` on both runtimes, but inference had no
    // model for service METHOD returns, so `if (token)` emitted a bare
    // optional as a condition and compiled on NEITHER target).
    //
    // `app.terminate()` is real process death, so the second launch shares
    // nothing but the Keychain: reaching the dashboard WITHOUT typing can
    // only mean the launch read the secret store, restored the auth
    // container, flipped the store flag the route guard reads, and navigated.
    //
    // The second half is what makes the first half safe to ship: sign-out
    // must clear the PERSISTED token, not merely the in-memory state — a
    // rehydrating app that keeps the token after logout silently signs the
    // user back in on the next launch.
    func test_sessionRehydratesAcrossRelaunchAndSignOutClearsIt() throws {
        let app = launchOnLoginScreen()

        let field = app.textFields["login-username"]
        XCTAssertTrue(field.waitToExist(timeout: 15), "Username field did not render")
        field.tapAndType("alice", in: app, expecting: "alice")
        app.buttons["login-submit"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["dashboard-page"].waitToExist(timeout: 15),
            "Sign-in did not reach the dashboard"
        )

        app.relaunchKeepingState()

        XCTAssertTrue(
            app.otherElements["dashboard-page"].waitToExist(timeout: 20),
            "Session did NOT rehydrate after a cold relaunch — the launch read of "
                + "PyreonSecureStorage, the auth-container restore, the store flag, or "
                + "the route guard broke somewhere in the chain"
        )

        app.buttons["dash-logout"].tapWhenReady()
        XCTAssertTrue(
            app.otherElements["login-page"].waitToExist(timeout: 15),
            "Sign-out did not return to the login screen"
        )

        app.relaunchKeepingState()
        XCTAssertTrue(
            app.otherElements["login-page"].waitToExist(timeout: 20),
            "Login screen did not render after signing out and relaunching"
        )
        XCTAssertFalse(
            app.otherElements["dashboard-page"].waitToExist(timeout: 3),
            "A signed-OUT session rehydrated — secrets.remove did not clear the "
                + "persisted token, so logout leaks the session across launches"
        )
    }
}

