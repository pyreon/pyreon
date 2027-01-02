// RouterDemoInstrumentedTest — launch + multi-route navigation smoke
// for the Android router demo. Mirror of:
//   - iOS:     `native-router-demo/ios/UITests/PyreonRouterDemoUITests.swift` (#1452)
//   - TodoMVC: `native-todomvc/android/.../TodoAppInstrumentedTest.kt`
//
// Closes the Android router-demo half of Gap 5 (Espresso parity
// beyond TodoMVC + Counter) from the 2026-06-05 audit. Counter
// Android half landed in #1454; iOS UITest (both counter +
// router-demo) landed in #1452.
//
// Asserts the R1.3 contract end-to-end:
//   - Home page renders post-launch (testTag = "home-page",
//     emitted from `<Stack data-testid="home-page">` in the SHARED
//     RouterApp.tsx)
//   - Click "Go to About" → about page renders (testTag = "about-page")
//   - Click "Back to Home" → home page renders again (round-trip)
//   - Click "View user 42" → user page renders (testTag = "user-page")
//     AND useParams() populates `id="42"` (the dynamic `:id` route
//     segment)
//
// Status: advisory CI gate. Runs on the `native-device`-labelled PR
// path + nightly schedule via the Android Emulator runner action,
// NOT on every PR. Promote to required once green across multiple
// consecutive nightly runs (Gap 7's 2-week-streak prerequisite).

package com.pyreon

