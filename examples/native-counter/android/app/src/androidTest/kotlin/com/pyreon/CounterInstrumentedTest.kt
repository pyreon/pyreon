// CounterInstrumentedTest — launch + signal-write smoke for the
// Android Counter sample. Sibling of `examples/native-todomvc/android/
// app/src/androidTest/kotlin/com/pyreon/TodoAppInstrumentedTest.kt`
// and `examples/native-counter/ios/UITests/PyreonCounterUITests.swift`.
//
// Closes the Android half of Gap 7 part (a) from the 2026-06-05
// native-readiness audit — the iOS half landed in #1452.
//
// Asserts:
//   - MainActivity hosts the @Composable Counter() from the
//     compiler-emitted `com.pyreon.generated.Counter`
//   - The "Count: 0" text appears post-launch (signal → @State
//     round-trip on initial mount)
//   - The "Increment" button click updates the text to "Count: 1"
//     (signal-write → re-render — Phase 0 success criterion #2,
//     proven on the Compose side)
//
// Counter source doesn't carry `data-testid` (predates the canonical-
// primitives migration), so this test queries by displayed text via
// `onNodeWithText("Count: N")` — Compose's testing equivalent of
// XCUIApplication.staticTexts["..."]. Stable enough for a
// deterministic-initial-state smoke.
//
// Status: advisory CI gate. Runs on the `native-device`-labelled PR
// path + nightly schedule via the Android Emulator runner action,
// NOT on every PR (emulator-boot time + flake risk — same opt-in
// rationale as the iOS XCUITest and the TodoMVC Espresso sibling).
// Promote to required once green across multiple consecutive nightly
// runs (Gap 7's 2-week-streak prerequisite).