import android.content.Context
import android.content.Intent
import android.net.Uri
import com.pyreon.runtime.PYREON_PUSH_ACTION
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.pinch
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.swipeLeft
import androidx.compose.ui.test.swipeUp
import androidx.compose.ui.test.swipeRight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import android.os.ParcelFileDescriptor
import com.pyreon.router.PyreonDeepLink
import com.pyreon.runtime.PyreonSecureStorage
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class RouterDemoInstrumentedTest {
    @get:Rule
    val composeRule = createAndroidComposeRule<MainActivity>()

    /**
     * Keep the soft keyboard out of this window for the whole test: the host
     * pads for `safeDrawing`, which includes the keyboard, so its arrival —
     * some time after `performTextInput` returned — resizes the page between a
     * scroll and the click that follows, and the click lands on a clipped node.
     * Typing does not need it. The full account, with the reproduction, is on
     * `keepSoftKeyboardOut` in `TasksAppInstrumentedTest`.
     */
    @Before
    fun keepSoftKeyboardOut() {
        composeRule.runOnUiThread {
            composeRule.activity.window.addFlags(android.view.WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM)
        }
    }

    @Test
    fun appLaunchesOnHomeRoute() {
        composeRule
            .onNodeWithTag("home-page")
            .assertIsDisplayed()
    }

    @Test
    fun navigatesHomeToAboutAndBack() {
        // Wait for home, then click "Go to About"
        composeRule
            .onNodeWithTag("home-page")
            .assertIsDisplayed()

        composeRule
            .onNodeWithText("Go to About")
            .performClick()

        composeRule
            .onNodeWithTag("about-page")
            .assertIsDisplayed()

        // Round-trip back to home
        composeRule
            .onNodeWithText("Back to Home")
            .performClick()

        composeRule
            .onNodeWithTag("home-page")
            .assertIsDisplayed()
    }

    // Core-UI row closure, ANDROID half of the iOS `test_linkNavigatesToAbout`
    // (#2593). `<Link to="/about" data-testid="home-link-about">` emits
    // `PyreonLink("/about") { navigate -> Box(Modifier.clickable { navigate() }
    // .testTag("home-link-about")) { … } }`. The testTag on that Box is the
    // #2593 Kotlin-half fix — <Link> is a special-case emitter that returned
    // BEFORE the generic modifier tail, so the tag was dropped and the element
    // was unselectable by onNodeWithTag at all (structurally unassertable).
    // A reverted emit fix makes the tag query fail; the click then proves the
    // clickable → navigate() → route-swap chain runs on-device.
    @Test
    fun linkNavigatesToAboutViaPyreonLink() {
        composeRule
            .onNodeWithTag("home-page")
            .assertIsDisplayed()

        composeRule
            .onNodeWithTag("home-link-about")
            .performClick()

        composeRule
            .onNodeWithTag("about-page")
            .assertIsDisplayed()
    }

    // Core-UI residual closure — Layer / Spacer / Heading, the last three
    // canonical primitives without a dedicated behavioural assertion. Each
    // asserted by GEOMETRY (getUnclippedBoundsInRoot — pure layout
    // coordinates; the clipped variant reads a zero rect for any
    // below-the-fold node) so a mis-emit is visible, mirroring the iOS
    // frame-based halves. They live in THIS app because the router home
    // screen holds everything in the first screenful; the counter's
    // non-scrollable overflowing column measures tail children at ZERO
    // height, which makes vertical geometry unassertable there.

    // <Heading level={2}> → `Text(style = MaterialTheme.typography.h5)`. A
    // typography style is not readable from semantics — but the glyph-box
    // HEIGHT is: an h5 heading is measurably taller than a body-size Text.
    // A Heading mis-emitted as plain body text collapses the difference.
    @Test
    fun headingRendersLargerThanBodyText() {
        composeRule.onNodeWithTag("core-heading").assertIsDisplayed().assertTextEquals("Core heading")
        val heading = composeRule.onNodeWithTag("core-heading").getUnclippedBoundsInRoot()
        val body = composeRule.onNodeWithTag("spacer-left").getUnclippedBoundsInRoot()
        val headingHeight = heading.bottom - heading.top
        val bodyHeight = body.bottom - body.top
        check(headingHeight > bodyHeight + 2.dp) {
            "Heading glyph box ($headingHeight) is not taller than body text " +
                "($bodyHeight) — the level→typography lowering did not apply"
        }
    }

    // <Spacer /> inside an <Inline> (Row) → `Spacer(Modifier.weight(1f))`:
    // the weighted gap PUSHES the siblings to the row's edges. A dropped
    // Spacer leaves the two texts adjacent, so the measured gap IS the
    // assertion.
    @Test
    fun spacerPushesInlineSiblingsApart() {
        val left = composeRule.onNodeWithTag("spacer-left").getUnclippedBoundsInRoot()
        val right = composeRule.onNodeWithTag("spacer-right").getUnclippedBoundsInRoot()
        val gap = right.left - left.right
        check(gap > 100.dp) {
            "Spacer did not push the Inline siblings apart (gap $gap) — " +
                "adjacent texts mean the weighted Spacer was dropped from the emit"
        }
    }

    // <Layer> → Compose `Box`: children stack on the Z axis, so their bounds
    // INTERSECT. A mis-emit to a linear container (Column) lays them out
    // disjoint — bounds intersection is the discriminator.
    @Test
    fun layerChildrenOverlapOnZAxis() {
        val under = composeRule.onNodeWithTag("layer-under").getUnclippedBoundsInRoot()
        val over = composeRule.onNodeWithTag("layer-over").getUnclippedBoundsInRoot()
        val overlaps = under.left < over.right && over.left < under.right &&
            under.top < over.bottom && over.top < under.bottom
        check(overlaps) {
            "Layer children do not overlap (under $under, over $over) — " +
                "Box (ZStack) lowering did not apply"
        }
    }

    // Storage row — useSecureStorage device-proven on Android, THREE claims
    // in one flow:
    //   (1) round trip: the Save Secret click writes through the emitted
    //       `PyreonSecureStorage(ctx)` and the handler reads BACK through the
    //       store (not a signal echo) before rendering "Secret: s3cret".
    //   (2) durability: a COLD PyreonSecureStorage over the app's own
    //       context decrypts what the UI wrote — a fresh instance carries no
    //       in-memory state, so the value demonstrably came off the
    //       device's Keystore-encrypted store (the useDatabase disk-proof
    //       pattern; full process death stays impossible in-process — the
    //       documented AndroidJUnitRunner limitation).
    //   (3) ENCRYPTION AT REST: the raw SharedPreferences value is NOT the
    //       plaintext — it is iv:ciphertext from the AndroidKeyStore AES-GCM
    //       cipher. A backend that "persisted" by writing the secret
    //       straight into prefs would pass (1) and (2) and fail exactly
    //       here.
    // No initial-state assertion: prefs/Keystore legitimately survive
    // between runs on the same emulator.
    @Test
    fun secureStorageWriteRoundTripsAndIsEncryptedAtRest() {
        composeRule.onNodeWithTag("secure-value").assertExists()
        composeRule.onNodeWithTag("secure-save").performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("secure-value").assertTextEquals("Secret: s3cret")

        val ctx = InstrumentationRegistry.getInstrumentation().targetContext
        val cold = PyreonSecureStorage(ctx)
        check(cold.read("demo-secret") == "s3cret") {
            "cold PyreonSecureStorage(context) did not read the UI's write — " +
                "the emitted default is not actually Keystore/prefs-backed"
        }
        val raw = ctx
            .getSharedPreferences("pyreon_secure", Context.MODE_PRIVATE)
            .getString("demo-secret", null)
        check(raw != null && !raw.contains("s3cret")) {
            "raw prefs value is the PLAINTEXT ($raw) — the secret was stored " +
                "unencrypted; KeystoreSecureBackend's AES-GCM did not apply"
        }
    }

    // Forms row — useFieldArray device-proven on Android: add + REMOVE-FIRST
    // drive recomposition of the emitted
    // `items(tags.items, key = { it.key })` LazyColumn — append renders the
    // new row, remove-first drops exactly row 0 and the SURVIVOR row is
    // still rendered, and the count text pins length reactivity
    // (`tags.length` over a SnapshotStateList). HONEST SCOPE: text-level
    // assertions prove the mutation→re-render chain, not key IDENTITY (a
    // positional list would render the same texts) — key STABILITY across
    // removals is pinned by the runtime contract suites on both platforms
    // (PyreonFieldArrayTest / PyreonRuntimeTests, survivor keys asserted
    // directly).
    @Test
    fun fieldArrayAddAndRemoveFirstKeepSurvivorRow() {
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        composeRule.onNodeWithText("Go to About").performClick()
        composeRule.onNodeWithTag("about-page").assertIsDisplayed()

        composeRule.onNodeWithTag("tag-count").assertTextEquals("Tags: 1")
        composeRule.onNodeWithText("tag: alpha").assertExists()

        composeRule.onNodeWithTag("tag-add").performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("tag-count").assertTextEquals("Tags: 2")
        composeRule.onNodeWithText("tag: beta").assertExists()

        composeRule.onNodeWithTag("tag-remove").performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("tag-count").assertTextEquals("Tags: 1")
        composeRule.onNodeWithText("tag: alpha").assertDoesNotExist()
        composeRule.onNodeWithText("tag: beta").assertExists()
    }

    // Animations row — CONFIGURED duration/easing device-proven on the
    // compose rule's VIRTUAL clock (deterministic, no wall-time flake):
    // with autoAdvance off, the slow box (duration=2500ms, linear) still
    // EXISTS 1000ms into its exit — the default ~300ms animation would have
    // removed it (the exact discriminator the duration-flip bisect drives)
    // — and is GONE once the configured duration elapses.
    @Test
    fun transitionDurationConfigDrivesExitTiming() {
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        composeRule.onNodeWithText("View motion").performClick()
        composeRule.onNodeWithTag("motion-page").assertIsDisplayed()
        composeRule.onNodeWithTag("slow-box").assertExists()

        composeRule.mainClock.autoAdvance = false
        composeRule.onNodeWithTag("motion-toggle").performClick()
        composeRule.mainClock.advanceTimeBy(1000)
        composeRule.onNodeWithTag("slow-box").assertExists()

        composeRule.mainClock.advanceTimeBy(2500)
        composeRule.mainClock.autoAdvance = true
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("slow-box").assertDoesNotExist()
    }

    // Animations row — ASYMMETRIC enter/leave, the row's named gap. Before
    // this, one `duration` drove BOTH directions on every target, so "quick
    // in, slow out" — the common real shape — had no vocabulary at all.
    //
    // The discriminator is two boxes with OPPOSITE configs driven by the SAME
    // signal, read at ONE instant: 1000ms into the exit, the slow-leave box
    // (2500ms) is still present while the fast-leave box (200ms) is already
    // gone. A symmetric emit cannot produce opposite outcomes at the same
    // moment whichever duration it picks — which is exactly what the bisect
    // drives, and why this needs two elements rather than one.
    //
    // Enter TIMING is deliberately not asserted: AnimatedVisibility keeps the
    // node in the semantics tree for the whole enter animation, so existence
    // cannot discriminate a 200ms enter from a 2500ms one. Reading alpha off
    // captureToImage could, and is the tracked follow-up; the enter specs are
    // locked at the emit level instead.
    @Test
    fun asymmetricEnterLeaveDrivesEachDirectionIndependently() {
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        composeRule.onNodeWithText("View anim").performClick()
        composeRule.onNodeWithTag("anim-page").assertIsDisplayed()
        composeRule.onNodeWithTag("asym-slow-leave").assertExists()
        composeRule.onNodeWithTag("asym-fast-leave").assertExists()

        composeRule.mainClock.autoAdvance = false
        composeRule.onNodeWithTag("anim-toggle").performClick()
        composeRule.mainClock.advanceTimeBy(1000)

        // One instant, opposite outcomes — this is the whole proof.
        composeRule.onNodeWithTag("asym-slow-leave").assertExists()
        composeRule.onNodeWithTag("asym-fast-leave").assertDoesNotExist()

        composeRule.mainClock.advanceTimeBy(2500)
        composeRule.mainClock.autoAdvance = true
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("asym-slow-leave").assertDoesNotExist()
    }

    // INTERRUPTION — re-showing while a leave is still in flight. Surfaced
    // by the asymmetric arc on iOS, where a second toggle 100ms into a 2500ms
    // removal left every transition child absent from the accessibility tree
    // and it never returned (15s). This asserts the Compose half recovers, so
    // the shared source and the emit are sound and the iOS behaviour is
    // narrowed to SwiftUI transition interruption. Deterministic on the
    // virtual clock: interrupt at +100ms of a 2500ms exit, flip back, and the
    // child must be present once the (200ms) enter completes.
    @Test
    fun reShowingDuringAnInFlightLeaveRecovers() {
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        composeRule.onNodeWithText("View anim").performClick()
        composeRule.onNodeWithTag("anim-page").assertIsDisplayed()
        composeRule.onNodeWithTag("asym-slow-leave").assertExists()

        composeRule.mainClock.autoAdvance = false
        composeRule.onNodeWithTag("anim-toggle").performClick()
        composeRule.mainClock.advanceTimeBy(100)
        composeRule.onNodeWithTag("anim-toggle").performClick()
        composeRule.mainClock.advanceTimeBy(1000)
        composeRule.mainClock.autoAdvance = true
        composeRule.waitForIdle()

        composeRule.onNodeWithTag("asym-slow-leave").assertExists()
    }

    // Platform-APIs row — INBOUND deep links, which had no vocabulary at all
    // (`useLinking()` is outbound-only, so an app could not be opened at a
    // route). Two halves, each tested with the instrument that can actually
    // see it:
    //
    //   ROUTING — the OS must be able to hand this app a `pyreondemo://` URL
    //     at all. Asserted by resolving the real VIEW intent through
    //     PackageManager: if the manifest intent-filter is missing or the
    //     scheme is wrong, nothing resolves and no amount of app code helps.
    //
    //   HANDLING — MainActivity.onNewIntent -> PyreonDeepLink -> the live
    //     router. Delivered through the scenario rather than `am start`,
    //     deliberately: `am start` launches into a NEW task, so the
    //     ActivityScenario's activity is left paused and the harness cannot
    //     tear it down (it fails on "Activity never becomes DESTROYED" with
    //     the assertions already passed — a red that says nothing about the
    //     product). The iOS twin drives the full OS path via Safari, so the
    //     end-to-end hand-off is proven there; this half proves our code.
    //
    // TWO warm links, not one: a listener that fires once and detaches would
    // pass the first assertion and fail the second.
    @Test
    fun deepLinkRoutesToTheAppAndNavigatesTheLiveRouter() {
        val instr = InstrumentationRegistry.getInstrumentation()
        val ctx = instr.targetContext
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()

        // ROUTING — the manifest filter must actually resolve.
        val viewIntent = Intent(Intent.ACTION_VIEW, Uri.parse("pyreondemo://about"))
        val resolved = ctx.packageManager.queryIntentActivities(viewIntent, 0)
        check(resolved.any { it.activityInfo.packageName == ctx.packageName }) {
            "No activity in ${ctx.packageName} resolves pyreondemo:// — the manifest " +
                "intent-filter is missing, so the OS can never deliver a deep link"
        }

        // HANDLING — the store -> live-router chain, driven on the main thread.
        //
        // NOT via activity.onNewIntent: calling it from the test leaves the
        // ActivityScenario unable to destroy its activity at teardown ("never
        // becomes DESTROYED"), which reds the run with every assertion already
        // passed — a failure that says nothing about the product. MainActivity's
        // forwarding is two lines (`PyreonDeepLink.receive(intent.data)`); the
        // OS-to-app hop it sits in is covered by the ROUTING assertion above and
        // end-to-end by the iOS twin, which drives a real Safari hand-off.
        instr.runOnMainSync {
            PyreonDeepLink.receive(Uri.parse("pyreondemo://about"))
        }
        composeRule.waitUntil(timeoutMillis = 20_000) {
            composeRule.onAllNodesWithTag("about-page").fetchSemanticsNodes().isNotEmpty()
        }

        instr.runOnMainSync {
            PyreonDeepLink.receive(Uri.parse("pyreondemo://styles"))
        }
        composeRule.waitUntil(timeoutMillis = 20_000) {
            composeRule.onAllNodesWithTag("styles-page").fetchSemanticsNodes().isNotEmpty()
        }
    }

    // Offline/sync row — the OFFLINE-FIRST half, two independent claims.
    //
    // (1) CONNECTIVITY, as a live FLIP on one device: the radios go down,
    //     useOnline() must report false, and come back up. Asserting only the
    //     online state would pass on a hook hard-wired to `true`; the flip is
    //     what makes it a real read. The radios are restored in a finally so a
    //     failure here cannot leave the emulator offline for every later test.
    //
    // (2) DURABILITY across ACTIVITY RELAUNCH: a record written while offline
    //     survives a recreate() and is re-read from the database by the mount
    //     effect. `recreate()` is the in-process ceiling this repo documents, and
    //     the databases of one process share what they know, so this shows that
    //     the screen reads it again, not that it is on disk. That is
    //     ProcessDeathInstrumentedTest here, and the iOS twin, which kills the
    //     process.
    //
    // The test also exercises the presence check (`if (db.get(...))`) that did
    // not compile on either target until database.get joined
    // SERVICE_METHOD_RETURNS — "State: restored" can only render through it.
    // Background/push — the DELIVERY SEAM device-asserted. The shared
    // PushPage renders `Push: {push.lastNotification?.title ?? 'none'}`; the
    // emit's `rememberPyreonPushNotifications()` registers a NOT_EXPORTED
    // BroadcastReceiver on PYREON_PUSH_ACTION for the composable's lifetime
    // (the prior bare `remember { PyreonPushNotifications() }` was the
    // never-wired class — the page rendered "none" forever, no matter what).
    //
    // The instrumentation shares the app's UID, so its broadcast clears
    // NOT_EXPORTED and travels the real Binder broadcast path into the
    // receiver -> container -> Compose re-render. What this does NOT prove is
    // the FCM transport itself — that needs google-services credentials and
    // stays app-wired (an FCM service forwards onMessageReceived into this
    // same seam). The action string is imported from the RUNTIME's constant,
    // not retyped, so a rename fails this test instead of silently orphaning
    // the seam.
    @Test
    fun pushBroadcastDeliversToPageAndRerenders() {
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        composeRule.onNodeWithText("View push").performClick()
        composeRule.onNodeWithTag("push-page").assertIsDisplayed()
        composeRule.onNodeWithTag("push-title").assertTextEquals("Push: none")

        val ctx = InstrumentationRegistry.getInstrumentation().targetContext
        val intent = Intent(PYREON_PUSH_ACTION)
            .setPackage(ctx.packageName)
            .putExtra("title", "Hello from Pyreon")
            .putExtra("body", "device-proven delivery")
            .putExtra("source", "instrumentation")
        ctx.sendBroadcast(intent)

        composeRule.waitUntil(timeoutMillis = 15_000) {
            composeRule.onAllNodesWithText("Push: Hello from Pyreon")
                .fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithTag("push-title")
            .assertTextEquals("Push: Hello from Pyreon")
        // The data extras walk: non-title/body String extras land in `data`,
        // and the count read proves the notifications list re-rendered too.
        composeRule.onNodeWithTag("push-count").assertTextEquals("Count: 1")
    }

    @Test
    fun offlineFirstWritesSurviveAndConnectivityIsReported() {
        val instr = InstrumentationRegistry.getInstrumentation()
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        composeRule.onNodeWithText("View offline").performClick()
        composeRule.onNodeWithTag("offline-page").assertIsDisplayed()

        // Start from a known-empty store so the counts below are unambiguous.
        composeRule.onNodeWithTag("clear-note").performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("note-count").assertTextEquals("Notes: 0")

        // FORENSIC PROBE — a second NetworkCallback with the hook's exact
        // request shape, registered pre-toggle from the SAME process, so a
        // residual failure can say whether the callback CHANNEL was silent
        // (two CI captures on 2026-08-04 showed poll-reads offline while no
        // callback arrived for 45+ seconds — the reason the hook now carries
        // a reconciliation floor) or delivered events the hook then ignored.
        // Report-only: nothing asserts on it.
        val probeStart = android.os.SystemClock.elapsedRealtime()
        val probeEvents = java.util.Collections.synchronizedList(mutableListOf<String>())
        fun stamp(e: String) {
            probeEvents.add("$e@+${android.os.SystemClock.elapsedRealtime() - probeStart}ms")
        }
        val probeCm = instr.targetContext.applicationContext
            .getSystemService(android.content.Context.CONNECTIVITY_SERVICE)
            as? android.net.ConnectivityManager
        val probe = object : android.net.ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: android.net.Network) = stamp("onAvailable")
            override fun onLost(network: android.net.Network) = stamp("onLost")
            override fun onCapabilitiesChanged(
                network: android.net.Network,
                capabilities: android.net.NetworkCapabilities,
            ) = stamp(
                if (capabilities.hasCapability(
                        android.net.NetworkCapabilities.NET_CAPABILITY_VALIDATED,
                    )
                ) {
                    "onCaps(validated)"
                } else {
                    "onCaps(unvalidated)"
                },
            )
        }
        runCatching {
            probeCm?.registerNetworkCallback(
                android.net.NetworkRequest.Builder()
                    .addCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    .build(),
                probe,
            )
        }

        try {
            shell(instr, "svc wifi disable")
            shell(instr, "svc data disable")
            // Emulators frequently keep a virtual network up through
            // `svc wifi/data disable`; airplane mode is the switch that
            // actually drops it. Both are applied so a device where either
            // works behaves the same.
            shell(instr, "settings put global airplane_mode_on 1")
            shell(instr, "am broadcast -a android.intent.action.AIRPLANE_MODE --ez state true")

            // PRECONDITION, not an assertion. Give the platform a moment, then
            // ask ConnectivityManager — the same authority useOnline reads —
            // whether the device is ACTUALLY offline. Some emulator images
            // simply refuse: captured 2026-08-04, `airplane_mode_on=1` and
            // `wifi_on=0` while ConnectivityManager still reported
            // activeNetwork=109 validated=true, with onAvailable firing again
            // 45s later.
            //
            // SKIP rather than fail. A test that cannot create the condition it
            // exists to test has proven nothing, and failing here blames
            // `useOnline` for the emulator's behaviour — which is exactly what
            // this test did for weeks, reading as a ~25% flake and then, once
            // the diagnostic got more confident, as a phantom PRODUCT BUG.
            // Passing would be worse still: it would claim proof it does not
            // have. Skipping is the only honest third answer.
            var offline = false
            for (attempt in 1..10) {
                if (!connectivityManagerSaysOnline()) { offline = true; break }
                Thread.sleep(1_000)
            }
            org.junit.Assume.assumeTrue(
                "SKIPPED — this emulator will not go offline. ConnectivityManager " +
                    "still reports a VALIDATED active network after airplane mode + " +
                    "wifi/data disable (${deviceNetworkState(instr)}). The offline " +
                    "path is therefore UNVERIFIED on this device, not broken: " +
                    "useOnline reads the same source and is correct to report online. " +
                    "Run this on a device/image where airplane mode really drops the " +
                    "network to get actual coverage.",
                offline,
            )

            try {
                composeRule.waitUntil(timeoutMillis = 30_000) {
                    composeRule
                        .onAllNodesWithText("Online: false")
                        .fetchSemanticsNodes()
                        .isNotEmpty()
                }
            } catch (e: Throwable) {
                // A bare "condition not satisfied after 30000 ms" says nothing
                // about WHICH half failed: the radios may still be up, or
                // useOnline() may not be tracking them. Print what the app
                // actually rendered so the next CI-only failure is diagnosable
                // rather than another round of guessing.
                val shown = composeRule.onAllNodesWithText("Online: true")
                    .fetchSemanticsNodes().size
                // GRACE WINDOW. The three-way verdict below needs it.
                //
                // The first version of this message offered only two outcomes —
                // device-offline means a product bug, device-online means the
                // test is wrong. That is a false dichotomy, and it misfired on
                // #2480 (2026-08-04): it reported "product bug" while the same
                // suite passed 8/8 on other branches minutes earlier. The case
                // it could not express is the real one — ConnectivityManager's
                // callback is CORRECT but had not been delivered yet on a
                // loaded runner, i.e. "not yet", not "never".
                //
                // So re-check after a further grace period and report which of
                // the THREE it was. A diagnostic that collapses a timing
                // outcome into a correctness verdict sends the next reader
                // hunting a bug that is not there.
                Thread.sleep(GRACE_MS)
                val settled = composeRule.onAllNodesWithText("Online: false")
                    .fetchSemanticsNodes().isNotEmpty()
                // ORDER MATTERS. The "did the device actually go offline?"
                // question is asked FIRST and against ConnectivityManager —
                // the same authority `useOnline` reads. The previous version
                // asked `wifi_on=0` (a settings value) and therefore announced
                // a PRODUCT bug on an emulator that had simply refused to drop
                // its network: captured 2026-08-04, settings said offline while
                // ConnectivityManager reported activeNetwork=109 validated=true
                // at the same instant. A test that cannot establish its own
                // precondition must say INCONCLUSIVE, never blame the code.
                val verdict = when {
                    connectivityManagerSaysOnline() ->
                        "INCONCLUSIVE — the device never actually went offline. " +
                            "ConnectivityManager (the same source useOnline reads) " +
                            "still reports a VALIDATED active network, whatever the " +
                            "airplane_mode_on / wifi_on settings say. This emulator " +
                            "image does not reliably drop the network for airplane " +
                            "mode, so the precondition failed — useOnline is NOT " +
                            "implicated and there is nothing here to fix in it."
                    settled ->
                        "SLOW, NOT BROKEN: the hook DID report offline during a " +
                            "further ${GRACE_MS}ms. The callback works; the 30s " +
                            "budget is too tight for this runner. Raise the " +
                            "budget — do NOT go looking for a product bug."
                    else ->
                        "the device is genuinely offline BY CONNECTIVITYMANAGER and " +
                            "the hook still has not observed it after 30s + " +
                            "${GRACE_MS}ms — this one IS a product bug in useOnline."
                }
                throw AssertionError(
                    "useOnline() never reported false within 30s. " +
                        "App still showing \"Online: true\" on $shown node(s). " +
                        "DEVICE says: ${deviceNetworkState(instr)}. " +
                        "CALLBACK PROBE (hook-shaped request, registered pre-toggle, " +
                        "same process) received: ${probeEvents.toList()}. " +
                        "VERDICT: $verdict",
                    e,
                )
            }

            // Written with no network at all — the whole point of offline-first.
            composeRule.onNodeWithTag("write-note").performClick()
            composeRule.waitForIdle()
            composeRule.onNodeWithTag("note-count").assertTextEquals("Notes: 1")
        } finally {
            runCatching { probeCm?.unregisterNetworkCallback(probe) }
            shell(instr, "settings put global airplane_mode_on 0")
            shell(instr, "am broadcast -a android.intent.action.AIRPLANE_MODE --ez state false")
            shell(instr, "svc wifi enable")
            shell(instr, "svc data enable")
        }

        // Connectivity comes BACK — proves the read tracks the device rather
        // than latching on the first value it saw.
        composeRule.waitUntil(timeoutMillis = 60_000) {
            composeRule.onAllNodesWithText("Online: true").fetchSemanticsNodes().isNotEmpty()
        }

        // Durability: a fresh composition re-reads the record from the store.
        composeRule.activityRule.scenario.recreate()
        composeRule.waitForIdle()
        composeRule.onNodeWithText("View offline").performClick()
        composeRule.onNodeWithTag("offline-page").assertIsDisplayed()
        composeRule.onNodeWithTag("note-count").assertTextEquals("Notes: 1")
        // Only reachable through the `if (db.get(...))` presence check.
        composeRule.onNodeWithTag("note-state").assertTextEquals("State: restored")

        composeRule.onNodeWithTag("clear-note").performClick()
        composeRule.waitForIdle()
    }

    // Adaptive row — RESPONSIVE PROP VALUES follow the size class, proven
    // as a live FLIP on ONE device: the A→B gap is measured at the phone
    // width (compact → gap token 2 → 8dp), then `wm size` resizes the
    // display to tablet width (screenWidthDp ≥ 600 → regular → gap token
    // 6 → 24dp) and the SAME nodes re-measure — LocalConfiguration drives
    // recomposition, so the flip is the responsive-prop chain end-to-end.
    // Restored in a finally so a failed assertion can never strand the
    // emulator resized.
    @Test
    fun adaptivePropsFollowSizeClassFlip() {
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        val aC = composeRule.onNodeWithTag("adaptive-a").getUnclippedBoundsInRoot()
        val bC = composeRule.onNodeWithTag("adaptive-b").getUnclippedBoundsInRoot()
        val gapCompact = bC.top - aC.bottom
        check(gapCompact > 5.dp && gapCompact < 12.dp) {
            "compact gap is $gapCompact, expected the compact token (2 → 8dp)"
        }

        val instr = InstrumentationRegistry.getInstrumentation()
        try {
            shell(instr, "wm size 1600x2560")
            composeRule.waitUntil(timeoutMillis = 10_000) {
                val a = composeRule.onNodeWithTag("adaptive-a").getUnclippedBoundsInRoot()
                val b = composeRule.onNodeWithTag("adaptive-b").getUnclippedBoundsInRoot()
                (b.top - a.bottom) > 20.dp
            }
            val aR = composeRule.onNodeWithTag("adaptive-a").getUnclippedBoundsInRoot()
            val bR = composeRule.onNodeWithTag("adaptive-b").getUnclippedBoundsInRoot()
            val gapRegular = bR.top - aR.bottom
            check(gapRegular > 20.dp && gapRegular < 28.dp) {
                "regular gap is $gapRegular, expected the regular token (6 → 24dp)"
            }
        } finally {
            shell(instr, "wm size reset")
        }
    }

    // Styling row — defineTheme tokens + styled(Prim) device-proven by
    // GEOMETRY (the iOS half's mirror): children of the two token-padded
    // cards differ in left offset by exactly xl−sm = 40−8 = 32dp. Child-vs-
    // child keeps it independent of container-bound semantics; unclipped
    // bounds are pure layout coordinates.
    @Test
    fun themeTokenPaddingDrivesLayout() {
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        composeRule.onNodeWithText("View styles").performClick()
        composeRule.onNodeWithTag("styles-page").assertIsDisplayed()

        val sm = composeRule.onNodeWithTag("card-sm-child").getUnclippedBoundsInRoot()
        val xl = composeRule.onNodeWithTag("card-xl-child").getUnclippedBoundsInRoot()
        val delta = xl.left - sm.left
        check(delta > 28.dp && delta < 36.dp) {
            "token padding delta is $delta, expected xl−sm = 40−8 = 32dp — " +
                "the defineTheme literals did not drive the styled() layout"
        }
    }

    // Networking row — useWebSocket device-proven on Android: the same echo
    // round trip as the iOS half, through the REAL OkHttp transport. Needs
    // `adb reverse tcp:8790 tcp:8790` so the DEVICE's localhost reaches the
    // host's echo server (the emulator's own loopback is not the host's) —
    // the shared-source URL stays one literal for all three targets. The
    // echo is the load-bearing assertion (a dead server renders no echo);
    // the connect gate additionally proves OkHttp's onOpen fired
    // (Kotlin's isConnected flips in the real handshake callback).
    @Test
    fun webSocketEchoRoundTripsOnDevice() {
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        composeRule.onNodeWithText("View user 42").performClick()
        composeRule.onNodeWithTag("user-page").assertIsDisplayed()

        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("WS: open").fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithTag("ws-send").performClick()
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule
                .onAllNodesWithText("Echo: echo:ping-42")
                .fetchSemanticsNodes()
                .isNotEmpty()
        }
        composeRule.onNodeWithTag("ws-last").assertTextEquals("Echo: echo:ping-42")
    }

    // Networking row — HTTP VERBS device-proven on Android, through the real
    // OkHttp executor this arc had to write (`PyreonHttp` shipped with an
    // executor INTERFACE and a comment calling the implementation a
    // "Phase-2+ follow-up"; nothing implemented it, and separately nothing in
    // the compiler lowered to it, so the whole HTTP layer was unreachable).
    //
    // The assertion is on what the SERVER SAW: `/echo` reflects the request,
    // so a POST that silently degraded to a GET — what every version before
    // this emitted, since the parser never read useFetch's second argument —
    // renders "Method: GET" and fails here instead of passing quietly.
    //
    // Needs `adb reverse tcp:8790 tcp:8790` like the websocket test above.
    @Test
    fun httpVerbAndBodyReachTheWire() {
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        composeRule.onNodeWithText("View http").performClick()
        composeRule.onNodeWithTag("http-page").assertIsDisplayed()

        // The verb the server actually received.
        //
        // Wrapped so the failure REPORTS the live state. A bare waitUntil
        // raises `ComposeTimeoutException: Condition still not satisfied
        // after 15000 ms`, which says nothing about WHICH half failed — the
        // request never left the device, the executor was not installed, the
        // server was unreachable, or the verb degraded. That is the same
        // silent-timeout mistake the offline test was just fixed for; a
        // device-only failure's message IS the artifact.
        try {
            composeRule.waitUntil(timeoutMillis = 15_000) {
                composeRule.onAllNodesWithText("Method: POST").fetchSemanticsNodes().isNotEmpty()
            }
        } catch (e: Throwable) {
            // Probe for the strings the page CAN render rather than reading a
            // node's text: `SemanticsConfiguration` text access differs across
            // Compose versions, and a diagnostic that fails to COMPILE is
            // worse than none. Presence checks work on every version.
            fun shows(t: String) =
                composeRule.onAllNodesWithText(t, substring = true)
                    .fetchSemanticsNodes().isNotEmpty()
            val method = listOf("Method: GET", "Method: POST", "Method: none")
                .firstOrNull { shows(it) } ?: "Method: <absent>"
            val id = if (shows("Id: none")) "Id: none" else "Id: <set>"
            val bad = if (shows("Bad: rejected")) "Bad: rejected" else "Bad: no"
            throw AssertionError(
                "the server did not report a POST within 15s. LIVE STATE: " +
                    "$method / $id / $bad. " +
                    "\"Id: none\" means the request never SUCCEEDED, which has " +
                    "THREE causes and the first version of this message only " +
                    "listed two — costing real time when the answer was the " +
                    "third: (1) no executor resolved — this app installs none on purpose, so the request rides the generated `fallback = PyreonHttpOkHttp`; if that is missing from the emit, PyreonHttp.send throws NoExecutor, " +
                    "(2) the fixture unreachable (is `adb reverse " +
                    "tcp:8790 tcp:8790` set and the server up?), or (3) the " +
                    "response arrived 200 and the DECODE threw — " +
                    "kotlinx's default Json rejects a key the type does not " +
                    "declare, where Swift's JSONDecoder ignores it (that is " +
                    "what PyreonFetchJson exists to fix). Rule out (2) by " +
                    "running webSocketEchoRoundTripsOnDevice, which uses the " +
                    "same port and forwarding. \"Method: GET\" means the " +
                    "request arrived but the VERB degraded.",
                e,
            )
        }
        // ...and the body. Separate assertion: a fix that carried the verb but
        // dropped the payload would satisfy the check above on its own.
        composeRule
            .onNodeWithTag("http-body")
            .assertTextEquals("Body: {\"name\":\"pyreon\"}")
        // ...and a header whose VALUE is built at runtime (a signal-backed
        // Bearer token). A literal-only lowering would drop it, and the server
        // would echo an empty authorization.
        composeRule
            .onNodeWithTag("http-auth")
            .assertTextEquals("Auth: Bearer tok-42")
        // A non-2xx must REJECT rather than reach the decoder.
        composeRule.waitUntil(timeoutMillis = 15_000) {
            composeRule.onAllNodesWithText("Bad: rejected").fetchSemanticsNodes().isNotEmpty()
        }
    }

    @Test
    fun navigatesToUserDetailWithParam() {
        // Tap "View user 42" → assert user-page renders + the
        // `:id` dynamic segment populates useParams() so the
        // `Profile for user ${params.id}` text appears with id=42.
        composeRule
            .onNodeWithTag("home-page")
            .assertIsDisplayed()

        composeRule
            .onNodeWithText("View user 42")
            .performClick()

        composeRule
            .onNodeWithTag("user-page")
            .assertIsDisplayed()

        // The interpolated text proves useParams() resolved id="42"
        // from the route segment. PMTC emits the JSX
        // `<Text>Profile for user {params.id}</Text>` as
        // `Text(text = "Profile for user ${params.id}")`.
        composeRule
            .onNodeWithText("Profile for user 42")
            .assertIsDisplayed()
    }

    // Gestures row — the swipe vocabulary, injected as REAL Compose touch
    // gestures (performTouchInput drives the pointer-input pipeline the
    // emitted detectHorizontalDragGestures listens on). Three-way
    // separable like the iOS twin: 'left'/'right' proves the detector +
    // threshold sign; 'tap' after a swipe would mean the drag fell
    // through to .clickable (coexistence failure); the final click must
    // still read 'tap' — the direction-locked detector must not claim taps.
    @Test
    fun swipeGesturesFireDirectionalHandlers() {
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        composeRule.onNodeWithText("View motion").performClick()
        composeRule.onNodeWithTag("motion-page").assertIsDisplayed()
        composeRule.onNodeWithTag("swipe-status").assertTextEquals("Swiped: none")

        composeRule.onNodeWithTag("swipe-zone").performTouchInput { swipeLeft() }
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("Swiped: left").fetchSemanticsNodes().isNotEmpty()
        }

        composeRule.onNodeWithTag("swipe-zone").performTouchInput { swipeRight() }
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("Swiped: right").fetchSemanticsNodes().isNotEmpty()
        }

        composeRule.onNodeWithTag("swipe-zone").performClick()
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("Swiped: tap").fetchSemanticsNodes().isNotEmpty()
        }
    }

    // Continuous gestures — <Gesture onPan onPinch>, injected as REAL Compose
    // touch input (performTouchInput drives the pointer pipeline the runtime's
    // awaitEachGesture loop reads). The verdict is written on the 'end' phase,
    // so 'right' / 'in' prove start→change→end arrived with the right sign.
    @Test
    fun continuousGesturesReportPanAndPinch() {
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        composeRule.onNodeWithText("View motion").performClick()
        composeRule.onNodeWithTag("pan-status").assertTextEquals("Pan: none")
        // The vector <Canvas> inside the region renders its CanvasText label.
        composeRule.onNodeWithTag("plan-canvas").assertIsDisplayed()
        composeRule.onNodeWithText("Drag or pinch here").assertExists()

        composeRule.onNodeWithTag("gesture-zone").performTouchInput { swipeRight() }
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("Pan: right").fetchSemanticsNodes().isNotEmpty()
        }

        composeRule.onNodeWithTag("gesture-zone").performTouchInput {
            pinch(
                start0 = center - Offset(20f, 0f),
                end0 = center - Offset(width * 0.4f, 0f),
                start1 = center + Offset(20f, 0f),
                end1 = center + Offset(width * 0.4f, 0f),
            )
        }
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("Pinch: in").fetchSemanticsNodes().isNotEmpty()
        }
    }

    // Lists-at-scale row — the Android half. Same creation + laziness
    // claims as the iOS twin, PLUS the deep jump: performScrollToNode
    // drives the LazyColumn's scroll semantics all the way to Row 9999 —
    // reachable only if virtualization composes rows on demand the whole
    // way down (an eager Column would have crashed at creation; a broken
    // key/order would surface as a missing node).
    @Test
    fun tenThousandRowListIsLazyAndDeepRowReachable() {
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        composeRule.onNodeWithText("View big list").performClick()
        composeRule.onNodeWithTag("biglist-page").assertIsDisplayed()
        composeRule.onNodeWithText("Row 0").assertExists()
        check(
            composeRule.onAllNodesWithText("Row 9999").fetchSemanticsNodes().isEmpty()
        ) { "Row 9999 is composed at launch — the list is EAGER, not lazy" }

        // Reachability WITHOUT performScrollToNode. That API drives synchronous
        // scroll-and-remeasure from the INSTRUMENTATION thread, and on a
        // 10k-row LazyColumn it raced the main thread's own prefetcher
        // (AndroidPrefetchScheduler premeasure) into
        // "Detected multithreaded access to SnapshotStateObserver" — an
        // app-process CRASH, three times on CI (runs 30955095609,
        // 30992-era ×2; the stack is entirely inside Compose's prefetcher, no
        // Pyreon frame). Not locally reproducible — load-dependent, so per the
        // cross-tab precedent the structural argument is the fix's proof:
        // injected swipe FLINGS are processed by the main thread like real
        // input, and the waitForIdle() between chunks drains pending prefetch
        // work before the next gesture, so the test thread never measures
        // while the prefetcher holds the observer. The laziness claim above
        // and the reachability claim below are unchanged.
        var flings = 0
        while (
            composeRule.onAllNodesWithText("Row 9999").fetchSemanticsNodes().isEmpty() &&
            flings < 400
        ) {
            composeRule.onNode(hasScrollAction()).performTouchInput { swipeUp() }
            composeRule.waitForIdle()
            flings++
        }
        composeRule.onNodeWithText("Row 9999").assertExists()
    }

    // Accessibility row — roles + hidden landing in the REAL semantics
    // (TalkBack) tree, not just the emit:
    //  - heading(): the Heading semantics key is DEFINED on the header text
    //    (the TalkBack rotor grouping signal).
    //  - Role.Button on a PLAIN Text — the discriminating shape: a Button
    //    composable carries the role natively, so only a non-button element
    //    proves the accessibilityRole prop did the work. The same node also
    //    carries the contentDescription from accessibilityLabel.
    //  - accessibilityHidden -> clearAndSetSemantics { }: the decorative
    //    text is ABSENT from the semantics tree by TEXT, with the visible
    //    sibling as the positive control proving the text query works
    //    (an assertion that something is absent proves nothing unless the
    //    same query finds a present sibling).
    // Styling row — @pyreon/coolgrid, which the styling table has listed as
    // supported since it landed but which had never rendered on a device.
    // The 12-column split is ASYMMETRIC (3/9) on purpose: a dropped grid
    // leaves both columns full-width or adjacent, and a defaulted/swapped
    // span puts the boundary at the wrong fraction — neither of which a 6/6
    // split could distinguish from correct.
    @Test
    fun coolgridColumnsTakeTheirDeclaredFractionOfTheRow() {
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        composeRule.onNodeWithText("View styles").performClick()
        composeRule.onNodeWithTag("styles-page").assertIsDisplayed()

        val container = composeRule.onNodeWithTag("grid-container").getUnclippedBoundsInRoot()
        val narrow = composeRule.onNodeWithTag("grid-col-narrow").getUnclippedBoundsInRoot()
        val wide = composeRule.onNodeWithTag("grid-col-wide").getUnclippedBoundsInRoot()

        val total = (container.right - container.left).value
        val narrowFrac = (narrow.right - narrow.left).value / total
        val wideFrac = (wide.right - wide.left).value / total
        // 3/12 and 9/12 of the row, within a tolerance that still rejects
        // every wrong answer this can produce (a dropped span -> ~1.0; the
        // remaining-width bug -> 0.5625 for the wide column).
        check(narrowFrac > 0.20f && narrowFrac < 0.30f) {
            "narrow column is ${narrowFrac} of the row, expected ~0.25 " +
                "(col ${narrow.right - narrow.left}, row ${container.right - container.left})"
        }
        check(wideFrac > 0.70f && wideFrac < 0.80f) {
            "wide column is ${wideFrac} of the row, expected ~0.75 " +
                "(col ${wide.right - wide.left}, row ${container.right - container.left})"
        }
    }

    // Styling row — @pyreon/elements' Element, the other named gap with no
    // native example. `padding={4}` is scale step 4 -> 16dp, so the box must
    // be its child's height plus 32dp (16 top + 16 bottom). Reading the
    // DELTA rather than an absolute makes the assertion independent of the
    // font metrics that decide the child's own height.
    @Test
    fun elementPaddingConsumesRealLayoutSpace() {
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        composeRule.onNodeWithText("View styles").performClick()
        composeRule.onNodeWithTag("styles-page").assertIsDisplayed()

        // Measured as the OFFSET from the marker above, not as the tagged
        // box's own bounds: Compose applies `padding` BEFORE `testTag` in the
        // emitted chain, so the semantics node reports the already-padded
        // INNER area and box-minus-child reads 0 whether or not the padding
        // exists. (That ordering also shrinks an element's a11y touch target
        // to exclude its padding — a small real defect, recorded here rather
        // than churned in this pass because reordering the shared modifier
        // builder touches every emitted node.) The sibling token-padding
        // test measures child offsets for exactly this reason.
        val marker = composeRule.onNodeWithTag("element-marker").getUnclippedBoundsInRoot()
        val child = composeRule.onNodeWithTag("element-child").getUnclippedBoundsInRoot()
        val gap = (child.top - marker.bottom).value
        // Stack gap={3} = 12dp, plus Element padding={4} = 16dp -> ~28.
        // Padding dropped would leave the bare 12.
        check(gap > 24f && gap < 32f) {
            "marker->child offset is ${gap}dp, expected ~28 (12dp stack gap + 16dp " +
                "Element padding) — a bare ~12 means the padding never reached layout"
        }
    }

    @Test
    fun a11yRolesAndHiddenLandInSemanticsTree() {
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        composeRule.onNodeWithText("View a11y").performClick()
        composeRule.onNodeWithTag("a11y-page").assertIsDisplayed()

        composeRule.onNodeWithTag("a11y-header")
            .assert(SemanticsMatcher.keyIsDefined(SemanticsProperties.Heading))

        composeRule.onNodeWithTag("a11y-fake-button")
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Button))
        composeRule.onNodeWithTag("a11y-fake-button")
            .assert(
                SemanticsMatcher.expectValue(
                    SemanticsProperties.ContentDescription, listOf("Add item"),
                ),
            )

        composeRule.onNodeWithText("plain sibling").assertExists()
        composeRule.onNodeWithText("decorative-glyphs").assertDoesNotExist()
    }
    // Media row — a REMOTE image through the real network stack (Coil
    // AsyncImage <- adb-reversed localhost fixture serving a solid-RED
    // PNG). captureToImage reads the node's RENDERED pixels, so the
    // assertion can only pass if the bytes were fetched over HTTP,
    // decoded by Coil, and drawn — a placeholder, a missing coil-compose
    // artifact, or a dead fixture server all read as not-red.
    @Test
    fun remoteImageRendersFetchedPixels() {
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        composeRule.onNodeWithText("View media").performClick()
        composeRule.onNodeWithTag("media-page").assertIsDisplayed()
        composeRule.onNodeWithTag("remote-dot").assertExists()

        composeRule.waitUntil(timeoutMillis = 20_000) {
            try {
                val bmp = composeRule.onNodeWithTag("remote-dot")
                    .captureToImage().asAndroidBitmap()
                val p = bmp.getPixel(bmp.width / 2, bmp.height / 2)
                android.graphics.Color.red(p) > 200 &&
                    android.graphics.Color.green(p) < 80 &&
                    android.graphics.Color.blue(p) < 80
            } catch (_: Throwable) {
                false
            }
        }
    }

    // Media — Image `fit` GEOMETRY. The square red fixture goes into two
    // frames twice as wide as they are tall. `contain` (ContentScale.Fit)
    // keeps the whole square, so the left tenth of the frame is empty;
    // `cover` (ContentScale.Crop) fills the frame, so the same spot is red.
    // A `fit` that mapped to the wrong scale, or to none, swaps or equalises
    // the two readings.
    @Test
    fun imageFitGeometryFollowsTheProp() {
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        composeRule.onNodeWithText("View media").performClick()
        composeRule.onNodeWithTag("media-page").assertIsDisplayed()

        fun isRedAt(tag: String, xFraction: Float): Boolean = try {
            val bmp = composeRule.onNodeWithTag(tag).captureToImage().asAndroidBitmap()
            val p = bmp.getPixel((bmp.width * xFraction).toInt(), bmp.height / 2)
            android.graphics.Color.red(p) > 200 &&
                android.graphics.Color.green(p) < 80 &&
                android.graphics.Color.blue(p) < 80
        } catch (_: Throwable) {
            false
        }

        // Both images have loaded once their centres are red.
        composeRule.waitUntil(timeoutMillis = 20_000) {
            isRedAt("fit-contain", 0.5f) && isRedAt("fit-cover", 0.5f)
        }
        org.junit.Assert.assertTrue(
            "fit=cover left the edge of its frame empty — the image was not scaled to fill",
            isRedAt("fit-cover", 0.1f),
        )
        org.junit.Assert.assertFalse(
            "fit=contain painted the edge of its frame — the image was cropped or stretched",
            isRedAt("fit-contain", 0.1f),
        )
    }

    // Media — VIDEO playback state through the REAL ExoPlayer pipeline. The
    // media page's <Video> lowers to PyreonVideoPlayer (Media3 ExoPlayer in
    // an AndroidView); autoPlay+muted+loop against the fixture's 1s clip
    // (adb-reversed localhost:8790, same server as the remote-dot test), and
    // the Player.Listener drives the status text. "Video: playing" can only
    // render if the bytes were fetched, buffered, and playback started.
    // Rendered FRAMES are deliberately not asserted: the video draws on a
    // SurfaceView layer captureToImage cannot read (disclosed).
    @Test
    fun videoPlaybackStateReachesUI() {
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        composeRule.onNodeWithText("View media").performClick()
        composeRule.onNodeWithTag("media-page").assertIsDisplayed()

        composeRule.waitUntil(timeoutMillis = 30_000) {
            composeRule.onAllNodesWithText("Video: playing")
                .fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithTag("video-status").assertTextEquals("Video: playing")
    }

    // Media — AUDIO playback state through the real Media3 pipeline. The media
    // page's <Audio> has no view on Android; autoPlay+loop against the
    // fixture's clip (adb-reversed localhost:8790) and its onStatusChange
    // drives the status text. "Audio: playing" can only render if the clip
    // was fetched and playback started; a dead server, a dropped emit or a
    // player that never starts leaves the text at "Audio: waiting".
    @Test
    fun audioPlaybackStateReachesUI() {
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        composeRule.onNodeWithText("View media").performClick()
        composeRule.onNodeWithTag("media-page").assertIsDisplayed()

        composeRule.waitUntil(timeoutMillis = 30_000) {
            composeRule.onAllNodesWithText("Audio: playing")
                .fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithTag("audio-status").assertTextEquals("Audio: playing")
    }

    // A global beforeEach guard written INLINE (`(to) => to.path !== GUARDED_PATH`) blocks navigation in the real
    // native router — including a deep link, which goes through the same guard chain. Before, an inline guard was
    // dropped with a warning, so the route was reachable on Android. An allowed deep link afterwards proves the guard
    // blocks only its path, and that the blocked one was processed (links are handled in order).
    @Test
    fun inlineBeforeEachGuardBlocksNavigation() {
        val instr = InstrumentationRegistry.getInstrumentation()
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        instr.runOnMainSync {
            com.pyreon.router.PyreonDeepLink.receive(Uri.parse("pyreondemo://guarded"))
        }
        instr.runOnMainSync {
            com.pyreon.router.PyreonDeepLink.receive(Uri.parse("pyreondemo://loaded"))
        }
        composeRule.waitUntil(timeoutMillis = 15_000) {
            composeRule.onAllNodesWithTag("loaded-page").fetchSemanticsNodes().isNotEmpty()
        }
        org.junit.Assert.assertTrue(
            "the beforeEach guard did not block /guarded",
            composeRule.onAllNodesWithTag("guarded-page").fetchSemanticsNodes().isEmpty(),
        )
    }

    // Route loader data, read through its accessor. The page's fields come
    // from `const data = useLoaderData<Loaded>()` read as `data().title`,
    // which lowers to `val data = … ?: return`, so the composable (and its
    // onMount LaunchedEffect) runs only once the loader's data exists — the web's order. Reached via
    // the deep-link seam, like the lifecycle page, to spend no fold budget.
    @Test
    fun routeLoaderDataIsReadAndReadyBeforeMount() {
        val instr = InstrumentationRegistry.getInstrumentation()
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        instr.runOnMainSync {
            com.pyreon.router.PyreonDeepLink.receive(Uri.parse("pyreondemo://loaded"))
        }
        composeRule.waitUntil(timeoutMillis = 15_000) {
            composeRule.onAllNodesWithTag("loaded-page").fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithTag("loaded-title").assertTextEquals("Title: Loaded title")
        composeRule.onNodeWithTag("loaded-views").assertTextEquals("Views: 42")
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("Mounted with: Loaded title").fetchSemanticsNodes().isNotEmpty()
        }
    }

    // Error handling — `throw` and `try`/`catch`/`finally` as native Kotlin
    // exceptions. The page catches the error and renders its message;
    // `finally` increments a counter on the success AND the failure path.
    // Reached via the deep-link seam, like the lifecycle page, to spend no
    // fold budget.
    @Test
    fun throwTryCatchFinallyRunOnDevice() {
        val instr = InstrumentationRegistry.getInstrumentation()
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        instr.runOnMainSync {
            com.pyreon.router.PyreonDeepLink.receive(Uri.parse("pyreondemo://errors"))
        }
        composeRule.waitUntil(timeoutMillis = 15_000) {
            composeRule.onAllNodesWithTag("errors-page").fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithTag("err-result").assertTextEquals("Result: none")

        composeRule.onNodeWithText("Parse valid").performClick()
        composeRule.onNodeWithTag("err-result").assertTextEquals("Result: qty 3")
        composeRule.onNodeWithTag("err-finally").assertTextEquals("Finally: 1")

        composeRule.onNodeWithText("Parse empty").performClick()
        composeRule.onNodeWithTag("err-result").assertTextEquals("Result: error: required")
        composeRule.onNodeWithTag("err-finally").assertTextEquals("Finally: 2")

        composeRule.onNodeWithText("Parse negative").performClick()
        composeRule.onNodeWithTag("err-result").assertTextEquals("Result: error: negative: -2")
        composeRule.onNodeWithTag("err-finally").assertTextEquals("Finally: 3")

        // JSON.parse: a typed decode (the unknown `note` key ignored, as on the web) and a malformed input that
        // throws into the page's catch. The page scrolls, and a Compose click does not — scroll to each node first.
        composeRule.onNodeWithTag("err-json").performScrollTo().assertTextEquals("JSON: none")
        composeRule.onNodeWithText("Decode order").performScrollTo().performClick()
        composeRule.onNodeWithTag("err-json").performScrollTo().assertTextEquals("JSON: A1 x2")
        composeRule.onNodeWithText("Decode malformed").performScrollTo().performClick()
        composeRule.onNodeWithTag("err-json").performScrollTo().assertTextEquals("JSON: malformed")
        // A schema's .parse(x): { ok, value } | { ok: false, issues }, never thrown — the issue's path names the field.
        composeRule.onNodeWithTag("err-schema").performScrollTo().assertTextEquals("Schema: none")
        composeRule.onNodeWithText("Check order").performScrollTo().performClick()
        composeRule.onNodeWithTag("err-schema").performScrollTo().assertTextEquals("Schema: ok B7")
        composeRule.onNodeWithText("Check empty SKU").performScrollTo().performClick()
        composeRule.onNodeWithTag("err-schema").performScrollTo()
            .assertTextEquals("Schema: rejected sku")
    }

    // Platform APIs — app LIFECYCLE through the REAL Activity lifecycle. The
    // lifecycle page renders the STICKY wasBackgrounded flag;
    // rememberPyreonAppState() observes the hosting Activity via a
    // LifecycleEventObserver (ON_STOP → "background"). Driving the activity
    // to CREATED (stopped) and back to RESUMED must flip the flag "false" →
    // "true" — an end-state the pre-fix bare `remember { PyreonAppState() }`
    // (the never-wired class) can never reach.
    @Test
    fun appLifecycleBackgroundingSetsStickyFlag() {
        val instr = InstrumentationRegistry.getInstrumentation()
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        // Navigate via the deep-link seam, NOT the home button: the button
        // sits LAST in a non-scrollable column and the emulator's fold falls
        // right before it (clicking a below-fold node is a silent no-op tap —
        // exactly how "View http" failed when the lifecycle button displaced
        // it). The deep-link path is itself device-proven by
        // deepLinkRoutesToTheAppAndNavigatesTheLiveRouter above.
        instr.runOnMainSync {
            com.pyreon.router.PyreonDeepLink.receive(Uri.parse("pyreondemo://lifecycle"))
        }
        composeRule.waitUntil(timeoutMillis = 15_000) {
            composeRule.onAllNodesWithTag("lifecycle-page").fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithTag("bg-flag").assertTextEquals("BG: false")

        composeRule.activityRule.scenario.moveToState(Lifecycle.State.CREATED)
        composeRule.activityRule.scenario.moveToState(Lifecycle.State.RESUMED)

        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("BG: true").fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithTag("phase-text").assertTextEquals("Phase: active")
    }

    // Styling — `@pyreon/attrs` default props reaching real layout. The card's
    // `gap: 5` (→ 20dp) comes ONLY from the attrs chain: the use site passes
    // padding, not gap. A dropped chain falls back to the page's 12dp gap.
    @Test
    fun attrsDefaultPropsReachLayout() {
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        composeRule.onNodeWithText("View styles").performClick()
        composeRule.onNodeWithTag("styles-page").assertIsDisplayed()

        val a = composeRule.onNodeWithTag("attrs-a").getUnclippedBoundsInRoot()
        val b = composeRule.onNodeWithTag("attrs-b").getUnclippedBoundsInRoot()
        val gap = b.top.value - a.bottom.value
        require(gap > 16f && gap < 24f) {
            "attrs children are ${gap}dp apart; expected ~20 (the gap:5 DEFAULT). " +
                "~12 means the attrs chain was dropped and the page gap applied"
        }
    }

    // Styling row — TYPOGRAPHY tokens by geometry + COLOUR token by RENDERED
    // PIXEL. The two "Aa" lines take fontSize from different token leaves
    // (body=16, display=34 — both absent from the compiler's DEFAULT scale, so
    // the rendered sizes can only be the app's declaration surviving
    // parse→merge→resolve; the collectTheme hand-enumeration dropped exactly
    // these). The height ratio pins both values; a dropped/defaulted token
    // collapses it to ~1.0.
    //
    // The chip closes the row's oldest honesty hole — "a token resolving to
    // the wrong colour compiles perfectly" — with the Media row's instrument:
    // captureToImage reads the RENDERED pixel, so #ff3b30 (r255 g59 b48) at
    // the chip's centre can only mean the colour token reached the drawn
    // background. (iOS cannot read pixels; its twin asserts existence and the
    // screenshot-diff instrument stays the tracked follow-up.)
    @Test
    fun typographyAndColourTokensReachRenderedOutput() {
        composeRule.onNodeWithTag("home-page").assertIsDisplayed()
        composeRule.onNodeWithText("View styles").performClick()
        composeRule.onNodeWithTag("styles-page").assertIsDisplayed()

        val bodyBounds = composeRule.onNodeWithTag("typo-body").getUnclippedBoundsInRoot()
        val displayBounds = composeRule.onNodeWithTag("typo-display").getUnclippedBoundsInRoot()
        val bodyH = bodyBounds.bottom.value - bodyBounds.top.value
        val displayH = displayBounds.bottom.value - displayBounds.top.value
        require(bodyH > 0f) { "body glyph box has no height" }
        val ratio = displayH / bodyH
        require(ratio > 1.6f) {
            "display/body glyph-height ratio is $ratio ($displayH/$bodyH)dp; " +
                "expected ~2.1 (34/16) — the fontSize tokens never reached the rendered font"
        }

        val bmp = composeRule.onNodeWithTag("accent-chip")
            .captureToImage().asAndroidBitmap()
        val p = bmp.getPixel(bmp.width / 2, bmp.height / 4)
        val r = android.graphics.Color.red(p)
        val g = android.graphics.Color.green(p)
        val b = android.graphics.Color.blue(p)
        require(r > 200 && g in 20..110 && b in 10..100) {
            "accent-chip centre pixel is rgb($r,$g,$b); expected ~#ff3b30 — " +
                "the colour token never reached the drawn background"
        }
    }

    /**
     * Run a shell command through UiAutomation and WAIT for it to finish.
     *
     * `executeShellCommand` returns a descriptor wired to the command's stdout
     * and the command runs asynchronously; closing that descriptor immediately
     * can tear the pipe down before the command has applied its effect. The
     * radios then stay up and the connectivity assertion below times out with
     * no indication of why. Reading to EOF is what makes it synchronous.
     */
    /**
     * Extra time the offline assertion allows before deciding WHY it failed.
     *
     * Not a retry of the assertion — the test still fails. It only separates
     * "the callback is slow on this runner" from "the hook never observes the
     * change", which the first version of that message could not express and
     * therefore got wrong.
     */
    private val GRACE_MS = 15_000L

    private fun shell(instr: android.app.Instrumentation, cmd: String): String =
        ParcelFileDescriptor.AutoCloseInputStream(
            instr.uiAutomation.executeShellCommand(cmd),
        ).use { String(it.readBytes()) }

    /**
     * What the DEVICE thinks its connectivity is, independent of the app.
     *
     * Without this the failure cannot distinguish "the radios never went down"
     * from "they went down and useOnline() did not observe it" -- the first
     * version of this diagnostic reported only what the app rendered, which is
     * the same string in both cases.
     */
    /**
     * Is the device online ACCORDING TO THE SAME AUTHORITY THE HOOK USES?
     *
     * This is the load-bearing half, and getting it from the wrong source is
     * what made this test capable of a false accusation. The previous version
     * read `settings get global wifi_on/airplane_mode_on` plus a
     * `dumpsys connectivity` grep, and reported "device is OFFLINE" — while
     * ConnectivityManager, which is what `useOnline` actually reads, still had
     * `activeNetwork=109 validated=true` at the same instant (captured
     * 2026-08-04 12:16:28). On this emulator, airplane mode does NOT reliably
     * tear the network down: `onLost` fires, the aggregate is still validated,
     * and `onAvailable` fires again 45s later.
     *
     * So the settings/dumpsys view and the ConnectivityManager view disagree,
     * and only the latter is the contract `useOnline` is written against.
     * Asserting against the former turned "this emulator will not go offline"
     * into "this is a PRODUCT bug in useOnline", which is worse than a bare
     * timeout — it sends the next reader to fix code that is behaving
     * correctly.
     */
    private fun connectivityManagerSaysOnline(): Boolean {
        val ctx = androidx.test.platform.app.InstrumentationRegistry
            .getInstrumentation().targetContext.applicationContext
        val cm = ctx.getSystemService(android.content.Context.CONNECTIVITY_SERVICE)
            as? android.net.ConnectivityManager ?: return true
        val active = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(active) ?: return false
        return caps.hasCapability(
            android.net.NetworkCapabilities.NET_CAPABILITY_VALIDATED,
        )
    }

    private fun deviceNetworkState(instr: android.app.Instrumentation): String {
        val wifi = shell(instr, "settings get global wifi_on").trim()
        val airplane = shell(instr, "settings get global airplane_mode_on").trim()
        val active = shell(instr, "dumpsys connectivity --short")
            .lineSequence().firstOrNull { it.contains("NetworkAgentInfo") } ?: "<no active network line>"
        return "wifi_on=$wifi airplane_mode_on=$airplane active=${active.trim().take(120)} " +
            "connectivityManagerSaysOnline=${connectivityManagerSaysOnline()}"
    }


    // Navigation row (#3983) — <Tabs> lowers to PyreonTabs (BottomNavigation on
    // a phone-width window), <Split> to PyreonSplit (one pane + BackHandler).
    // The STATE assertions are the load-bearing ones: the draft is typed into
    // the Feed tab and the counter is a `remember` inside a CHILD composable of
    // the Me tab, so a `when (selected)` that recomposed each tab from scratch
    // would bring both back empty / at 0. A hidden tab's subtree is
    // semantics-cleared, which is why its nodes are absent rather than hidden.
    @Test
    fun tabsKeepEachTabsStateAndSplitHonoursSystemBack() {
        composeRule.onNodeWithTag("home-to-navigation").performClick()
        composeRule.onNodeWithTag("nav-feed-title").assertIsDisplayed()
        composeRule.onNodeWithTag("nav-tab-me").assertIsDisplayed()

        composeRule.onNodeWithTag("nav-feed-draft").performTextInput("hello")
        composeRule.onNodeWithTag("nav-feed-echo").assertTextEquals("Draft: hello")

        composeRule.onNodeWithTag("nav-tab-me").performClick()
        composeRule.onNodeWithTag("nav-feed-echo").assertDoesNotExist()
        composeRule.onNodeWithTag("nav-me-tap").performClick()
        composeRule.onNodeWithTag("nav-me-tap").performClick()
        composeRule.onNodeWithTag("nav-me-tap").assert(hasText("Tapped 2"))

        composeRule.onNodeWithTag("nav-tab-feed").performClick()
        composeRule.onNodeWithTag("nav-feed-echo").assertTextEquals("Draft: hello")
        composeRule.onNodeWithTag("nav-tab-me").performClick()
        composeRule.onNodeWithTag("nav-me-tap").assert(hasText("Tapped 2"))

        // <Split> on a compact width: list → detail → system back → list.
        composeRule.onNodeWithTag("nav-tab-mail").performClick()
        composeRule.onNodeWithTag("nav-mail-row-welcome").performClick()
        composeRule.onNodeWithTag("nav-mail-subject").assertTextEquals("Subject: Welcome")
        composeRule.onNodeWithTag("nav-mail-row-invoice").assertDoesNotExist()
        composeRule.runOnUiThread { composeRule.activity.onBackPressedDispatcher.onBackPressed() }
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("nav-mail-row-invoice").assertIsDisplayed()
        composeRule.onNodeWithTag("home-page").assertDoesNotExist()
        composeRule.onNodeWithTag("nav-mail-row-invoice").performClick()
        composeRule.onNodeWithTag("nav-mail-subject").assertTextEquals("Subject: Invoice")
    }

    // Adaptive row, the WIDE half of <Tabs> and <Split>. The test above proves
    // the phone layout; this one resizes the SAME window past the 600dp
    // breakpoint (`wm size`, as adaptivePropsFollowSizeClassFlip does), so
    // LocalConfiguration recomposes and both hosts must switch layout:
    //   <Tabs>  bottom bar (items side by side, below the content) →
    //           navigation rail (items stacked, left of the content);
    //   <Split> one pane → two panes side by side, the detail shown with no
    //           selection, and a row tap updates the detail while the list
    //           stays on screen.
    // Measured by bounds, so a host that ignored the width (or rendered the
    // rail on top of the content) fails on geometry, not on a missing tag.
    // Restored in a finally so a failure cannot strand the emulator resized.
    @Test
    fun tabsBecomeARailAndSplitShowsTwoPanesInAWideWindow() {
        composeRule.onNodeWithTag("home-to-navigation").performClick()
        composeRule.onNodeWithTag("nav-feed-title").assertIsDisplayed()

        // Compact: a bottom bar. Items share a row and sit below the content.
        val feedC = composeRule.onNodeWithTag("nav-tab-feed").getUnclippedBoundsInRoot()
        val meC = composeRule.onNodeWithTag("nav-tab-me").getUnclippedBoundsInRoot()
        val titleC = composeRule.onNodeWithTag("nav-feed-title").getUnclippedBoundsInRoot()
        check(feedC.top == meC.top && meC.left > feedC.right) {
            "compact tabs are not a bottom bar: feed=$feedC me=$meC"
        }
        check(feedC.top > titleC.bottom) { "compact tab bar is not below the content: bar=$feedC title=$titleC" }
        composeRule.onNodeWithTag("nav-tab-mail").performClick()
        composeRule.onNodeWithTag("nav-mail-list").assertIsDisplayed()
        composeRule.onNodeWithTag("nav-mail-subject").assertDoesNotExist()

        val instr = InstrumentationRegistry.getInstrumentation()
        try {
            shell(instr, "wm size 1600x2560")
            composeRule.waitUntil(timeoutMillis = 10_000) {
                composeRule.onAllNodesWithTag("nav-mail-subject").fetchSemanticsNodes().isNotEmpty()
            }

            // Rail: items stacked in one column, left of the content.
            val feed = composeRule.onNodeWithTag("nav-tab-feed").getUnclippedBoundsInRoot()
            val mail = composeRule.onNodeWithTag("nav-tab-mail").getUnclippedBoundsInRoot()
            val me = composeRule.onNodeWithTag("nav-tab-me").getUnclippedBoundsInRoot()
            check(feed.left == mail.left && mail.left == me.left) {
                "wide tabs are not one column: feed=$feed mail=$mail me=$me"
            }
            check(mail.top >= feed.bottom && me.top >= mail.bottom) {
                "wide tab items are not stacked top to bottom: feed=$feed mail=$mail me=$me"
            }

            // Split: both panes at once, side by side, right of the rail.
            val list = composeRule.onNodeWithTag("nav-mail-list").getUnclippedBoundsInRoot()
            val detail = composeRule.onNodeWithTag("nav-mail-detail").getUnclippedBoundsInRoot()
            check(list.left >= feed.right) { "the Split list overlaps the rail: list=$list rail item=$feed" }
            check(detail.left >= list.right) { "the Split panes are not side by side: list=$list detail=$detail" }
            composeRule.onNodeWithTag("nav-mail-subject").assertTextEquals("Subject: none")

            composeRule.onNodeWithTag("nav-mail-row-invoice").performClick()
            composeRule.onNodeWithTag("nav-mail-subject").assertTextEquals("Subject: Invoice")
            // Still two panes: picking a row does not push over the list.
            composeRule.onNodeWithTag("nav-mail-row-welcome").assertIsDisplayed()
        } finally {
            shell(instr, "wm size reset")
        }
    }

    // Animations row (ANI-1) — a GESTURE-DRIVEN transform, read by bounds while
    // the finger is still down. `<Gesture onPan>` writes `panX` on every move
    // and `<Canvas translateX={panX}>` lowers to `Modifier.offset(x = panX.dp)`,
    // so mid-drag the canvas must sit displaced by the drag distance, and on
    // release (`phase === 'end'` resets panX) it must come back. A transform
    // that only applied on 'end', or a dropped translateX, fails the mid-drag
    // bound; the verdict-text test above cannot see either.
    @Test
    fun panGestureMovesTheCanvasWhileTheFingerIsDown() {
        composeRule.onNodeWithText("View motion").performClick()
        composeRule.onNodeWithTag("motion-page").assertIsDisplayed()
        val rest = composeRule.onNodeWithTag("plan-canvas").getUnclippedBoundsInRoot()

        val zone = composeRule.onNodeWithTag("gesture-zone")
        zone.performTouchInput {
            down(center)
            // Several small steps: one big jump can land as a single event the
            // detector reads as the slop crossing, with no translation after it.
            repeat(10) { moveBy(Offset(15f, 0f)) }
        }
        composeRule.waitForIdle()
        val moved = composeRule.onNodeWithTag("plan-canvas").getUnclippedBoundsInRoot()
        val shift = moved.left - rest.left
        check(shift > 20.dp) {
            "the canvas did not follow the finger mid-drag: rest=$rest during=$moved (shift $shift)"
        }
        check(moved.top == rest.top) { "a horizontal pan moved the canvas vertically: rest=$rest during=$moved" }

        zone.performTouchInput { up() }
        composeRule.waitForIdle()
        val released = composeRule.onNodeWithTag("plan-canvas").getUnclippedBoundsInRoot()
        check(released.left == rest.left) { "the canvas did not return on release: rest=$rest after=$released" }
        composeRule.onNodeWithTag("pan-status").assertTextEquals("Pan: right")
    }

    // Animations row (ANI-1) — the SLIDE and SCALE presets, measured halfway
    // through a 2000ms linear exit on the compose test clock. A preset that
    // degraded to a plain fade (or to no animation) keeps the node at its
    // resting bounds mid-exit, so the geometry is the assertion:
    //   slide-left → the box is displaced to the right of where it rests
    //                (`slideOutHorizontally { it }`, the web's translateX(100%));
    //   scale-in   → the box is smaller than its resting size.
    @Test
    fun slideAndScalePresetsMoveAndResizeMidAnimation() {
        composeRule.onNodeWithText("View presets").performClick()
        composeRule.onNodeWithTag("presets-page").assertIsDisplayed()
        val slideRest = composeRule.onNodeWithTag("slide-box").getUnclippedBoundsInRoot()
        val scaleRest = composeRule.onNodeWithTag("scale-box").getUnclippedBoundsInRoot()
        val scaleRestInk = inkWidth("scale-track")
        check(scaleRestInk > 0) { "the scale box drew nothing at rest" }

        composeRule.mainClock.autoAdvance = false
        try {
            composeRule.onNodeWithTag("slide-toggle").performClick()
            composeRule.onNodeWithTag("scale-toggle").performClick()
            composeRule.mainClock.advanceTimeBy(1000)
            val slideMid = composeRule.onNodeWithTag("slide-box").getUnclippedBoundsInRoot()
            val scaleMid = composeRule.onNodeWithTag("scale-box").getUnclippedBoundsInRoot()
            check(slideMid.left - slideRest.left > 20.dp) {
                "slide-left did not move the box mid-exit: rest=$slideRest mid=$slideMid"
            }
            // A scale is a graphics-layer transform, which semantics bounds do
            // not include (the node keeps its layout size), so the scale is
            // read from PIXELS: the inked width of the track mid-exit against
            // the same capture at rest. The fade that rides along lightens the
            // ink but does not narrow it.
            val midInk = inkWidth("scale-track")
            check(midInk in 1 until (scaleRestInk * 0.85f).toInt()) {
                "scale-in did not shrink the box mid-exit: inked width $midInk px at rest $scaleRestInk px " +
                    "(layout bounds rest=$scaleRest mid=$scaleMid)"
            }

            composeRule.mainClock.advanceTimeBy(1500)
            composeRule.onNodeWithTag("slide-box").assertDoesNotExist()
            composeRule.onNodeWithTag("scale-box").assertDoesNotExist()
        } finally {
            composeRule.mainClock.autoAdvance = true
        }
    }

    /** Width in pixels of everything the node draws that differs from its top-left pixel. */
    private fun inkWidth(tag: String): Int {
        val bmp = composeRule.onNodeWithTag(tag).captureToImage().asAndroidBitmap()
        val bg = bmp.getPixel(0, 0)
        var minX = Int.MAX_VALUE
        var maxX = -1
        for (y in 0 until bmp.height) for (x in 0 until bmp.width) {
            if (bmp.getPixel(x, y) != bg) {
                if (x < minX) minX = x
                if (x > maxX) maxX = x
            }
        }
        return if (maxX < 0) 0 else maxX - minX + 1
    }

    // Animations row (ANI-1) — useReducedMotion reads the OS setting LIVE. On
    // Android that is the global animator duration scale ("Remove animations"
    // sets it to 0), which the hook observes for the screen's lifetime. The
    // CI emulator boots with animations disabled, so the test sets BOTH values
    // itself and restores the original in a finally.
    @Test
    fun reducedMotionFollowsTheAnimatorDurationScale() {
        val instr = InstrumentationRegistry.getInstrumentation()
        val original = shell(instr, "settings get global animator_duration_scale").trim()
        try {
            shell(instr, "settings put global animator_duration_scale 1")
            composeRule.onNodeWithText("View presets").performClick()
            composeRule.waitUntil(timeoutMillis = 10_000) {
                composeRule.onAllNodesWithText("Reduced motion: false").fetchSemanticsNodes().isNotEmpty()
            }
            shell(instr, "settings put global animator_duration_scale 0")
            composeRule.waitUntil(timeoutMillis = 10_000) {
                composeRule.onAllNodesWithText("Reduced motion: true").fetchSemanticsNodes().isNotEmpty()
            }
            shell(instr, "settings put global animator_duration_scale 1")
            composeRule.waitUntil(timeoutMillis = 10_000) {
                composeRule.onAllNodesWithText("Reduced motion: false").fetchSemanticsNodes().isNotEmpty()
            }
        } finally {
            val restore = if (original == "null" || original.isEmpty()) "1" else original
            shell(instr, "settings put global animator_duration_scale $restore")
        }
    }
}