package com.pyreon

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.graphics.toPixelMap
import kotlin.math.abs
import kotlin.math.roundToInt
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.test.withKeyDown
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.pinch
import androidx.compose.ui.unit.dp
import android.app.UiModeManager
import androidx.compose.ui.input.key.Key
import android.content.Context
import android.content.pm.ActivityInfo
import android.os.Build
import android.location.Location
import android.location.LocationManager
import android.location.provider.ProviderProperties
import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.pyreon.runtime.FileDatabaseBackend
import com.pyreon.runtime.PyreonDatabase
import java.io.File
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class CounterInstrumentedTest {
    @get:Rule
    val composeRule = createAndroidComposeRule<MainActivity>()

    /**
     * Grant a runtime permission and return only once the app HOLDS it.
     *
     * These tests used `executeShellCommand("pm grant …").close()`. That call
     * starts the command and returns; closing its output pipe at once does not
     * wait for it, and can end it before it has run. A tap that reached the
     * engine first found the permission missing, so the engine asked for it:
     * the system permission dialog took the foreground, the activity paused,
     * and the next Compose query failed with "No compose hierarchies found in
     * the app" (the recorder test, run 43944822568). The geolocation watch, in
     * the same position, reported an error and no fix ever rendered ("geo fix
     * never rendered — observed: [Geo: ]", run 43187190057).
     *
     * `grantRuntimePermission` is a synchronous call into the package manager.
     * The check after it names the permission if the grant still did not hold.
     */
    private fun grant(permission: String) {
        val instr = InstrumentationRegistry.getInstrumentation()
        val context = instr.targetContext
        instr.uiAutomation.grantRuntimePermission(context.packageName, permission)
        check(context.checkSelfPermission(permission) == android.content.pm.PackageManager.PERMISSION_GRANTED) {
            "$permission is still not granted to ${context.packageName} after grantRuntimePermission; " +
                "a tap would raise the system permission dialog over the app"
        }
    }

    /**
     * Run a shell command through UiAutomation and wait for it to finish:
     * reading its output to the end is what makes it synchronous (see [grant]).
     */
    private fun shell(cmd: String): String =
        android.os.ParcelFileDescriptor.AutoCloseInputStream(
            InstrumentationRegistry.getInstrumentation().uiAutomation.executeShellCommand(cmd),
        ).use { String(it.readBytes()) }

    @Test
    fun directNativeFlowRendersNodes() {
        composeRule.onNodeWithText("Native Flow Start").assertIsDisplayed()
        composeRule.onNodeWithText("Native Flow End").assertIsDisplayed()
        composeRule.onNodeWithContentDescription("Native Flow device proof").assertExists()
        // Every node owns a toolbar, so this label is intentionally repeated.
        // Assert that at least the first toolbar is rendered instead of using
        // the single-node matcher, which rejects the valid two-node result.
        composeRule.onAllNodesWithText("Native flow tools")[0].assertIsDisplayed()
        composeRule.onAllNodesWithContentDescription("source handle out").assertCountEquals(2)
        composeRule.onAllNodesWithContentDescription("target handle in").assertCountEquals(2)

        composeRule.onNodeWithTag("native-flow-selected-node-count").assertTextEquals("0")
        val keyboardNode = composeRule.onNodeWithContentDescription("Native Flow Start")
        keyboardNode.performClick()
        // The node also handles double-tap, so its single tap resolves only after
        // the double-tap timeout — wait for the selection instead of reading it
        // the instant the click returns.
        composeRule.waitUntil(5_000) {
            composeRule.onNodeWithTag("native-flow-selected-node-count").fetchSemanticsNode().config[SemanticsProperties.Text].first().text == "1"
        }
        composeRule.onNodeWithTag("native-flow-selected-node-count").assertTextEquals("1")
        val positionBeforeKey = composeRule.onNodeWithTag("native-flow-start-position").fetchSemanticsNode().config[SemanticsProperties.Text].first().text
        keyboardNode.performSemanticsAction(SemanticsActions.RequestFocus)
        keyboardNode.performKeyInput {
            keyDown(Key.DirectionRight)
            keyUp(Key.DirectionRight)
        }
        composeRule.waitUntil(5_000) {
            composeRule.onNodeWithTag("native-flow-start-position").fetchSemanticsNode().config[SemanticsProperties.Text].first().text != positionBeforeKey
        }
        // F4 focus/action matrix, node row: Escape clears the selection and
        // Enter re-selects the FOCUSED node, as on the web.
        keyboardNode.performKeyInput {
            keyDown(Key.Escape)
            keyUp(Key.Escape)
        }
        composeRule.waitUntil(5_000) {
            composeRule.onNodeWithTag("native-flow-selected-node-count").fetchSemanticsNode().config[SemanticsProperties.Text].first().text == "0"
        }
        keyboardNode.performKeyInput {
            keyDown(Key.Enter)
            keyUp(Key.Enter)
        }
        composeRule.waitUntil(5_000) {
            composeRule.onNodeWithTag("native-flow-selected-node-count").fetchSemanticsNode().config[SemanticsProperties.Text].first().text == "1"
        }
        // Canvas row: Ctrl+A selects every node, Delete removes them with
        // their connected edge, and Ctrl+Z restores the graph, as on the web.
        fun textOfTag(tag: String) = composeRule.onNodeWithTag(tag).fetchSemanticsNode().config[SemanticsProperties.Text].first().text
        keyboardNode.performKeyInput { withKeyDown(Key.CtrlLeft) { pressKey(Key.A) } }
        composeRule.waitUntil(5_000) { textOfTag("native-flow-selected-node-count") == "2" }
        keyboardNode.performKeyInput { pressKey(Key.Delete) }
        composeRule.waitUntil(5_000) { textOfTag("native-flow-edge-count") == "0" }
        composeRule.onNodeWithContentDescription("Native Flow device proof").performSemanticsAction(SemanticsActions.RequestFocus)
        composeRule.onNodeWithContentDescription("Native Flow device proof").performKeyInput { withKeyDown(Key.CtrlLeft) { pressKey(Key.Z) } }
        composeRule.waitUntil(5_000) { textOfTag("native-flow-edge-count") == "1" }
        composeRule.onNodeWithTag("native-flow-clear-selection").performClick()
        composeRule.waitUntil(5_000) { textOfTag("native-flow-selected-node-count") == "0" }
        keyboardNode.performClick()
        composeRule.waitUntil(5_000) { textOfTag("native-flow-selected-node-count") == "1" }

        composeRule.onNodeWithTag("native-flow-selected-edge-count").assertTextEquals("0")
        val keyboardEdge = composeRule.onNodeWithContentDescription("Native flow edge")
        keyboardEdge.performClick()
        composeRule.onNodeWithTag("native-flow-selected-edge-count").assertTextEquals("1")
        composeRule.onNodeWithTag("native-flow-clear-selection").performClick()
        composeRule.onNodeWithTag("native-flow-selected-edge-count").assertTextEquals("0")
        // F4 edge hardware focus: the label takes keyboard focus like the web's
        // edge path, and Enter selects the FOCUSED edge. Before, the label had
        // no focus action at all and was reachable by TalkBack only.
        keyboardEdge.performSemanticsAction(SemanticsActions.RequestFocus)
        keyboardEdge.performKeyInput {
            keyDown(Key.Enter)
            keyUp(Key.Enter)
        }
        composeRule.waitUntil(5_000) {
            composeRule.onNodeWithTag("native-flow-selected-edge-count").fetchSemanticsNode().config[SemanticsProperties.Text].first().text == "1"
        }
        composeRule.onNodeWithTag("native-flow-clear-selection").performClick()
        composeRule.onNodeWithTag("native-flow-selected-edge-count").assertTextEquals("0")
        composeRule.onNodeWithTag("native-flow-edge-count").assertTextEquals("1")
        // Connect end -> start before exposing the selected seed edge's
        // endpoint controls for the independent reconnect gesture below.
        val source = composeRule.onAllNodesWithContentDescription("source handle out")[1]
        val sourceBounds = source.getBoundsInRoot()
        check(sourceBounds.right - sourceBounds.left >= 47.dp) { "source handle touch target is below the native minimum" }
        val targetCenter = composeRule.onAllNodesWithContentDescription("target handle in")[0].fetchSemanticsNode().boundsInRoot.center
        val sourceCenter = source.fetchSemanticsNode().boundsInRoot.center
        source.performTouchInput {
            down(center)
            moveBy((targetCenter - sourceCenter) * 0.4f)
            moveBy((targetCenter - sourceCenter) * 0.4f)
            moveBy((targetCenter - sourceCenter) * 0.2f)
            up()
        }
        composeRule.onNodeWithTag("native-flow-edge-count").assertTextEquals("2")

        composeRule.onNodeWithTag("native-flow-start-size").assertTextEquals("150,60")
        val resize = composeRule.onNodeWithContentDescription("Resize se for node native-start")
        val resizeBounds = resize.getBoundsInRoot()
        check(resizeBounds.right - resizeBounds.left >= 47.dp) { "resizer touch target is below the native minimum" }
        resize.performTouchInput {
            down(center)
            moveBy(androidx.compose.ui.geometry.Offset(24f, 18f))
            moveBy(androidx.compose.ui.geometry.Offset(40f, 30f))
            up()
        }
        composeRule.waitUntil(5_000) {
            composeRule.onNodeWithTag("native-flow-start-size").fetchSemanticsNode().config[SemanticsProperties.Text].first().text != "150,60"
        }

        composeRule.onNodeWithTag("native-flow-edge-target").assertTextEquals("native-end")
        composeRule.onNodeWithTag("native-flow-prepare-reconnect").performClick()
        composeRule.onNodeWithText("Native Flow Third").assertIsDisplayed()
        val reconnect = composeRule.onNodeWithContentDescription("Reconnect target of edge native-edge")
        val reconnectBounds = reconnect.getBoundsInRoot()
        check(reconnectBounds.right - reconnectBounds.left >= 47.dp) { "reconnect touch target is below the native minimum" }
        val thirdTargetCenter = composeRule.onAllNodesWithContentDescription("target handle in")[2].fetchSemanticsNode().boundsInRoot.center
        val reconnectCenter = reconnect.fetchSemanticsNode().boundsInRoot.center
        reconnect.performTouchInput {
            down(center)
            moveBy((thirdTargetCenter - reconnectCenter) * 0.4f)
            moveBy((thirdTargetCenter - reconnectCenter) * 0.4f)
            moveBy((thirdTargetCenter - reconnectCenter) * 0.2f)
            up()
        }
        composeRule.onNodeWithTag("native-flow-edge-target").assertTextEquals("native-third")

        val canvas = composeRule.onNodeWithContentDescription("Native Flow device proof")
        val xBeforePan = composeRule.onNodeWithTag("native-flow-viewport-x").fetchSemanticsNode().config[SemanticsProperties.Text].first().text
        canvas.performTouchInput {
            down(androidx.compose.ui.geometry.Offset(center.x, 10f))
            moveBy(androidx.compose.ui.geometry.Offset(24f, 0f))
            moveBy(androidx.compose.ui.geometry.Offset(40f, 0f))
            up()
        }
        composeRule.waitUntil(5_000) {
            composeRule.onNodeWithTag("native-flow-viewport-x").fetchSemanticsNode().config[SemanticsProperties.Text].first().text != xBeforePan
        }

        val zoomBeforePinch = composeRule.onNodeWithTag("native-flow-zoom-percent").fetchSemanticsNode().config[SemanticsProperties.Text].first().text
        canvas.performTouchInput {
            pinch(
                start0 = center + androidx.compose.ui.geometry.Offset(-30f, 0f),
                start1 = center + androidx.compose.ui.geometry.Offset(30f, 0f),
                end0 = center + androidx.compose.ui.geometry.Offset(-70f, 0f),
                end1 = center + androidx.compose.ui.geometry.Offset(70f, 0f),
                durationMillis = 500,
            )
        }
        composeRule.waitUntil(5_000) {
            composeRule.onNodeWithTag("native-flow-zoom-percent").fetchSemanticsNode().config[SemanticsProperties.Text].first().text != zoomBeforePinch
        }
    }

    /// F3 renderer parity, kept apart from the gesture test above: every check
    /// here reads something the RENDERER painted or placed, not the engine.
    // Flow animation frames (animateViewport / fitView / animated layout) mutate
    // the engine and call app listeners. They ran on a background Timer thread,
    // so a listener that touched a View threw CalledFromWrongThreadException
    // (seen in CI in this class). Rendering a flow view must switch them to the
    // main looper, and every frame must then reach listeners there.
    @Test
    fun flowAnimationFramesRunOnTheMainThread() {
        com.pyreon.runtime.PyreonFlowFrames.scheduler = com.pyreon.runtime.PyreonFlowFrames.timerScheduler
        composeRule.activityRule.scenario.recreate()
        composeRule.onNodeWithContentDescription("Native Flow device proof").assertExists()
        check(com.pyreon.runtime.PyreonFlowFrames.scheduler !== com.pyreon.runtime.PyreonFlowFrames.timerScheduler) {
            "rendering PyreonFlowView did not install the main-thread frame scheduler"
        }
        val onMain = java.util.concurrent.CopyOnWriteArrayList<Boolean>()
        lateinit var state: com.pyreon.runtime.PyreonFlowState<String>
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            // Motion forced ON: with system animations off (CI emulators run
            // with animator scale 0), the engine honours reduced motion and
            // jumps to the end in ONE synchronous frame on this thread, which
            // never touches the scheduler this test exists to check.
            state = com.pyreon.runtime.PyreonFlowState(reducedMotion = false)
            state.onViewportChange { onMain.add(android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) }
            // A long animation on purpose. The check below needs several frames,
            // and on a loaded CI emulator the main thread can stall for longer
            // than a short animation lasts: a 120 ms one then delivered a single
            // frame (its end) and failed this test with nothing wrong in the
            // scheduler. Two seconds leaves room for three frames even when a
            // frame takes several hundred milliseconds.
            state.animateViewport(x = 100.0, duration = 2_000.0)
        }
        val deadline = SystemClock.uptimeMillis() + 15_000
        while (SystemClock.uptimeMillis() < deadline && onMain.size < 3) SystemClock.sleep(20)
        check(onMain.size >= 3) { "the viewport animation delivered only ${onMain.size} frames" }
        check(onMain.all { it }) { "a viewport animation frame reached its listener OFF the main thread ($onMain)" }
    }

    @Test
    fun flowRendererParityChrome() {
        composeRule.onNodeWithText("Native Flow Start").assertIsDisplayed()
        composeRule.onNodeWithContentDescription("Native Flow device proof").assertExists()
        composeRule.onNodeWithTag("native-flow-edge-count").assertTextEquals("1")
        // F3 renderer parity — the chrome the flow audit listed as unproven on
        // device. Every check reads something the RENDERER did, not the engine.
        val flowCanvas = composeRule.onNodeWithContentDescription("Native Flow device proof")
        val canvasBounds = flowCanvas.getBoundsInRoot()
        // <Panel position="bottom-right"> lands in the canvas's bottom-right quadrant.
        val panelBounds = composeRule.onNodeWithTag("native-flow-panel").assertIsDisplayed().getBoundsInRoot()
        val panelCx = (panelBounds.left + panelBounds.right) / 2
        val panelCy = (panelBounds.top + panelBounds.bottom) / 2
        val canvasCx = (canvasBounds.left + canvasBounds.right) / 2
        val canvasCy = (canvasBounds.top + canvasBounds.bottom) / 2
        check(panelCx > canvasCx && panelCy > canvasCy) {
            "bottom-right panel is not in the canvas's bottom-right quadrant ($panelBounds in $canvasBounds)"
        }
        fun canvasPixels(r: Int, g: Int, b: Int): Int {
            composeRule.waitForIdle()
            val map = flowCanvas.captureToImage().toPixelMap()
            var n = 0
            for (y in 0 until map.height) for (x in 0 until map.width) {
                val c = map[x, y]
                if (abs((c.red * 255).roundToInt() - r) <= 6 && abs((c.green * 255).roundToInt() - g) <= 6 && abs((c.blue * 255).roundToInt() - b) <= 6) n++
            }
            return n
        }
        // The seed edge's closed arrowhead is pure #ff0000, which nothing else on this screen paints.
        check(canvasPixels(255, 0, 0) > 0) { "the edge's red markerEnd arrowhead did not paint on the native canvas" }
        // colorMode is reactive: the web's dark canvas colour (#0b1220) paints only while dark.
        composeRule.onNodeWithTag("native-flow-color-mode").assertTextEquals("light")
        check(canvasPixels(11, 18, 32) == 0) { "the dark canvas colour painted while colorMode is light" }
        composeRule.onNodeWithTag("native-flow-toggle-dark").performScrollTo().performClick()
        composeRule.onNodeWithTag("native-flow-color-mode").assertTextEquals("dark")
        flowCanvas.performScrollTo()
        check(canvasPixels(11, 18, 32) > 1000) { "colorMode=\"dark\" did not paint the web's dark canvas colour" }
        composeRule.onNodeWithTag("native-flow-toggle-dark").performScrollTo().performClick()
        composeRule.onNodeWithTag("native-flow-color-mode").assertTextEquals("light")
        flowCanvas.performScrollTo()
        check(canvasPixels(11, 18, 32) == 0) { "the dark canvas colour outlived colorMode=\"dark\"" }
        // colorMode="system" follows the DEVICE appearance, switched here through
        // the per-app night mode (a uiMode configuration change the activity
        // handles in place, so the app's own state survives the switch).
        val uiModes = InstrumentationRegistry.getInstrumentation().targetContext
            .getSystemService(Context.UI_MODE_SERVICE) as UiModeManager
        try {
            uiModes.setApplicationNightMode(UiModeManager.MODE_NIGHT_NO)
            composeRule.onNodeWithTag("native-flow-toggle-system").performScrollTo().performClick()
            composeRule.onNodeWithTag("native-flow-color-mode").assertTextEquals("system")
            flowCanvas.performScrollTo()
            check(canvasPixels(11, 18, 32) == 0) { "colorMode=\"system\" painted dark on a light device" }
            uiModes.setApplicationNightMode(UiModeManager.MODE_NIGHT_YES)
            composeRule.onNodeWithTag("native-flow-color-mode").assertTextEquals("system")
            flowCanvas.performScrollTo()
            check(canvasPixels(11, 18, 32) > 1000) { "colorMode=\"system\" did not follow the device into dark" }
            uiModes.setApplicationNightMode(UiModeManager.MODE_NIGHT_NO)
            flowCanvas.performScrollTo()
            check(canvasPixels(11, 18, 32) == 0) { "colorMode=\"system\" stayed dark after the device went light" }
            composeRule.onNodeWithTag("native-flow-toggle-system").performScrollTo().performClick()
            composeRule.onNodeWithTag("native-flow-color-mode").assertTextEquals("light")
            // The toggle sits at the bottom of the page: bring the canvas back
            // before the drag checks below, or their touches land off-screen.
            flowCanvas.performScrollTo()
        } finally {
            uiModes.setApplicationNightMode(UiModeManager.MODE_NIGHT_AUTO)
        }

        composeRule.onNodeWithTag("native-flow-edge-count").assertTextEquals("1")
        val startNode = composeRule.onNodeWithContentDescription("Native Flow Start")
        val source = composeRule.onAllNodesWithContentDescription("source handle out")[1]
        val sourceCenter = source.fetchSemanticsNode().boundsInRoot.center
        check(startNode.fetchSemanticsNode().boundsInRoot.left >= 0f) { "start node off root" }
        // connectionLine={NativeConnectionLine} renders ONLY mid-drag: the
        // gesture is split across two performTouchInput calls so the identifier
        // can be asserted between `down` and `up`; the release lands on empty
        // canvas, so nothing connects and the seed edge count stays 1.
        composeRule.onAllNodesWithTag("native-flow-custom-line").assertCountEquals(0)
        composeRule.onNodeWithTag("native-flow-custom-line-mounts").assertTextEquals("0")
        // Mostly sideways, ending just below the End node: a vertical drag is a
        // page scroll on both platforms before any handle sees it. The hold
        // stays clear of the canvas's 40dp auto-pan band: the example now sets
        // `autoPanOnConnect: false` (see Counter.tsx), but held inside the band
        // with auto-pan on, the graph pans every frame (as on the web) and
        // Compose never idles, so the mid-drag assertion times out. It used to
        // hold 39.3dp from the bottom.
        val holdDown = run {
            val canvas = flowCanvas.fetchSemanticsNode().boundsInRoot
            val density = InstrumentationRegistry.getInstrumentation().targetContext.resources.displayMetrics.density
            minOf(120f, canvas.bottom - 60f * density - sourceCenter.y)
        }
        source.performTouchInput {
            down(center)
            moveBy(androidx.compose.ui.geometry.Offset(-40f, holdDown / 2f))
            moveBy(androidx.compose.ui.geometry.Offset(-40f, holdDown / 2f))
        }
        composeRule.onNodeWithTag("native-flow-custom-line").assertExists()
        source.performTouchInput { up() }
        composeRule.onAllNodesWithTag("native-flow-custom-line").assertCountEquals(0)
        // The same mount probe iOS relies on (XCUITest cannot look mid-drag).
        composeRule.onNodeWithTag("native-flow-custom-line-mounts").assertTextEquals("1")
        composeRule.onNodeWithTag("native-flow-edge-count").assertTextEquals("1")
        // Reduced motion, the web's `config.reducedMotion` contract: while ON a
        // 3s viewport animation lands at once; flipped OFF through `config`, the
        // same call takes its 3s — so "instant" cannot be mistaken for
        // "animation unsupported". Measured by ELAPSED time: a semantics read
        // waits for composition idle, and a running 16ms animation timer keeps
        // it busy until the last frame, so a mid-flight value cannot be read here
        // (iOS reads one; XCUITest does not idle-wait).
        fun zoomText() = composeRule.onNodeWithTag("native-flow-zoom-percent").fetchSemanticsNode().config[SemanticsProperties.Text].first().text
        val instantStart = SystemClock.uptimeMillis()
        composeRule.onNodeWithTag("native-flow-animate-zoom").performScrollTo().performClick()
        composeRule.waitUntil(6_000) { zoomText() == "50" }
        val instantElapsed = SystemClock.uptimeMillis() - instantStart
        check(instantElapsed < 1_500) { "reducedMotion: true did not make the 3s zoom animation land instantly (took ${instantElapsed}ms)" }
        composeRule.onNodeWithTag("native-flow-allow-motion").performScrollTo().performClick()
        val animatedStart = SystemClock.uptimeMillis()
        composeRule.onNodeWithTag("native-flow-animate-zoom-back").performScrollTo().performClick()
        composeRule.waitUntil(8_000) { zoomText() == "100" }
        val animatedElapsed = SystemClock.uptimeMillis() - animatedStart
        check(animatedElapsed >= 2_000) { "with reduced motion off the 3s zoom animation landed in ${animatedElapsed}ms" }
    }

    // Increment is tapped with a coordinate click that does NOT scroll, and the
    // count assertions read "Count: N" at the top of the page, so the page is
    // deliberately left unscrolled. That only works while Increment is on screen:
    // content added above it pushes it past the fold, the tap lands on nothing,
    // and every count-driven test then fails on a downstream assertion that
    // names the wrong cause. Asserting it is displayed first makes that failure
    // say what actually happened.
    private fun tapIncrement() {
        composeRule.onNodeWithText("Increment").assertIsDisplayed().performClick()
    }

    @Test
    fun appLaunchesAndIncrementsCounter() {
        // Phase 1: assert initial render. PMTC emits
        // `Text(text = "Count: ${count}")` with count starting at 0,
        // so "Count: 0" appears as a single semantic-tree text node.
        composeRule
            .onNodeWithText("Count: 0")
            .assertIsDisplayed()

        // Phase 2: assert signal-write → re-render via the Increment
        // button. PMTC emits the button as
        // `Button(onClick = { count = count + 1 }) { Text("Increment") }`.
        // Click → Compose recomposes Text with the updated count.
        tapIncrement()

        composeRule
            .onNodeWithText("Count: 1")
            .assertIsDisplayed()
    }

    // Rotation and a dark-mode switch are CONFIGURATION changes. Without
    // `android:configChanges` on MainActivity, Android destroys and recreates
    // the activity for each one, and every compiler-emitted
    // `remember { mutableStateOf(...) }` starts over: the count goes back to
    // 0, a half-typed form empties, a flow graph resets. The manifest now
    // declares the changes it handles, so Compose recomposes in place.
    @Test
    fun stateSurvivesRotationAndThemeSwitch() {
        tapIncrement()
        tapIncrement()
        composeRule.onNodeWithText("Count: 2").assertIsDisplayed()
        val before = composeRule.activity
        val uiModes = InstrumentationRegistry.getInstrumentation().targetContext
            .getSystemService(Context.UI_MODE_SERVICE) as UiModeManager
        try {
            composeRule.runOnUiThread { before.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE }
            composeRule.waitForIdle()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                uiModes.setApplicationNightMode(UiModeManager.MODE_NIGHT_YES)
                composeRule.waitForIdle()
            }
            // Give a recreation, if one were coming, time to land.
            SystemClock.sleep(1_500)
            composeRule.waitForIdle()
            check(composeRule.activity === before) { "the activity was recreated by a configuration change" }
            composeRule.onNodeWithText("Count: 2").assertExists()
        } finally {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) uiModes.setApplicationNightMode(UiModeManager.MODE_NIGHT_AUTO)
            composeRule.runOnUiThread { composeRule.activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED }
        }
    }

    // M2.3 — GESTURE (long-press) asserted on device. The shared
    // Counter.tsx has a long-press-only `<Press onLongPress={() =>
    // count.set(0)} data-testid="reset-zone">`; PMTC emits it as a
    // `Box(Modifier.testTag("reset-zone").combinedClickable(onClick = {},
    // onLongClick = { count = 0 }))`. A `longClick()` on the tagged node
    // fires the reset — proving the emitted Compose long-press gesture.
    @Test
    fun longPressResetsCounter() {
        // Drive the count up (0 -> 2) so the reset is observable.
        tapIncrement()
        tapIncrement()
        composeRule.onNodeWithText("Count: 2").assertIsDisplayed()

        // Semantics action, not a coordinate long-press: the counter column
        // overflows shorter profiles (API 33's effective viewport is smaller
        // than Android 15's — the documented divergence), and content
        // additions above keep shifting this zone across the fold. The
        // long-press SEMANTICS (combinedClickable's OnLongClick) is the
        // claim under test; coordinate gestures remain proven by the
        // upper-region tests.
        composeRule
            .onNodeWithTag("reset-zone")
            .performSemanticsAction(SemanticsActions.OnLongClick)

        composeRule.onNodeWithText("Count: 0").assertIsDisplayed()
    }

    // Tier-2 i18n (createI18n) asserted in the REAL Compose semantics tree —
    // the Android half of the iOS `test_i18nTranslatedStringRendersConfigured
    // Locale`. The shared Counter.tsx has `const i18n = createI18n({ locale:
    // 'de', fallbackLocale: 'en', messages: { en: { hello: 'Hello!' }, de: {
    // hello: 'Hallo!' } } })` and renders `<Text>Greeting: {i18n.t('hello')}
    // </Text>`; PMTC emits `val i18n = remember { PyreonI18n(initialLocale =
    // "de", messages = mapOf(…)) }` + `Text(text = "Greeting: ${i18n.t("hello
    // ")}")`. That the SAME source produces this on Compose is the "one shared
    // codebase → both platforms" proof.
    //
    // DIFFERENTIATING: the rendered node must read the configured-locale ('de')
    // value "Greeting: Hallo!" — proving PyreonI18n.t resolved messages["de"]
    // ["hello"] (NOT the raw key "hello", NOT the English "Hello!").
    // useDatabase — the WRITE path, proven to RUN on an emulator.
    //
    // `db.insert(collection, { id, fields })` did not compile on EITHER target
    // until 2026-07: the object literal lowered to an anonymous shape rather
    // than a `PyreonRecord` (`(id = "1", fields = __Obj0(...))`, which is not
    // even a valid Kotlin expression). `insert` is the only way to get data
    // into the store, so nothing downstream of it was reachable.
    //
    // Tapping Save Note therefore exercises the whole Android chain at once:
    // the emit compiles, `PyreonDatabase(LocalContext.current)` resolved a real
    // file-backed store, the record landed, and `db.count` read it back.
    //
    // RELATIVE to the count at launch, never absolute: the app's `filesDir`
    // survives between tests in a run, so the store legitimately accumulates.
    // An absolute `Notes: 1` would pass once and fail forever after.
    //
    // HONEST SCOPE — this is NOT the iOS assertion's equal. The iOS XCUITest
    // terminates the app and relaunches it, so it proves the record outlives
    // the PROCESS. A Compose instrumented test runs in-process and cannot;
    // proving process death on Android needs UiAutomator (`am force-stop` +
    // relaunch) and is a tracked follow-up. What this proves is the write path,
    // which is exactly the part that never compiled.
    @Test
    fun databaseInsertLandsOnDevice() {
        val notesNode = composeRule.onNode(hasText("Notes: ", substring = true))
        notesNode.assertIsDisplayed()

        val label = notesNode
            .fetchSemanticsNode()
            .config[SemanticsProperties.Text]
            .first()
            .text
        val before = label.removePrefix("Notes: ").trim().toInt()

        composeRule.onNodeWithText("Save Note").performScrollTo().performClick()
        composeRule.waitForIdle()

        composeRule.onNodeWithText("Notes: ${before + 1}").performScrollTo().assertIsDisplayed()
    }

    // useDatabase — the rest of the surface: get, find, update and delete.
    //
    // Run CRUD clears its collection, inserts c1 and c2 (both tag x), then
    // re-inserts c1 with new fields (`update` is an upsert by id on every
    // target), reads c1 back, finds by tag, deletes c2 twice and reads it
    // again. The rendered line is each result in order, so one assertion pins
    // all of them, and a wrong value names which:
    //   n:2>2           the update replaced c1 instead of appending a record
    //   get:updated     get returned the UPDATED fields, read by key
    //   find:1/1        find matched by field value, after c1 moved to tag y
    //   del:true/false  delete reports whether something was removed
    //   c2:gone         get after delete returns nothing
    //   left:1          count after the delete
    @Test
    fun databaseGetFindUpdateDeleteRunOnDevice() {
        composeRule.onNodeWithText("Run CRUD").performScrollTo().performClick()
        composeRule.waitForIdle()
        val node = composeRule.onNode(hasText("CRUD ", substring = true)).performScrollTo()
        node.assertIsDisplayed()
        val shown = node.fetchSemanticsNode().config[SemanticsProperties.Text].first().text
        check(shown == "CRUD n:2>2 get:updated find:1/1 del:true/false c2:gone left:1") {
            "database CRUD rendered \"$shown\""
        }
    }

    // useDatabase — the record is on the DEVICE'S DISK, not in a cache.
    //
    // The sibling test above proves the write path RUNS. This one proves it
    // DURABLE, which is the claim `useDatabase` exists to make and the one that
    // was false until 2026-07 (the default backend was an in-memory map, so
    // every record died with the process — silently).
    //
    // Method: after the UI writes through the app's own store, the test builds
    // a `FileDatabaseBackend` of its own over the same directory. It carries no
    // in-memory state (a second `PyreonDatabase(context)` would: those share
    // what they know), so anything it reads came off the filesystem. That
    // eliminates the cache explanation entirely — the exact thing the previous
    // Android "persistence" assertion could not do.
    //
    // WHY NOT A REAL PROCESS KILL. `am force-stop` is the honest equivalent of
    // the iOS `terminate()` + relaunch, but AndroidJUnitRunner executes
    // instrumented tests INSIDE the app's process, so force-stopping the app
    // kills the test runner with it. The remaining delta versus iOS is
    // therefore narrow and worth naming: this does not exercise the app's
    // `onMount` re-read on a cold launch. The disk round trip — the part that
    // was actually broken — is covered.
    @Test
    fun databaseRecordIsWrittenToDisk() {
        val notesNode = composeRule.onNode(hasText("Notes: ", substring = true))
        notesNode.assertIsDisplayed()
        val before = notesNode
            .fetchSemanticsNode()
            .config[SemanticsProperties.Text]
            .first()
            .text
            .removePrefix("Notes: ")
            .trim()
            .toInt()

        composeRule.onNodeWithText("Save Note").performScrollTo().performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithText("Notes: ${before + 1}").performScrollTo().assertIsDisplayed()

        // A cold reader over the same app-private directory. The context comes
        // from the rule's own activity rather than InstrumentationRegistry:
        // it is the APP's context by construction (so the identical `filesDir`
        // the emitted `PyreonDatabase(LocalContext.current)` used), and it adds
        // no androidTest dependency — `androidx.test:monitor` arrives only
        // transitively here, and a device gate is an expensive place to
        // discover a missing artifact.
        val directory = File(composeRule.activity.applicationContext.filesDir, "PyreonDatabase")
        val coldReader = PyreonDatabase(FileDatabaseBackend(directory))
        val onDisk = coldReader.count("notes")

        if (onDisk != (before + 1).toLong()) {
            throw AssertionError(
                "A backend that knows nothing yet over the app's filesDir saw " +
                    "$onDisk records, expected ${before + 1}. The UI reported the write, " +
                    "so the record exists in memory but was never persisted.",
            )
        }
    }

    // rocketstyle's `active:` block on a Press base, read off REAL PIXELS while
    // the touch is held. The chip paints solid #1d4ed8 and #dc2626 while
    // pressed; Compose can capture a node's pixels, so this asserts the
    // pressed colour itself rather than only that a tap still fires.
    //
    // The capture covers the tagged node's bounds — the chip's content area,
    // inside its padding, where the background shows around the label's glyphs.
    // A MAJORITY of pixels is asserted rather than one fixed point, so the
    // text's antialiasing can never decide the result.
    @Test
    fun rocketstylePressedStylePaintsWhileHeldAndTheTapStillFires() {
        val chip = composeRule.onNodeWithTag("press-chip")
        chip.performScrollTo()
        composeRule.onNodeWithText("Chip taps: 0").assertExists()

        fun share(r: Int, g: Int, b: Int): Float {
            composeRule.waitForIdle()
            val map = chip.captureToImage().toPixelMap()
            var n = 0
            for (y in 0 until map.height) for (x in 0 until map.width) {
                val c = map[x, y]
                if (abs((c.red * 255).roundToInt() - r) <= 8 &&
                    abs((c.green * 255).roundToInt() - g) <= 8 &&
                    abs((c.blue * 255).roundToInt() - b) <= 8
                ) n++
            }
            return n.toFloat() / (map.width * map.height)
        }

        check(share(0x1d, 0x4e, 0xd8) > 0.5f) { "the chip does not paint its un-pressed #1d4ed8 background" }

        chip.performTouchInput { down(center) }
        // A clickable inside a scrolling container delays its press interaction
        // until it is sure the touch is not a scroll; let that timeout pass.
        composeRule.mainClock.advanceTimeBy(500)
        check(share(0xdc, 0x26, 0x26) > 0.5f) {
            "the chip did not paint its active #dc2626 background while held — the pressed style did not reach " +
                "the view, or the interaction source handed to clickable is not the one PyreonPressState collects"
        }

        chip.performTouchInput { up() }
        composeRule.onNodeWithText("Chip taps: 1").assertExists()
        check(share(0x1d, 0x4e, 0xd8) > 0.5f) { "the chip stayed in its pressed colour after release" }
    }

    // The static half of the style pipeline, asserted through GEOMETRY — the
    // Compose mirror of the iOS `test_rocketstyleSizeDimensionProducesRealGeometry`.
    //
    // The badge test proves a reactive dimension re-renders and deliberately
    // claims nothing about colour (the Compose test tree cannot read one). This
    // covers the STATIC cascade: `size="narrow"` / `size="wide"` lower to
    // `Modifier.width(120.dp)` / `width(240.dp)`, and bounds ARE readable, so a
    // dropped or ignored modifier is visible here.
    //
    // Asserted in dp against the emitted values, since Compose reports bounds in
    // dp directly and no scale conversion is involved — with a tolerance for
    // layout rounding.
    @Test
    fun rocketstyleSizeDimensionProducesRealGeometry() {
        composeRule.onNodeWithTag("sized-narrow").assertIsDisplayed()
        composeRule.onNodeWithTag("sized-wide").assertIsDisplayed()

        val narrow = composeRule.onNodeWithTag("sized-narrow").getBoundsInRoot()
        val wide = composeRule.onNodeWithTag("sized-wide").getBoundsInRoot()

        // `getBoundsInRoot()` returns a DpRect — left/top/right/bottom, no
        // `width` accessor. Derive it.
        val narrowDp = (narrow.right - narrow.left).value
        val wideDp = (wide.right - wide.left).value

        if (narrowDp < 110f || narrowDp > 130f) {
            throw AssertionError(
                "narrow width was ${narrowDp}dp, expected ~120dp from the size cascade. " +
                    "A value near the intrinsic text width means the modifier was dropped.",
            )
        }
        if (wideDp < 230f || wideDp > 250f) {
            throw AssertionError("wide width was ${wideDp}dp, expected ~240dp from the size cascade.")
        }
    }

    // accessibilityLabel — the ANDROID half, which had none.
    //
    // The cross-platform `accessibilityLabel` prop lowers per target: iOS
    // `.accessibilityLabel(...)`, Android
    // `Modifier.semantics { contentDescription = … }`. iOS has asserted its half
    // on-device since the a11y pass; Android asserted NOTHING — no
    // content-description query existed in this file at all — so the Compose
    // lowering was emit-locked only, and the capability matrix credits a11y
    // accordingly (0.15, "the Android side not device-asserted here").
    //
    // The assertion is differentiating in the same way the iOS one is: the
    // element is queried by its LABEL, never by its visible glyph "●". A
    // dropped or ignored `semantics` block leaves the node findable by text and
    // NOT by content description, so this fails rather than passing on a
    // coincidence.
    @Test
    fun accessibilityLabelReachesTheSemanticsTree() {
        composeRule.onNodeWithContentDescription("A11y status ready").assertIsDisplayed()
    }

    // The label is attached to the RIGHT node — the one rendering the glyph.
    //
    // This is the differentiating half. Asserting only that some node carries
    // the description would pass if the `semantics` block landed on a wrapper,
    // a sibling, or an empty spacer. Asserting that the node found BY THE LABEL
    // is also the node whose text is "●" pins the lowering to the element the
    // author annotated.
    //
    // (An earlier draft asserted `onNodeWithContentDescription("●")
    // .assertDoesNotExist()` instead. That is trivially true — the glyph was
    // never set as a description — so it proved nothing about the lowering.)
    @Test
    fun accessibilityLabelIsAttachedToTheAnnotatedElement() {
        composeRule
            .onNodeWithContentDescription("A11y status ready")
            .assertTextEquals("●")
    }

    @Test
    fun i18nTranslatedStringRendersConfiguredLocale() {
        composeRule.onNodeWithText("Greeting: Hallo!").assertIsDisplayed()
    }

    // i18n-row residuals — INTERPOLATION + PLURAL-RULE selection, driven by
    // the EXISTING count signal so no new controls were added:
    //   - "Hallo Vit!" proves {{name}} substitution from the values map IN
    //     the configured locale (a dropped interpolation renders the raw
    //     "Hallo {{name}}!"; a wrong-locale lookup renders "Hi Vit!").
    //   - The plural text follows count across the _other→_one→_other
    //     boundary as Increment fires: "0 Stücke" → "1 Stück" → "2 Stücke"
    //     (a broken plural selection sticks on one suffix — the exact
    //     failure the runtime bisect drives).
    @Test
    fun i18nInterpolationAndPluralsFollowCount() {
        composeRule.onNodeWithText("Hallo Vit!").assertExists()
        composeRule.onNodeWithText("0 Stücke").assertExists()
        tapIncrement()
        composeRule.waitForIdle()
        composeRule.onNodeWithText("1 Stück").assertExists()
        tapIncrement()
        composeRule.waitForIdle()
        composeRule.onNodeWithText("2 Stücke").assertExists()
    }

    // A four-category plural locale — the Android half of the iOS
    // `test_i18nFewAndManyPluralCategoriesFollowCount`. German only selects
    // `_one` or `_other`; the Polish table on the same count selects `_many`
    // for 0, `_one` for 1 and `_few` for 2. `_other` holds a fourth word
    // ("pliku"), so a fallback to `_other` is visible as a wrong label.
    @Test
    fun i18nFewAndManyPluralCategoriesFollowCount() {
        composeRule.onNodeWithText("0 plików").assertExists()
        composeRule.onNodeWithText("0 pliku").assertDoesNotExist()
        tapIncrement()
        composeRule.waitForIdle()
        composeRule.onNodeWithText("1 plik").assertExists()
        tapIncrement()
        composeRule.waitForIdle()
        composeRule.onNodeWithText("2 pliki").assertExists()
    }

    // Switching language at runtime — the Android half of the iOS
    // `test_i18nLocaleSwitchRetranslatesInPlace`. `i18n.locale.set('en')`
    // assigns the container's Compose-state `locale`, so every composable
    // reading t() recomposes with the English table.
    @Test
    fun i18nLocaleSwitchRetranslatesInPlace() {
        composeRule.onNodeWithText("Greeting: Hallo!").assertExists()
        composeRule.onNodeWithTag("i18n-locale").assertTextEquals("de")

        composeRule.onNodeWithTag("i18n-switch-en").performScrollTo().performClick()
        composeRule.waitForIdle()

        composeRule.onNodeWithText("Greeting: Hello!").assertExists()
        composeRule.onNodeWithText("Hi Vit!").assertExists()
        composeRule.onNodeWithText("Greeting: Hallo!").assertDoesNotExist()
        composeRule.onNodeWithTag("i18n-locale").assertTextEquals("en")
    }

    // Dark mode (useColorScheme) asserted in the REAL Compose semantics tree —
    // the Android half of the iOS `test_colorSchemeTracksSimulatorAppearance`.
    //
    // KNOWN GAP, deliberately not fixed here: this asserts only the LIGHT
    // theme, and takes whatever theme the emulator happens to be in. A
    // `colorScheme` that was a baked "light" constant passes it exactly as a
    // live `isSystemInDarkTheme()` read does, so it cannot fail for the
    // regression it exists to catch. The iOS side now runs both appearances as
    // two CI legs; the Android equivalent needs `adb shell cmd uimode night
    // yes|no` plus an instrumentation argument for the expectation, which is
    // not verifiable on a machine without an Android SDK — so it is stated
    // rather than guessed at inside a required gate. The
    // shared Counter.tsx has `const colorScheme = useColorScheme()` and renders
    // `<Text>Theme: {colorScheme}</Text>`; PMTC emits
    // `val colorScheme = if (isSystemInDarkTheme()) "dark" else "light"` +
    // `Text(text = "Theme: ${colorScheme}")`. The default instrumentation
    // environment is the light theme, so the node reads "Theme: light" — that
    // the SAME source produces this on Compose is the "one shared codebase →
    // both platforms" proof for the color-scheme read.
    @Test
    fun colorSchemeReadsLightAppearance() {
        composeRule.onNodeWithText("Theme: light").assertIsDisplayed()
    }

    // useScreenOrientation + useSafeArea: `AndroidOrientationProbe` and
    // `AndroidSafeAreaProbe` were named by the emit and defined nowhere on a
    // real build, so this whole app would not compile. Reaching this test at all
    // proves they resolve; the assertions prove they read the live platform.
    // The inset is asserted with `waitUntil` because `rootWindowInsets` is null
    // until the window attaches — the probe's layout listener must bump the
    // Compose state for the text to flip, which is the reactivity half.
    @Test
    fun displayProbesReadTheLivePlatform() {
        composeRule.onNodeWithText("Orientation: portrait").assertIsDisplayed()
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("Inset: top").fetchSemanticsNodes().isNotEmpty()
        }
    }

    // Rotation moves the reported orientation. The Activity is recreated (no
    // `configChanges`), so this proves the fresh probe reads the new display,
    // not a stale value; restoring portrait leaves the shared emulator as found.
    @Test
    fun orientationFollowsRotation() {
        composeRule.activityRule.scenario.onActivity {
            it.requestedOrientation = android.content.pm.ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
        }
        composeRule.waitUntil(timeoutMillis = 15_000) {
            composeRule.onAllNodesWithText("Orientation: landscape").fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.activityRule.scenario.onActivity {
            it.requestedOrientation = android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        }
        composeRule.waitUntil(timeoutMillis = 15_000) {
            composeRule.onAllNodesWithText("Orientation: portrait").fetchSemanticsNodes().isNotEmpty()
        }
    }

    // Platform-probe hooks (useDeviceInfo / useWakeLock / useDeviceMotion /
    // useSpeech / useAudioRecorder / useBluetooth). Their engines
    // (`AndroidDeviceProbe`, `AndroidScreenKeeper`, `AndroidMotionSource`,
    // `AndroidSpeechSynth`, `AndroidRecordingEngine`,
    // `AndroidBluetoothScanner`) were named by the emit and defined nowhere on
    // a real build, so this whole app did not compile. Reaching these tests at
    // all proves they resolve; each assertion proves the engine reads or drives
    // the LIVE platform rather than a baked value.
    @Test
    fun deviceInfoProbeReadsTheLivePlatform() {
        composeRule.onNodeWithTag("probe-info").performScrollTo()
            .assertTextEquals("Info: android-touch")
    }

    // The platform half, not just the state: FLAG_KEEP_SCREEN_ON on the
    // Activity's own window is what keeps a real screen lit.
    @Test
    fun wakeLockSetsAndClearsTheWindowFlag() {
        fun flagged(): Boolean {
            var f = false
            composeRule.activityRule.scenario.onActivity {
                f = it.window.attributes.flags and
                    android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON != 0
            }
            return f
        }
        composeRule.onNodeWithTag("probe-wake").performScrollTo().performClick()
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("Awake: on").fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.waitUntil(timeoutMillis = 10_000) { flagged() }
    }

    // Accelerometer samples flow through SensorManager into Compose state.
    // The emulator's virtual accelerometer reports gravity on whichever axis is
    // up (y when upright, x in landscape, z face-up), so the row tests the
    // vector's magnitude: it can only exceed 1 if a real SensorEvent arrived.
    @Test
    fun deviceMotionDeliversSensorSamples() {
        composeRule.onNodeWithTag("probe-motion").performScrollTo().performClick()
        try {
            composeRule.waitUntil(timeoutMillis = 20_000) {
                composeRule.onAllNodesWithText("Motion: on-sampled").fetchSemanticsNodes().isNotEmpty()
            }
        } catch (e: androidx.compose.ui.test.ComposeTimeoutException) {
            // Re-assert so the failure names the ACTUAL row text ("Motion: on-idle"
            // = started but no sample arrived; "off-idle" = start() refused).
            composeRule.onNodeWithTag("probe-motion-state").assertTextEquals("Motion: on-sampled")
        }
    }

    // TextToSpeech initialises asynchronously; a speak before it is ready is
    // held, and an engine-less device must report unsupported rather than
    // crash. Either way the tap must not throw and the row must settle.
    @Test
    fun speechSynthInitialisesAndSpeaks() {
        composeRule.onNodeWithTag("probe-speak").performScrollTo().performClick()
        composeRule.waitUntil(timeoutMillis = 15_000) {
            composeRule.onAllNodesWithText("Speech: supported").fetchSemanticsNodes().isNotEmpty()
        }
    }

    // Recording needs RECORD_AUDIO. Granted here through the shell; the engine
    // must then start a real MediaRecorder and the state must flip.
    @Test
    fun audioRecorderStartsOnceMicrophoneIsGranted() {
        grant(android.Manifest.permission.RECORD_AUDIO)
        composeRule.onNodeWithTag("probe-record").performScrollTo().performClick()
        composeRule.waitUntil(timeoutMillis = 15_000) {
            composeRule.onAllNodesWithText("Recording: on").fetchSemanticsNodes().isNotEmpty()
        }
    }

    // BLE discovery through the platform scanner. The emulator ships a virtual
    // BLE controller that is OFF by default, so this drives both real outcomes:
    // a scan while the radio is off must land in the error channel (row stays
    // idle, no throw), and once the radio is on the SAME tap must reach
    // `BluetoothLeScanner.startScan` and flip the row to scanning. The runtime
    // permission is granted through the shell first, otherwise the engine
    // (correctly) raises the system permission prompt over the app.
    @Test
    fun bluetoothScanFollowsTheAdapterState() {
        val instr = InstrumentationRegistry.getInstrumentation()
        grant(android.Manifest.permission.BLUETOOTH_SCAN)
        val adapter = (instr.targetContext.getSystemService(Context.BLUETOOTH_SERVICE)
            as android.bluetooth.BluetoothManager).adapter
        shell("cmd bluetooth_manager disable")
        composeRule.waitUntil(timeoutMillis = 30_000) { !adapter.isEnabled }

        composeRule.onNodeWithTag("probe-scan").performScrollTo().performClick()
        composeRule.onNodeWithTag("probe-bt-state").performScrollTo()
            .assertTextEquals("Bluetooth: available-idle")

        shell("cmd bluetooth_manager enable")
        composeRule.waitUntil(timeoutMillis = 60_000) { adapter.isEnabled }
        composeRule.onNodeWithTag("probe-scan").performScrollTo().performClick()
        composeRule.waitUntil(timeoutMillis = 15_000) {
            composeRule.onAllNodesWithText("Bluetooth: available-scanning").fetchSemanticsNodes().isNotEmpty()
        }
    }

    // FFI escape hatch (useNativeModule) asserted in the REAL Compose
    // semantics tree — the Android half of the iOS
    // `test_userDefinedNativeModuleRunsOnDevice`. The shared Counter.tsx has
    // `const device = useNativeModule<{ platformName(): string }>('DeviceInfo')`
    // and renders `<Text>Device: {device.platformName()}</Text>`; PMTC emits
    // `val deviceCtx = LocalContext.current` +
    // `val device = remember { DeviceInfo(deviceCtx) }` +
    // `Text(text = "Device: ${device.platformName()}")`, where `DeviceInfo` is
    // `app/src/main/kotlin/com/pyreon/DeviceInfo.kt` — ordinary app code the
    // framework has never heard of.
    //
    // DIFFERENTIATING: the value is "Android" while the iOS sibling renders
    // "iOS" from its own Swift class, so neither string could have been baked
    // in by the compiler — the SAME shared source resolves to a DIFFERENT
    // app-provided implementation per platform, which is the whole point of
    // the escape hatch. It is also load-bearing at BUILD time: a regressed
    // lowering would fail `assembleDebug` rather than render wrong text.
    @Test
    fun userDefinedNativeModuleRunsOnDevice() {
        composeRule.onNodeWithText("Device: Android").assertIsDisplayed()
    }

    // ui-system (rocketstyle) lowering asserted in the REAL Compose semantics
    // tree — the Android half of `test_rocketstyleComponentRendersAndFlipsOnDevice`,
    // and the LOAD-BEARING half of this pair.
    //
    // Compose has no text-colour modifier, so a reactive dimension colour has to
    // be threaded as a `Text(color = if (cond) A else B)` CONSTRUCTOR ARG. It
    // used to fall through to the container path and be dropped with a warning,
    // while iOS rendered it. This build proves the Compose arg is real and
    // TYPE-CORRECT — a wrong arg name or type fails `assembleDebug` before the
    // test runs. It does NOT prove the colour is present (a missing colour also
    // compiles); presence is locked by the emit test.
    @Test
    fun rocketstyleComponentRendersAndFlipsOnDevice() {
        composeRule.onNodeWithText("Badge: ok").assertIsDisplayed()
        repeat(3) { tapIncrement() }
        composeRule.waitForIdle()
        composeRule.onNodeWithText("Badge: warn").assertIsDisplayed()
    }

    // Tier-2 state machine (createMachine) asserted in the REAL Compose
    // semantics tree — the Android half of the iOS
    // `test_stateMachineTransitionsOnTap`. The shared Counter.tsx has
    // `const power = createMachine({ initial: 'off', … })`, renders
    // `<Text>Power: {power()}</Text>`, and a Toggle button calls
    // `power.send('TOGGLE')`; PMTC emits `val power = remember { PyreonMachine(
    // initial = "off", …) }` + `Text(text = "Power: ${power()}")` +
    // `Button(onClick = { power.send("TOGGLE") })`. PyreonMachine backs its
    // state with `mutableStateOf`, so `send` recomposes.
    //
    // DIFFERENTIATING: launch shows the initial "Power: off"; a click on
    // "Toggle Power" applies the off --TOGGLE--> on transition and the node
    // becomes "Power: on" (a dropped/broken machine would stay "off").
    @Test
    fun stateMachineTransitionsOnTap() {
        composeRule.onNodeWithText("Power: off").performScrollTo().assertIsDisplayed()
        composeRule.onNodeWithText("Toggle Power").performScrollTo().performClick()
        composeRule.onNodeWithText("Power: on").performScrollTo().assertIsDisplayed()
    }

    // M2.7 — ANIMATIONS (<Transition show>) asserted in the REAL Compose
    // semantics tree — the Android half of the iOS
    // `test_transitionAnimatesShowHide`. The shared Counter.tsx has
    // `<Transition show={() => boxVisible()}><Text>Animated Box</Text>
    // </Transition>` + a Toggle Box button; PMTC emits `AnimatedVisibility(
    // visible = boxVisible) { Text(text = "Animated Box") }`. The compose test
    // rule advances the clock through the enter/exit animations before each
    // assertion, so `assertDoesNotExist` sees the post-exit tree.
    //
    // DIFFERENTIATING: launch shows "Animated Box"; a Toggle Box click hides it
    // (AnimatedVisibility exit → removed); a second click brings it back.
    @Test
    fun transitionAnimatesShowHide() {
        composeRule.onNodeWithText("Animated Box").performScrollTo().assertIsDisplayed()
        composeRule.onNodeWithText("Toggle Box").performScrollTo().performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithText("Animated Box").assertDoesNotExist()
        composeRule.onNodeWithText("Toggle Box").performScrollTo().performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithText("Animated Box").performScrollTo().assertIsDisplayed()
    }

    // M4.5 — the ASYNC-AWAIT LOWERING asserted in the REAL Compose semantics
    // tree (the Android half of the iOS `test_biometricAsyncGateRunsOnDevice`).
    // The shared Counter.tsx has an Unlock button whose handler is `async () =>
    // { const ok = await bio.authenticate('Unlock'); lockStatus.set(ok ?
    // 'unlocked' : 'denied') }`; PMTC wraps it in `Button(onClick = {
    // pyreonAsyncScope.launch { val ok = bio.authenticate("Unlock"); lockStatus
    // = … } })` + a composable-top `val pyreonAsyncScope =
    // rememberCoroutineScope()`. A Kotlin suspend call carries no `await`
    // keyword — the coroutine provides the context.
    //
    // DETERMINISTIC: the emulator has no enrolled biometric, so the real
    // BiometricManager check reports it unavailable and `authenticate` resolves
    // `false` without showing a prompt. The observable outcome is "Lock: denied",
    // produced from INSIDE the launched coroutine after the suspend call
    // returned. (The enrolled paths, accept and reject, are
    // BiometricPromptInstrumentedTest, driven by scripts/biometric-device-test.sh.)
    //   (1) launch shows the initial "Lock: idle";
    //   (2) a click on Unlock runs the coroutine and flips the text to
    //       "Lock: denied".
    // `waitUntil` bridges the coroutine dispatch — a dropped async scope (or a
    // flip that never re-rendered) would leave "Lock: idle".
    // M3.4 — the image picker's composable-scope launcher registers and the app
    // renders, on a REAL emulator.
    //
    // WHAT THIS PROVES (and it is the load-bearing half of the Android emit):
    // `useImagePicker()` emits `picker.launcher = rememberLauncherForActivityResult(
    // ActivityResultContracts.PickVisualMedia()) { … }` at COMPOSITION scope.
    // ActivityResult registration is exactly where this shape fails — registering
    // once the host is RESUMED throws, and a mis-wired call crashes the activity
    // at composition. So "the counter composes and Photo: idle is displayed"
    // means the launcher registered cleanly against a real ComponentActivity.
    //
    // WHAT IT DELIBERATELY DOES NOT DO: tap Pick Photo. Unlike iOS's PHPicker
    // (an in-process sheet XCUITest can drive and dismiss — see
    // `test_imagePickerPresentsAndCancelFlowsBackOnDevice`, which asserts the
    // full present→cancel→"Photo: cancelled" round trip), Android's
    // PickVisualMedia launches a SEPARATE system activity that the Compose test
    // framework cannot reach or dismiss — it would leave the app backgrounded
    // (the Android form of the modal-wedge that cascades launch failures) and,
    // on an AOSP emulator image without the photo-picker module, could
    // ActivityNotFound outright. Driving it needs UiAutomator, which is not
    // worth destabilising a REQUIRED device gate for. So the honest split is:
    // iOS = full behavioural round trip; Android = registration + render.
    @Test
    fun imagePickerLauncherRegistersOnDevice() {
        composeRule.onNodeWithText("Photo: idle").performScrollTo().assertIsDisplayed()
        // The trigger exists and is reachable — the button the launcher backs.
        composeRule.onNodeWithText("Pick Photo").performScrollTo().assertIsDisplayed()
    }

    // M3.8 — the file picker's composable-scope OpenDocument launcher registers
    // and the app renders, on a REAL emulator. Same rationale as the image
    // picker: `useFilePicker()` emits `files.launcher =
    // rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { … }`
    // at COMPOSITION scope, and a mis-wired ActivityResult registration crashes
    // the activity at composition — so "the counter composes and File: idle is
    // displayed" means the OpenDocument launcher registered cleanly against a
    // real ComponentActivity, and the two conditional androidx.activity imports
    // resolved.
    //
    // Like the image picker's Android test, this asserts REGISTRATION + RENDER,
    // not the pick round trip: OpenDocument launches a separate system activity
    // the Compose test framework cannot drive or dismiss. The full present →
    // cancel → re-render round trip is iOS-proven
    // (`test_filePickerPresentsAndCancelFlowsBackOnDevice`).
    @Test
    fun filePickerLauncherRegistersOnDevice() {
        composeRule.onNodeWithText("File: idle").performScrollTo().assertIsDisplayed()
        // The trigger exists and is reachable — the button the launcher backs.
        composeRule.onNodeWithText("Pick File").performScrollTo().assertIsDisplayed()
    }

    // Core-UI row closure, ANDROID halves — the iOS device assertions for
    // Toggle/Modal/Scroll landed in the Core-UI-row PR (#2593) with the
    // Android halves disclosed as follow-ups; these are those follow-ups
    // (Link's lives in RouterDemoInstrumentedTest — it needs the router app).
    //
    // Toggle → Compose `Switch`. TWO load-bearing claims:
    //   (1) `onNodeWithTag("core-toggle")` finds the Switch AT ALL — the
    //       `data-testid` used to be silently DROPPED by emitKotlinToggle
    //       (a special-case emitter returning before the generic modifier
    //       tail, the exact <Link> bug class from #2593 in its Toggle
    //       sibling; the Swift half already chained its modifiers). A
    //       reverted emit fix makes this line fail with "could not find
    //       node with tag".
    //   (2) a real coordinate click on the Switch flips the signal and the
    //       derived state Text re-renders "switch off" → "switch on" —
    //       Switch → onCheckedChange → signal write → recomposition.
    // The state Text is asserted via its semantics text (assertTextEquals),
    // which does not require on-screen visibility — the Counter column
    // overflows shorter profiles and the ROOT is not scrollable, so
    // visibility-dependent assertions on tail elements would be
    // device-profile-dependent (the flake class this gate documents).
    @Test
    fun toggleFlipsObservableStateOnDevice() {
        composeRule.onNodeWithTag("core-toggle-state").assertTextEquals("switch off")
        // Semantics action for the same fold reason as the modal-open and
        // reset-zone (the Switch sits low in the overflowing column; a real
        // click passed on Android 15 and missed on API 33).
        composeRule
            .onNodeWithTag("core-toggle")
            .performSemanticsAction(SemanticsActions.OnClick)
        composeRule.onNodeWithTag("core-toggle-state").assertTextEquals("switch on")
    }

    // Modal → Compose `Dialog`, composed inside `if (sheetOpen) { … }` — so
    // the body's EXISTENCE is the assertion: absent at launch (the branch is
    // not composed), present after open (Dialog window mounts), absent again
    // after close. This is the Android half of the iOS
    // `test_modalPresentsAndDismisses`; note the Kotlin emit was ALREADY
    // correct (Compose composes a Dialog node — no presentation-anchor
    // requirement, unlike SwiftUI's `.sheet`, whose `EmptyView()` anchor bug
    // #2593 fixed), so this test pins the working behaviour rather than a fix.
    // The OPEN button sits at the very bottom of the overflowing column, and
    // its reachability by COORDINATES is API-level-dependent even at a fixed
    // resolution: Android 15 (local AVD) is forced edge-to-edge, so the
    // content window is taller and a real click landed; CI's API-33 image is
    // not, the effective viewport is shorter, and the same click landed dead
    // — the Dialog never opened ("The component is not displayed!", CI-only).
    // performSemanticsAction(OnClick) invokes the button's click semantics
    // directly — no coordinates, no window geometry — so the claim under
    // test (open → Dialog composes → close → gone, all through state) is
    // asserted independently of the device profile. Coordinate-level tapping
    // is proven elsewhere (the Toggle click here; the whole iOS half).
    @Test
    fun modalPresentsAndDismissesOnDevice() {
        composeRule.onNodeWithTag("core-modal-body").assertDoesNotExist()
        composeRule
            .onNodeWithTag("core-modal-open")
            .performSemanticsAction(SemanticsActions.OnClick)
        composeRule.onNodeWithTag("core-modal-body").assertIsDisplayed()
        // The close button lives INSIDE the Dialog window (centered, always
        // visible) — a real coordinate click is reliable there.
        composeRule.onNodeWithTag("core-modal-close").performClick()
        composeRule.onNodeWithTag("core-modal-body").assertDoesNotExist()
    }

    // Scroll → `Column(Modifier.verticalScroll(rememberScrollState()))`.
    // `hasScrollAction()` asserts the verticalScroll modifier is LIVE in the
    // semantics tree (a plain Column has no scroll action — a dropped
    // modifier is visible), and the child stays individually queryable
    // inside it. Existence-based on purpose: the Scroll section sits below
    // the fold on the pixel_6 profile and the root column is not
    // scrollable, so `assertIsDisplayed` here would encode the device
    // profile, not the product.
    @Test
    fun scrollContainerExposesLiveScrollSemantics() {
        composeRule.onNodeWithTag("core-scroll").assertExists().assert(hasScrollAction())
        composeRule
            .onNodeWithTag("core-scroll-child")
            .assertExists()
            .assertTextEquals("Scrolled child")
    }

    @Test
    fun biometricAsyncGateRunsOnDevice() {
        composeRule.onNodeWithText("Lock: idle").performScrollTo().assertIsDisplayed()
        composeRule.onNodeWithText("Unlock").performScrollTo().performClick()
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodesWithText("Lock: denied").fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithText("Lock: denied").performScrollTo().assertIsDisplayed()
        composeRule.onNodeWithText("Lock: idle").assertDoesNotExist()
    }

    // Maps/geolocation row — the ANDROID device proof (the row's Android half
    // was compile-only: `geo.start()` read an EMPTY registry on every real
    // device until rememberPyreonGeolocation self-installed the
    // LocationManager source). Fully self-contained: the test grants
    // ACCESS_FINE_LOCATION + the mock-location appop through UiAutomation
    // (the wm-resize pattern), registers a TEST GPS provider, taps Locate
    // (semantics action — the geo section sits below the API-33 fold), and
    // injects fixes INSIDE the wait loop (a single fix can race the
    // listener registration). "Geo: 37.422" can only render if the watch
    // started, the platform LocationManager delivered the fix through
    // AndroidLocationSource, and the Compose state re-rendered — the exact
    // chain the iOS simctl-location twin proves.
    @Test
    fun geolocationDeliversMockGpsFixEndToEnd() {
        val instr = InstrumentationRegistry.getInstrumentation()
        val pkg = instr.targetContext.packageName
        grant(android.Manifest.permission.ACCESS_FINE_LOCATION)
        shell("appops set $pkg android:mock_location allow")
        // The device's MASTER location switch must be ON, or the runtime's
        // provider pick dead-ends: with location globally off,
        // isProviderEnabled(GPS) reports false even for an added+enabled
        // TEST provider, AndroidLocationSource errors "no location provider
        // enabled", and no fix can ever arrive. CI emulator images ship with
        // location OFF (a local emulator that happens to have it on is what
        // let this test pass locally while failing every CI run — reproduced
        // exactly by flipping the local switch off). The test owns this
        // precondition like it owns the permission + mock-location appop.
        shell("cmd location set-location-enabled true")
        // The appop grant is asynchronous-ish through the shell — poll until
        // addTestProvider stops throwing SecurityException rather than sleeping.
        val lm =
            instr.targetContext.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        composeRule.waitUntil(timeoutMillis = 10_000) {
            try {
                try {
                    lm.removeTestProvider(LocationManager.GPS_PROVIDER)
                } catch (_: Exception) {}
                lm.addTestProvider(
                    LocationManager.GPS_PROVIDER,
                    false, false, false, false, true, true, true,
                    ProviderProperties.POWER_USAGE_LOW,
                    ProviderProperties.ACCURACY_FINE,
                )
                lm.setTestProviderEnabled(LocationManager.GPS_PROVIDER, true)
                true
            } catch (_: SecurityException) {
                false
            }
        }
        // State-verify the EXACT precondition the runtime checks before it
        // registers: the GPS provider must read enabled (test provider on +
        // master switch on). Tapping Locate before this holds races the
        // shell-command settle and reproduces the dead-end.
        composeRule.waitUntil(timeoutMillis = 10_000) {
            lm.isProviderEnabled(LocationManager.GPS_PROVIDER)
        }

        var lastPushError: String? = null
        composeRule.onNodeWithText("Locate").performSemanticsAction(SemanticsActions.OnClick)

        try {
            composeRule.waitUntil(timeoutMillis = 20_000) {
                val fix =
                    Location(LocationManager.GPS_PROVIDER).apply {
                        latitude = 37.4220
                        longitude = -122.0840
                        accuracy = 5f
                        time = System.currentTimeMillis()
                        elapsedRealtimeNanos = SystemClock.elapsedRealtimeNanos()
                    }
                try {
                    lm.setTestProviderLocation(LocationManager.GPS_PROVIDER, fix)
                } catch (e: Exception) {
                    // RECORD it. Swallowing this made a failed PUSH and an app
                    // that never rendered look identical in the message below —
                    // and the message is the only artifact a CI-only failure
                    // leaves. Observed 2026-08-27: both provider preconditions
                    // read true and the readout stayed empty, which narrows to
                    // exactly these two causes and could not be told apart.
                    lastPushError = e.toString()
                }
                composeRule
                    .onAllNodesWithText("Geo: 37.422", substring = true)
                    .fetchSemanticsNodes()
                    .isNotEmpty()
            }
        } catch (e: androidx.compose.ui.test.ComposeTimeoutException) {
            // A CI-only failure's message IS the artifact — carry the observed
            // state instead of a bare "condition not satisfied": the rendered
            // Geo text plus the two provider preconditions, so the next remote
            // failure names its cause in one round.
            val geoTexts =
                try {
                    composeRule
                        .onAllNodesWithText("Geo", substring = true)
                        .fetchSemanticsNodes()
                        .joinToString(" | ") { n ->
                            n.config.getOrNull(androidx.compose.ui.semantics.SemanticsProperties.Text)
                                ?.joinToString() ?: "<no text>"
                        }
                } catch (_: Throwable) {
                    "<semantics read failed>"
                }
            throw AssertionError(
                "geo fix never rendered — observed: [$geoTexts], " +
                    "gpsProviderEnabled=${lm.isProviderEnabled(LocationManager.GPS_PROVIDER)}, " +
                    "locationEnabled=${lm.isLocationEnabled}, " +
                    "lastPushError=${lastPushError ?: "<none — every setTestProviderLocation succeeded>"}",
                e,
            )
        } finally {
            try {
                lm.setTestProviderEnabled(LocationManager.GPS_PROVIDER, false)
                lm.removeTestProvider(LocationManager.GPS_PROVIDER)
            } catch (_: Exception) {}
        }
    }

    // Render props on-device — the Android half of the iOS
    // `test_renderPropsRenderAndTrackState`. `Tally` (shared Counter.tsx) takes
    // a REQUIRED function-as-children render prop and an OPTIONAL `footer`
    // view slot, and is rendered twice at the bottom of the page: once with a
    // BLOCK-bodied callback and no footer, once with an expression callback and
    // the footer. Exactly ONE footer must exist (the omitted nullable lambda
    // renders nothing), and the callbacks must re-run with the parent's state,
    // the block's early-return branch flipping when `count` crosses 2.
    // `assertExists` rather than `assertIsDisplayed`: the rows sit below the
    // fold, and the scroll column composes them regardless.
    @Test
    fun renderPropsRenderAndTrackState() {
        composeRule.onNodeWithTag("rp-block").assertExists().assertTextEquals("rp small 0")
        composeRule.onNodeWithTag("rp-plain").assertTextEquals("rp plain 0")
        composeRule.onAllNodesWithTag("rp-footer").assertCountEquals(1)

        repeat(3) { tapIncrement() }
        composeRule.waitForIdle()

        composeRule.onNodeWithTag("rp-block").assertTextEquals("rp big 6")
        composeRule.onNodeWithTag("rp-plain").assertTextEquals("rp plain 3")
    }

    // setTimeout on device — the Compose twin of iOS `test_setTimeoutFiresOnTheMainThread`: `PyreonTimers` posts the
    // callback to the main looper's Handler, and its state write recomposes the row.
    @Test
    fun setTimeoutFiresOnTheMainThread() {
        composeRule.onNodeWithTag("timer-arm").performScrollTo().performClick()
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("Timer: fired").fetchSemanticsNodes().isNotEmpty()
        }
    }

    // effect() on device — the Compose twin of iOS `test_effectReRunsOnPropChangeAndCleansUpFirst`. `EffectEcho`'s
    // effect runs in a `DisposableEffect(count)`: each Increment changes the key, so Compose disposes the previous
    // run (its cleanup counts) and starts the next. Three taps → `echo 30 / cleanups 3`.
    @Test
    fun effectReRunsOnPropChangeAndCleansUpFirst() {
        composeRule.onNodeWithTag("effect-echo").assertExists().assertTextEquals("echo 0 / cleanups 0")

        repeat(3) { tapIncrement() }
        composeRule.waitForIdle()

        composeRule.onNodeWithTag("effect-echo").assertTextEquals("echo 30 / cleanups 3")
    }
}
