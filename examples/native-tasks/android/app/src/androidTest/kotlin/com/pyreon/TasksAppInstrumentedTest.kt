// TasksAppInstrumentedTest — launch + auth-gate + store mutation +
// typed-params smoke for the Android tasks showcase. Mirror of:
//   - iOS:     `native-tasks/ios/UITests/PyreonTasksUITests.swift`
//   - Counter: `native-counter-android/.../CounterInstrumentedTest.kt` (#1454)
//   - Router:  `native-router-demo-android/.../RouterDemoInstrumentedTest.kt` (#1455)
//
// Proves at real-Emulator scope, against the STORE-BACKED TasksApp
// source (Gap 4 closure — see the header of
// `examples/native-tasks/src/TasksApp.tsx`):
//
//   - App launches → login page renders
//   - Typing a username + Continue flips the store's auth flag and
//     navigates to /tasks — the per-route `beforeEnter` guard reads
//     the SAME `mutableStateOf`-backed store object and admits the route
//   - Typing a title + Add appends to the STORE's task list (cross-
//     screen state — the exact thing `rememberPyreonStorage` could NOT
//     provide, being per-composable) and the keyed list re-renders
//   - "Open task 1" navigates to /tasks/:id — typed-params route:
//     the dispatcher constructs `TaskDetailPageParam(id = ...)` from
//     the matched segment (also auth-gated)
//   - "Back to tasks" returns, "Logout" flips the flag back and lands
//     on /login — the gate re-engages
//
// data-testid attrs in the SHARED `examples/native-tasks/src/TasksApp.tsx`
// compile to `Modifier.testTag(...)` on the Compose node; this test
// queries via `onNodeWithTag(...)`.
//
// Status: advisory CI gate. Runs on the `native-device`-labelled PR
// path + nightly schedule via the Android Emulator runner action.

package com.pyreon

import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.swipe
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.performMouseInput
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import androidx.test.uiautomator.By
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.hasAnyDescendant
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.printToString
import androidx.compose.ui.test.assertContentDescriptionContains
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.pinch
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import android.os.SystemClock
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.click
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.assert
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.pyreon.runtime.PyreonToast
import com.pyreon.runtime.PyreonWebViewRendering
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class TasksAppInstrumentedTest {
    @get:Rule
    val composeRule = createAndroidComposeRule<MainActivity>()

    /**
     * Turn OFF the toast auto-dismiss for the duration of the test.
     *
     * `PyreonToast.add` schedules its dismissal as `scope.launch { delay(ttl) }`
     * on `Dispatchers.Main` — a pending main-thread coroutine, which is exactly
     * what Compose's `waitForIdle` waits on. Every action after a toast
     * (`performClick`, `performScrollTo`, `assertTextEquals` — they all sync on
     * idle) therefore blocks until that delay resolves. This screen toasts on
     * schema-submit and on save, in the middle of a long interaction sequence.
     *
     * `0` means "keep until dismissed", which the runtime already supports and
     * which is a TEST-ENVIRONMENT control rather than a product change: a 4s
     * auto-dismiss is correct for a user and is only a hazard against a harness
     * that synchronises on main-thread quiescence.
     *
     * Stated honestly: this removes a known hazard of exactly the shape that
     * produced `ComposeTimeoutException after 10000 ms` (Compose's default
     * `waitForIdle` budget — every explicit wait in this file is 15s or 20s, so
     * the timeout was an internal idle-sync, not one of ours). It is NOT
     * confirmed to be that failure's cause; the diagnostic below exists so the
     * next occurrence says which node and what the tree looked like, instead of
     * costing another round of guessing.
     */
    @Before
    fun shortenToastAutoDismiss() {
        // NOT 0. `PyreonToast.add` reads `if (ttl > 0)` and 0 documents as
        // "keeps it until dismissed" — so setting 0 to REMOVE the pending
        // dismissal instead makes every toast permanent, and a permanent toast
        // is its own Compose window. I set 0 here on an explicitly unconfirmed
        // theory and it was the opposite of the intent; read the API before
        // configuring it.
        //
        // 1ms keeps the goal (no multi-second `delay` for `waitForIdle` to sit
        // behind) without leaving anything on screen.
        PyreonToast.defaultDurationMillis = 1
    }

    /**
     * Keep the soft keyboard out of this window for the whole test.
     *
     * The host pads its content for `safeDrawing`, which includes the keyboard:
     * when the keyboard shows, the page loses its lower third (883 px of 2400
     * on the CI profile). `performTextInput` returns as soon as the text is
     * set; the keyboard arrives later, on its own schedule, and Compose's idle
     * sync does not wait for it. A `performScrollTo()` that ran before that saw
     * the tall page and scrolled nothing; by the time `performClick()` ran the
     * button lay outside the scroller's viewport (`boundsInRoot` empty), and a
     * click on a clipped node does nothing. The test then timed out one line
     * later with the page unchanged:
     *
     *  - "tag='req-upload-parts' expected='Parts: note=…'", node text 'Parts:
     *    none' (three runs);
     *  - "after tasks-select (/tasks -> /select) | tag='select-page' not
     *    displayed | ROUTER SAID: nothing", still on /tasks — the keyboard
     *    raised by typing the login name landed on the NEXT page (three runs,
     *    always a button in the lower half of the columns).
     *
     * Reproduced on an API 33 emulator without a hardware keyboard by scrolling
     * before typing and clicking once the keyboard was up: 3 of 3 runs failed
     * with exactly that text; 3 of 3 passed with this flag. An emulator WITH a
     * hardware keyboard never shows the soft one, which is why these tests
     * always passed locally.
     *
     * `FLAG_ALT_FOCUSABLE_IM` tells the window manager this window does not use
     * an input method, so none is shown for it. Typing is unaffected:
     * `performTextInput` writes through the field's semantics action and
     * `input text` delivers key events, neither of which needs the keyboard.
     * What this gives up: no test here sees the layout with the keyboard up.
     */
    @Before
    fun keepSoftKeyboardOut() {
        composeRule.runOnUiThread {
            composeRule.activity.window.addFlags(android.view.WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM)
        }
    }

    /** The keyboard's height in the window insets right now (0 when it is not shown). */
    private fun softKeyboardHeight(): Int = composeRule.runOnUiThread {
        ViewCompat.getRootWindowInsets(composeRule.activity.window.decorView)
            ?.getInsets(WindowInsetsCompat.Type.ime())?.bottom ?: 0
    }

    /**
     * The contract [keepSoftKeyboardOut] exists for, checked on the device:
     * typing into a field leaves the page as tall as it was. Without the flag
     * the keyboard arrives within this window on an emulator that has no
     * hardware keyboard (the CI profile) and the assertion names its height.
     * A NEGATIVE needs a bounded window to look in; this one ends as soon as a
     * keyboard is seen.
     */
    @Test
    fun typingLeavesTheSoftKeyboardOutOfTheLayout() {
        val heightBefore = composeRule.onRoot().fetchSemanticsNode().size.height
        composeRule.onNodeWithTag("login-username").performTextInput("abcde")
        val deadline = SystemClock.uptimeMillis() + 3_000
        var seen = 0
        while (seen == 0 && SystemClock.uptimeMillis() < deadline) {
            seen = softKeyboardHeight()
            if (seen == 0) SystemClock.sleep(50)
        }
        assertTrue(
            "typing brought up a soft keyboard $seen px tall: it resizes the page under every later scroll and click",
            seen == 0,
        )
        val heightAfter = composeRule.onRoot().fetchSemanticsNode().size.height
        assertTrue("the page changed height while typing ($heightBefore -> $heightAfter px)", heightBefore == heightAfter)
        composeRule.onNodeWithTag("login-username").assertTextContains("abcde")
    }

    /**
     * Draw the hosted WebViews on a software layer for this run.
     *
     * The gallery composes three hardware-accelerated flow WebViews below its
     * charts. On the SwiftShader emulator CI uses, that intermittently leaves
     * the WHOLE window unpainted. Every chart capture then reads pure white
     * ("gal-datazoom showed no red bar", "gal-map did not paint",
     * "gal-visualmap did not paint", "roaming map did not pan … 0 px painted").
     * A capture of the root and a UiAutomation screenshot are white too, so
     * no single chart host is at fault, and a longer wait does not help: the
     * window stayed white for the full 10s every time.
     *
     * Measured locally on an API 33 pixel_6 emulator with fresh boots: 5 of 10
     * runs failed with hardware WebViews, 0 of 10 with this flag. The flow
     * WebView assertions later in this test still pass, because the page and
     * its bridge do not depend on the layer type. See
     * `PyreonWebViewRendering`.
     */
    @Before
    fun softwareWebViewsOnTheEmulator() {
        PyreonWebViewRendering.softwareLayer = true
    }

    /**
     * Post-click text assertions on the toolkit screen race state that
     * crosses an async boundary Compose's idle-sync does not track — the
     * Pyreon runtime's dispatch, the router-driven url-state write (which
     * briefly remounts the page, so the node can be ABSENT, not just
     * stale), and the live WebView on this same screen keeping the frame
     * clock busy. Poll tag+text the same way the fetch/bridge waits above
     * do, then assert once so a real failure still reads well.
     *
     * Round-5 lesson: the first CI run raced the machine toggle
     * ("on"), the rerun got further and raced the url-state write
     * ("done", toolkit-filter not found mid-remount) — one class, two
     * lines. Fix the class, not the line.
     */
    /**
     * Tap the hosted flow at the centre of its LAYOUT. `performTouchInput`'s
     * `center` is the centre of the VISIBLE part, so a WebView only partly on
     * screen after `performScrollTo` took the tap in its top strip, missing the
     * fitted graph. Scrolling to the button right below brings the whole WebView
     * on screen first.
     */
    private fun tapFlowWebViewCentre() {
        composeRule.onNodeWithTag("gal-flow-webview-fit").performScrollTo()
        val info = composeRule.onNodeWithTag("gal-flow-webview").fetchSemanticsNode().layoutInfo
        val origin = info.coordinates.positionInRoot()
        val target = Offset(origin.x + info.width / 2f, origin.y + info.height / 2f)
        composeRule.onRoot().performTouchInput { click(target) }
    }

    /**
     * Scroll a gallery chart to the MIDDLE of the screen before a gesture on it.
     * `performScrollTo` scrolls the least it can, which leaves the target flush
     * with a screen edge — measured locally: gal-map at y 0 — and every gallery
     * gesture made at such an edge (the roaming map, the toolbox) flaked in CI.
     */
    private fun centred(tag: String): SemanticsNodeInteraction {
        composeRule.onNodeWithTag(tag).performScrollTo()
        val b = composeRule.onNodeWithTag(tag).fetchSemanticsNode().boundsInRoot
        val rootH = composeRule.onRoot().fetchSemanticsNode().size.height.toFloat()
        val dy = (b.top + b.bottom) / 2f - rootH / 2f
        val scrollers = composeRule.onAllNodes(hasScrollAction() and hasAnyDescendant(hasTestTag(tag)))
        val count = scrollers.fetchSemanticsNodes().size
        if (count > 0 && kotlin.math.abs(dy) > 1f) {
            // The innermost scroller (tree order lists ancestors first) moves the chart.
            scrollers[count - 1].performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, dy) }
            composeRule.waitForIdle()
        }
        return composeRule.onNodeWithTag(tag)
    }

    /**
     * What a chart capture shows, for a failure message: its size, how many
     * pixels differ from its top-left corner (the chart's background), and its
     * four most common colours. The gallery's pixel waits failed five PRs in one
     * day with only "Condition still not satisfied" or "did not pan"; this says
     * whether the chart had painted at all, and in what colours.
     */
    private fun paintSummary(b: android.graphics.Bitmap): String {
        val bg = b.getPixel(0, 0)
        var painted = 0
        val counts = HashMap<Int, Int>()
        for (y in 0 until b.height) for (x in 0 until b.width) {
            val c = b.getPixel(x, y)
            if (c != bg) painted++
            counts[c] = (counts[c] ?: 0) + 1
        }
        val top = counts.entries.sortedByDescending { it.value }.take(4).joinToString(", ") { String.format("#%08x x%d", it.key, it.value) }
        return "${b.width}x${b.height}, $painted px painted over bg ${String.format("#%08x", bg)}, top colours: $top"
    }

    /**
     * Wait for a lazily mounted chart to produce its first non-background frame.
     * Scrolling a chart on screen schedules its canvas draw; Compose becoming idle
     * does not mean that draw has reached the captured layer yet.
     */
    private fun waitForChartPaint(tag: String, chart: SemanticsNodeInteraction): android.graphics.Bitmap {
        fun paintedPixels(b: android.graphics.Bitmap): Int {
            val bg = b.getPixel(0, 0)
            var painted = 0
            for (y in 0 until b.height) for (x in 0 until b.width) {
                if (b.getPixel(x, y) != bg) painted++
            }
            return painted
        }

        try {
            composeRule.waitUntil(10_000) {
                paintedPixels(chart.captureToImage().asAndroidBitmap()) > 100
            }
        } catch (e: Throwable) {
            val shot = chart.captureToImage().asAndroidBitmap()
            throw AssertionError("$tag did not paint within 10s (${paintSummary(shot)}; ${nodePlace(tag)})", e)
        }
        return chart.captureToImage().asAndroidBitmap()
    }

    /** Where a tagged node sits and whether Compose considers it displayed — for a failure message. */
    private fun nodePlace(tag: String): String {
        val n = composeRule.onNodeWithTag(tag)
        val bounds = runCatching { n.fetchSemanticsNode().boundsInRoot.toString() }.getOrElse { "unresolved (${it.message})" }
        val shown = runCatching { n.assertIsDisplayed() }.isSuccess
        val root = runCatching { composeRule.onRoot().fetchSemanticsNode().size.toString() }.getOrElse { "?" }
        return "$tag at $bounds in root $root, displayed=$shown"
    }

    private fun waitForTagText(tag: String, text: String) {
        try {
            composeRule.waitUntil(timeoutMillis = 20_000) {
                composeRule
                    .onAllNodes(hasTestTag(tag) and hasText(text))
                    .fetchSemanticsNodes()
                    .isNotEmpty()
            }
        } catch (e: Throwable) {
            // A CI-only failure's MESSAGE is the whole artifact. Compose gives
            // `ComposeTimeoutException: Condition still not satisfied after N ms`
            // and nothing else — not which tag, not what the node held instead,
            // not whether it existed at all. That is one round of guessing per
            // occurrence, and this screen has already spent several.
            throw AssertionError(describeTimeout(tag, text), e)
        }
        composeRule.onNodeWithTag(tag).assertTextEquals(text)
    }

    /**
     * What the tree actually looked like when a wait gave up. Built ONLY on the
     * failure path — the polling path runs every few milliseconds and a snapshot
     * there would cost something for nothing.
     *
     * Every read is individually guarded: a describe that throws while building
     * a failure message replaces a diagnosable timeout with an opaque one, which
     * is the exact failure being fixed.
     */
    /**
     * The tag set as of the last [snapshotTags] call.
     *
     * A timeout tells you what is on screen NOW. It cannot tell you whether the
     * screen was ever right, and those need opposite investigations: an action
     * that destroyed the page, versus a page that never rendered. Two rounds of
     * this failure were spent inferring between them from the after-state
     * alone.
     */
    private var tagsBefore: List<String> = emptyList()

    private fun snapshotTags() {
        tagsBefore = tagsIn(useUnmergedTree = false)
    }

    /** Every test tag currently in the semantics tree, one flavour of it. */
    private fun tagsIn(useUnmergedTree: Boolean): List<String> =
        try {
            composeRule
                .onAllNodes(
                    SemanticsMatcher.keyIsDefined(SemanticsProperties.TestTag),
                    useUnmergedTree = useUnmergedTree,
                )
                .fetchSemanticsNodes()
                .mapNotNull { n ->
                    try {
                        n.config[SemanticsProperties.TestTag]
                    } catch (_: Throwable) {
                        null
                    }
                }
                .distinct()
                .sorted()
        } catch (_: Throwable) {
            emptyList()
        }

    /**
     * `assertIsDisplayed()` fails with "The component with TestTag = 'x' is not
     * displayed!" and nothing else — not where in the flow, not what was on
     * screen instead. Gradle's console output truncates the stack to the Compose
     * frame, so a CI-only failure cannot even be traced back to a call site:
     * this file has TEN `tasks-page` assertions and the report names none of
     * them. Two rounds were spent not knowing which one fired.
     *
     * So carry the evidence in the message. The decisive part is whatever the
     * ROUTER rendered: "access denied to /tasks" (the guard read isAuthed as
     * false) and "no route for /tasks" (no dispatch branch matched) need
     * opposite fixes, and a bare not-displayed is identical for both — and for
     * a third case where the screen simply never recomposed.
     */
    /** The text a tagged node shows right now — for before/after comparisons. */
    private fun textOf(tag: String): String =
        composeRule.onNodeWithTag(tag).fetchSemanticsNode().config.getOrNull(SemanticsProperties.Text)?.joinToString("") { it.text } ?: ""

    /**
     * `assertIsDisplayed()` on a node inside a `<Scroll>`. A Compose scroller
     * keeps every child COMPOSED however far off-screen, so the node exists but
     * is not displayed until it is scrolled into view: whether a bare assertion
     * passes then depends on the emulator viewport and on where the previous
     * `performScrollTo()` left the list (`toolkit-card-text` is ABOVE
     * `toolkit-crdt-map`, so scrolling down to the map scrolls it away).
     * Scroll to the node first, then assert, with [assertTagDisplayed]'s
     * wait-for-existence and its tag / where / tags-on-screen failure message.
     */
    private fun assertTagDisplayedAfterScroll(tag: String, where: String) =
        assertTagDisplayed(tag, where, scrollFirst = true)

    private fun assertTagDisplayed(tag: String, where: String, scrollFirst: Boolean = false) {
        try {
            // WAIT first, exactly as the pre-helper assertions did
            // (`waitUntil(15_000) { onAllNodesWithTag(tag)… }`): a route change
            // that crosses the auth guard recomposes one frame later than the
            // click on a loaded emulator, and an INSTANT assertIsDisplayed fires
            // in that gap — reported as "the screen simply never recomposed",
            // which is indistinguishable from the real bug it exists to catch.
            composeRule.waitUntil(timeoutMillis = 15_000) {
                composeRule.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()
            }
            if (scrollFirst) composeRule.onNodeWithTag(tag).performScrollTo()
            composeRule.onNodeWithTag(tag).assertIsDisplayed()
        } catch (e: Throwable) {
            // `n.config.toString()` rather than a typed read: `describeTimeout`
            // above already reads it this way, so this stays on a construct this
            // file has compiled before — the whole point being that a diagnostic
            // must not be the thing that breaks the build. (`getOrNull` DOES
            // exist — `androidx.compose.ui.semantics.getOrNull`, imported above —
            // the earlier claim here that it did not is what caused the
            // router-demo compile error.)
            val routerText =
                try {
                    val nodes =
                        composeRule
                            .onAllNodes(hasText("Pyreon Router:", substring = true))
                            .fetchSemanticsNodes()
                    if (nodes.isEmpty()) {
                        "nothing — the router rendered no fallback"
                    } else {
                        nodes.joinToString(" | ") { n ->
                            try {
                                n.config.toString().take(200)
                            } catch (_: Throwable) {
                                "<unreadable>"
                            }
                        }
                    }
                } catch (_: Throwable) {
                    "<could not read the semantics tree>"
                }
            val tags = tagsIn(useUnmergedTree = false)
            throw AssertionError(
                "AT: " + where +
                    " | tag='" + tag + "' not displayed" +
                    " | ROUTER SAID: " + routerText +
                    " | tags now: " +
                    (if (tags.isEmpty()) "nothing tagged" else tags.joinToString(", ")),
                e,
            )
        }
    }

    private fun describeTimeout(tag: String, expected: String): String {
        val found =
            try {
                val nodes = composeRule.onAllNodes(hasTestTag(tag)).fetchSemanticsNodes()
                when {
                    nodes.isEmpty() -> "NO node with that tag exists (mid-remount, or never rendered)"
                    // The TEXT first: three rounds of this failure could not tell
                    // "the drag did nothing" (0) from "the tap missed" (-1) because
                    // the config dump was truncated before its text entry.
                    else -> "node exists, text=" + nodes.joinToString(" | ") { n ->
                        try {
                            val t = n.config.getOrNull(SemanticsProperties.Text)?.joinToString("") { it.text }
                            val e = n.config.getOrNull(SemanticsProperties.EditableText)?.text
                            "'" + (t ?: e ?: "<none>") + "'"
                        } catch (_: Throwable) {
                            "<unreadable>"
                        }
                    } + " size=" + nodes.joinToString(" | ") { n ->
                        try { n.size.toString() } catch (_: Throwable) { "?" }
                    } + " holding: " + nodes.joinToString(" | ") { n ->
                        try {
                            n.config.toString().take(160)
                        } catch (_: Throwable) {
                            "<unreadable>"
                        }
                    }
                }
            } catch (_: Throwable) {
                "<could not read the semantics tree>"
            }
        // WHERE we are, not just what is missing.
        //
        // The first version of this probed ONE landmark and, on its absence,
        // reported "navigated away". That claim is not supported by the
        // observation: a landmark is equally absent when the screen crashed
        // during recomposition, and those need opposite fixes. It sent the
        // investigation at the router for a round.
        //
        // So list the tags that ARE on screen instead of inferring from the one
        // that is not. The set names the page directly — a diagnostic should
        // report what it saw, not conclude from what it did not.
        val merged = tagsIn(useUnmergedTree = false)
        val unmerged = tagsIn(useUnmergedTree = true)
        val now =
            if (merged.isEmpty() && unmerged.isEmpty()) "NOW: nothing tagged in EITHER tree"
            else "NOW: merged[" + merged.joinToString(", ") + "] unmerged[" +
                unmerged.joinToString(", ") + "]"
        val before =
            if (tagsBefore.isEmpty()) "BEFORE: (no snapshot taken)"
            else "BEFORE: [" + tagsBefore.joinToString(", ") + "]"
        // The dump goes LAST because it is the longest field and the least
        // decisive, and the runner truncates.
        //
        // The previous version put the before-snapshot after it, and the
        // message was cut at the dump — so a whole device round produced a
        // diagnostic that stopped one line short of its own answer. Order a
        // failure message by decisiveness, not by narrative.
        val dump =
            if (merged.isNotEmpty() || unmerged.isNotEmpty()) ""
            else
                " | dump: " +
                    (try {
                        composeRule.onRoot(useUnmergedTree = true).printToString(maxDepth = 4)
                    } catch (t: Throwable) {
                        "<no root: " + t.javaClass.simpleName + ">"
                    })
                        .replace("\n", " ")
                        .take(600)
        return "waitForTagText timed out: tag='$tag' expected='$expected' | " +
            before + " | " + now + " | node: " + found + dump
    }

    /**
     * The hosted EDITORS on device: `<CodeWebView>` (CodeMirror) and `<RichTextWebView>` (TipTap) lowered to a
     * `PyreonWebView(src = …)` pointed at pages `pyreon-native assets` built from the app's installed engines
     * (`file:///android_asset/pyreon-code-host.html`).
     *
     * Mirror of `PyreonTasksUITests.test_hostedEditorsRoundTrip` on iOS. Proven here: the page the build produced
     * loads in the Android WebView and boots the editor (no host failure), a value pushed from native lands in the
     * editor's DOM, and keystrokes typed into the editor reach a native signal over the `v:` / `c:` channel.
     */
    @Test
    fun hostedEditorsRoundTrip() {
        composeRule.onNodeWithTag("login-username").performTextInput("abcde")
        composeRule.onNodeWithTag("login-submit").performClick()
        assertTagDisplayed("tasks-page", "after login-submit")
        composeRule.onNodeWithTag("tasks-gallery").performScrollTo().performClick()
        assertTagDisplayed("gal-page", "after tasks-gallery (/tasks -> /gallery)")

        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())

        // ── CodeMirror ───────────────────────────────────────────────────────────────────────────
        // No soft keyboard covers the editors: see `keepSoftKeyboardOut`. (A WebView region under a keyboard is not
        // in the accessibility tree, so an editor there looks absent although it rendered.)
        composeRule.onNodeWithTag("gal-code-webview").performScrollTo().assertExists()
        // CodeMirror's content is exposed to accessibility as text once the editor has booted.
        // The FIRST WebView of a process pays for the WebView implementation's cold start (a native library load plus
        // dex optimisation) and then parses a ~500 KB editor bundle, so the budget is sized for a cold, software-
        // rendered CI emulator rather than a warm local one. The message carries what the accessibility tree shows,
        // because a hang here is otherwise indistinguishable from a page that never loaded.
        assertTrue(
            "CodeMirror never rendered the pushed value (failure: ${textOf("gal-code-failure")}; native value: '${textOf("gal-code-value")}'; visible: ${webTexts(device)})",
            device.wait(Until.hasObject(By.textContains("answer")), 120_000),
        )
        assertTrue("the hosted CodeMirror reported a host failure", textOf("gal-code-failure") == "none")

        // FORWARD: replace the value from native; the editor shows it.
        composeRule.onNodeWithTag("gal-code-replace").performScrollTo().performClick()
        assertTrue(
            "the value pushed from native never reached CodeMirror; native says '${textOf("gal-code-value")}'; editor shows: ${webTexts(device)}",
            device.wait(Until.hasObject(By.textContains("replaced")), 30_000),
        )

        // REVERSE: type into the editor; the keystrokes reach the native signal.
        composeRule.onNodeWithTag("gal-code-webview").performScrollTo().performClick()
        val editsBefore = textOf("gal-code-edits").toIntOrNull() ?: 0
        device.executeShellCommand("input text QQ")
        composeRule.waitUntil(timeoutMillis = 15_000) { textOf("gal-code-value").contains("QQ") }
        assertTrue("the edit counter did not move", (textOf("gal-code-edits").toIntOrNull() ?: 0) > editsBefore)

        // ── TipTap ───────────────────────────────────────────────────────────────────────────────
        composeRule.onNodeWithTag("gal-rich-webview").performScrollTo().assertExists()
        assertTrue(
            "TipTap never rendered the pushed HTML (failure: ${textOf("gal-rich-failure")}; visible: ${webTexts(device)})",
            device.wait(Until.hasObject(By.textContains("hosted")), 60_000),
        )
        assertTrue("the hosted TipTap reported a host failure", textOf("gal-rich-failure") == "none")
        composeRule.onNodeWithTag("gal-rich-replace").performScrollTo().performClick()
        assertTrue(
            "the HTML pushed from native never reached TipTap; native says '${textOf("gal-rich-value")}'; editor shows: ${webTexts(device)}",
            device.wait(Until.hasObject(By.textContains("Replaced paragraph")), 30_000),
        )
        // A pushed replacement is NOT an edit: it must not echo back through onChange.
        val richEditsAfterPush = textOf("gal-rich-edits").toIntOrNull() ?: 0
        composeRule.onNodeWithTag("gal-rich-webview").performScrollTo().performClick()
        device.executeShellCommand("input text ZZ")
        composeRule.waitUntil(timeoutMillis = 15_000) { (textOf("gal-rich-edits").toIntOrNull() ?: 0) > richEditsAfterPush }
    }

    /** Every text the accessibility tree currently shows, for a failure message (the WebView is opaque to Compose). */
    private fun webTexts(device: UiDevice): String {
        val out = java.io.ByteArrayOutputStream()
        device.dumpWindowHierarchy(out)
        return Regex("text=\"([^\"]+)\"").findAll(out.toString()).map { it.groupValues[1] }.take(40).joinToString(" | ")
    }

    /**
     * useOidc (@pyreon/auth) on a real emulator — the Android twin of the iOS UITest. The issuer
     * is under `.invalid` (RFC 2606: never resolves), so no identity provider is needed: the
     * container is built at launch over the Keystore-backed store, renders `signedOut`, and a tap
     * runs the real flow on its background executor to `error` with `network_error`.
     */
    @Test
    fun ssoSignInReportsNetworkErrorWithoutAProvider() {
        waitForTagText("sso-status", "signedOut")
        composeRule.onNodeWithTag("sso-signin").performClick()
        waitForTagText("sso-error", "network_error")
        waitForTagText("sso-status", "error")
    }

    @Test
    fun appLaunchesOnLoginPage() {
        composeRule
            .onNodeWithTag("login-page")
            .assertIsDisplayed()

        // Asset-pipeline arc: the branded header resolves through
        // pyreonDrawable("pyreon-logo") → res/drawable-*/pyreon_logo.png
        // (materialized by scripts/build.sh). A missing resource throws
        // inside pyreonDrawable with an actionable message, which fails
        // this assert via the composition error.
        composeRule
            .onNodeWithTag("brand-logo")
            .assertIsDisplayed()

        // Font-pipeline arc (PR-1.4): the title uses the bundled Brand
        // font via pyreonFont("brand") → res/font/brand.ttf. pyreonFont
        // THROWS when the resource is missing, so a rendered node proves
        // the font materialized + loaded.
        composeRule
            .onNodeWithTag("brand-title")
            .assertIsDisplayed()
    }

    /**
     * useStream over a REAL local server (examples/native-tasks/scripts/
     * stream-server.ts, host 127.0.0.1:8791, `adb reverse`d into the emulator).
     *
     * SSE: the server destroys the socket half-way through event 3; the app
     * must reconnect with `Last-Event-ID: 2`, which the server echoes into
     * each payload's `resumed` — so `3:3@2` in the rendered log exists only if
     * the resume header reached the server. NDJSON: gated by `enabled` (must
     * read `idle` until the tap) with `onEvent` summing the rows (1+2+3).
     */
    @Test
    fun streamsReconnectWithLastEventIdAndGatedNdjson() {
        composeRule.onNodeWithTag("login-username").performTextInput("abcde")
        composeRule.onNodeWithTag("login-submit").performClick()
        assertTagDisplayed("tasks-page", "after login-submit")
        composeRule.onNodeWithTag("tasks-streams").performScrollTo().performClick()
        assertTagDisplayed("streams-page", "after tasks-streams (/tasks -> /streams)")

        // `enabled: () => rowsOn()` is false at mount: nothing may open.
        waitForTagText("nd-status", "idle")
        waitForTagText("sse-log", "1:1@,2:2@,3:3@2,4:4@2")
        waitForTagText("sse-status", "closed")
        // Still idle once the SSE finished — the gate is not a timer.
        composeRule.onNodeWithTag("nd-status").assertTextEquals("idle")

        composeRule.onNodeWithTag("nd-start").performClick()
        waitForTagText("nd-sum", "6")
        waitForTagText("nd-status", "closed")

        composeRule.onNodeWithTag("streams-back").performClick()
        assertTagDisplayed("tasks-page", "after streams-back (/streams -> /tasks)")
    }

    /**
     * useMediaQuery('(prefers-color-scheme: dark)') reads true under the system night mode. The mode is switched
     * before the first interaction (the activity recreates) and always restored, so later tests see the default.
     */
    @Test
    fun hooksMediaQueryReadsNightMode() {
        val ui = androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().uiAutomation
        // Reading the output to the end is what waits for the command; `.close()` alone returns at once.
        fun shell(cmd: String): String =
            android.os.ParcelFileDescriptor.AutoCloseInputStream(ui.executeShellCommand(cmd)).use { String(it.readBytes()) }
        shell("cmd uimode night yes")
        try {
            composeRule.waitUntil(15_000) {
                composeRule.onAllNodesWithTag("login-username").fetchSemanticsNodes().isNotEmpty() &&
                    (composeRule.activity.resources.configuration.uiMode and
                        android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES
            }
            composeRule.onNodeWithTag("login-username").performTextInput("abcde")
            composeRule.onNodeWithTag("login-submit").performClick()
            assertTagDisplayed("tasks-page", "after login-submit")
            composeRule.onNodeWithTag("tasks-hooks").performScrollTo().performClick()
            assertTagDisplayed("hooks-page", "after tasks-hooks (/tasks -> /hooks)")
            waitForTagText("hooks-dark", "dark")
        } finally {
            shell("cmd uimode night no")
        }
    }

    /**
     * @pyreon/feature's CRUD hooks against the loopback server's /groceries, and useQuery's refetch() (same script as
     * the iOS test): Refresh's refetch() reloads after the plain reset mutation; each feature mutation refreshes the
     * feature's live queries itself, with no Refresh tap.
     */
    @Test
    fun featureCrudAndRefetch() {
        composeRule.onNodeWithTag("login-username").performTextInput("abcde")
        composeRule.onNodeWithTag("login-submit").performClick()
        assertTagDisplayed("tasks-page", "after login-submit")
        composeRule.onNodeWithTag("tasks-crud").performScrollTo().performClick()
        assertTagDisplayed("crud-page", "after tasks-crud (/tasks -> /crud)")

        composeRule.onNodeWithTag("crud-reset").performClick()
        waitForTagText("crud-writes", "success/idle/idle/idle")
        composeRule.onNodeWithTag("crud-refresh").performClick()
        waitForTagText("crud-count", "2")
        waitForTagText("crud-milk-done", "false")

        composeRule.onNodeWithTag("crud-add").performClick()
        waitForTagText("crud-writes", "success/success/idle/idle")
        waitForTagText("crud-count", "3")

        composeRule.onNodeWithTag("crud-done").performClick()
        waitForTagText("crud-writes", "success/success/success/idle")
        waitForTagText("crud-milk-done", "true")

        composeRule.onNodeWithTag("crud-delete").performClick()
        waitForTagText("crud-writes", "success/success/success/success")
        waitForTagText("crud-count", "2")

        composeRule.onNodeWithTag("crud-back").performClick()
        assertTagDisplayed("tasks-page", "after crud-back (/crud -> /tasks)")
    }

    /**
     * useInfiniteQuery, useLatest, useMediaQuery and useKeyboard on the emulator (same assertions as the iOS test,
     * plus a real key press: the Compose test rule can deliver a hardware key, the simulator cannot).
     */
    @Test
    fun hooksInfiniteQueryLatestMediaQueryKeyboard() {
        composeRule.onNodeWithTag("login-username").performTextInput("abcde")
        composeRule.onNodeWithTag("login-submit").performClick()
        assertTagDisplayed("tasks-page", "after login-submit")
        composeRule.onNodeWithTag("tasks-hooks").performScrollTo().performClick()
        assertTagDisplayed("hooks-page", "after tasks-hooks (/tasks -> /hooks)")

        waitForTagText("hooks-pages", "1")
        composeRule.onNodeWithTag("hooks-more").assertTextEquals("true")
        composeRule.onNodeWithTag("hooks-fetch-more").performClick()
        waitForTagText("hooks-pages", "2")
        composeRule.onNodeWithTag("hooks-more").assertTextEquals("true")
        composeRule.onNodeWithTag("hooks-fetch-more").performClick()
        waitForTagText("hooks-pages", "3")
        waitForTagText("hooks-more", "false")

        composeRule.onNodeWithTag("hooks-latest").assertTextEquals("0")
        repeat(3) { composeRule.onNodeWithTag("hooks-tap").performClick() }
        waitForTagText("hooks-taps", "3")
        composeRule.onNodeWithTag("hooks-latest").assertTextEquals("2")

        composeRule.onNodeWithTag("hooks-dark").assertTextEquals("light")

        composeRule.onNodeWithTag("hooks-key").assertTextEquals("0")
        composeRule.onNodeWithTag("hooks-page").performKeyInput { keyDown(Key.K); keyUp(Key.K) }
        waitForTagText("hooks-key", "1")

        composeRule.onNodeWithTag("hooks-back").performClick()
        assertTagDisplayed("tasks-page", "after hooks-back (/hooks -> /tasks)")
    }

    /**
     * `<Field kind="date" | "time" | "datetime">` (#3980) — mirror of the iOS
     * `test_dateFieldsPickThroughTheNativeDatePicker`, through Material 3's real
     * date and time picker dialogs: pick a day (control -> program, the web's
     * `YYYY-MM-DD` reaches the signal), write the signal (program -> control,
     * the field shows the day in the device's format), and confirm a time in an
     * EMPTY time field.
     */
    /**
     * Tap a node the way a finger does: a real touch through the system's input
     * pipeline (UiAutomator), at the node's centre on SCREEN. `performClick()`
     * injects straight into the Compose root, so it "taps" a control even when
     * the status bar (a window above the app) covers it and a finger cannot
     * reach it (#4292: the first control of a screen sat under the status bar on
     * API 35+, where Android forces edge-to-edge). The node must also lie below
     * the system bars, which fails fast with the reason instead of a timeout.
     */
    private fun fingerTap(tag: String) {
        val node = composeRule.onNodeWithTag(tag).fetchSemanticsNode()
        val top = composeRule.runOnUiThread {
            ViewCompat.getRootWindowInsets(composeRule.activity.window.decorView)
                ?.getInsets(WindowInsetsCompat.Type.systemBars())?.top ?: 0
        }
        assertTrue(
            "'$tag' starts at y=${node.positionOnScreen.y} on screen, under the system bars (inset top $top): no finger can tap it",
            node.positionOnScreen.y >= top,
        )
        val x = (node.positionOnScreen.x + node.size.width / 2f).toInt()
        val y = (node.positionOnScreen.y + node.size.height / 2f).toInt()
        assertTrue("UiAutomator could not inject a tap at ($x, $y)", UiDevice.getInstance(InstrumentationRegistry.getInstrumentation()).click(x, y))
        composeRule.waitForIdle()
    }

    @Test
    fun dateFieldsPickThroughTheNativeDatePicker() {
        composeRule.onNodeWithTag("login-username").performTextInput("abcde")
        composeRule.onNodeWithTag("login-submit").performClick()
        assertTagDisplayed("tasks-page", "after login-submit")
        composeRule.onNodeWithTag("tasks-dates").performScrollTo().performClick()
        assertTagDisplayed("dates-page", "after tasks-dates (/tasks -> /dates)")

        waitForTagText("dates-day-value", "2026-10-22")
        fingerTap("dates-day")
        // The picker is a Dialog — its own window. Wait for its title through the
        // Compose rule, which searches every window's semantics root, with the same
        // generous budget the Modal test uses (a Dialog's window can register well
        // after the tap on a loaded emulator).
        composeRule.waitUntil(timeoutMillis = 20_000) {
            composeRule.onAllNodes(hasText("Select date"), useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
        }
        // Material 3 labels a day cell with its full date ("Friday, October 23,
        // 2026") and clears the bare digit from semantics (ClearAndSetSemantics),
        // so a "23" text match finds nothing.
        val day23 = hasText("October 23, 2026", substring = true) and hasClickAction()
        try {
            composeRule.waitUntil(timeoutMillis = 10_000) { composeRule.onAllNodes(day23).fetchSemanticsNodes().isNotEmpty() }
        } catch (e: Throwable) {
            val roots = composeRule.onAllNodes(isRoot(), useUnmergedTree = true)
            val dump = (0 until roots.fetchSemanticsNodes().size).joinToString("\n----\n") { roots[it].printToString() }
            throw AssertionError("the date picker opened but has no day-23 cell:\n$dump", e)
        }
        composeRule.onAllNodes(day23).onFirst().performClick()
        composeRule.onNodeWithText("OK").performClick()
        waitForTagText("dates-day-value", "2026-10-23")

        composeRule.onNodeWithTag("dates-christmas").performClick()
        waitForTagText("dates-day-value", "2026-12-25")
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodes(hasText("Dec 25, 2026", substring = true)).fetchSemanticsNodes().isNotEmpty()
        }

        composeRule.onNodeWithTag("dates-time-value").assertTextEquals("empty")
        composeRule.onAllNodes(hasText("Pick a time")).fetchSemanticsNodes().let {
            assertTrue("the empty time field does not show its placeholder", it.isNotEmpty())
        }
        fingerTap("dates-time")
        composeRule.waitUntil(timeoutMillis = 20_000) { composeRule.onAllNodes(hasText("OK")).fetchSemanticsNodes().isNotEmpty() }
        composeRule.onNodeWithText("OK").performClick()
        composeRule.waitUntil(timeoutMillis = 5_000) {
            Regex("^\\d{2}:\\d{2}$").matches(textOf("dates-time-value"))
        }
        composeRule.onNodeWithTag("dates-when-value").assertTextEquals("2026-10-22T09:30")
    }

    /**
     * `<Select>` (#3980) — mirror of the iOS `test_selectChoosesThroughTheNativePicker`,
     * through the real Material 3 exposed dropdown: open it, see the disabled
     * option listed but not enabled, choose an option (control -> program),
     * write the signal (program -> control), and replace the options with a
     * list that lacks the value (the placeholder shows; the signal keeps it).
     */
    @Test
    fun selectChoosesThroughTheNativePicker() {
        composeRule.onNodeWithTag("login-username").performTextInput("abcde")
        composeRule.onNodeWithTag("login-submit").performClick()
        assertTagDisplayed("tasks-page", "after login-submit")
        composeRule.onNodeWithTag("tasks-select").performScrollTo().performClick()
        assertTagDisplayed("select-page", "after tasks-select (/tasks -> /select)")

        waitForTagText("select-value", "none")
        composeRule.onAllNodesWithText("Pick a fruit").fetchSemanticsNodes().let {
            assertTrue("the placeholder is not shown while nothing is selected", it.isNotEmpty())
        }
        fingerTap("select-fruit")
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodesWithText("Apple").fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithText("Durian").assertIsNotEnabled()
        composeRule.onNodeWithText("Apple").performClick()
        waitForTagText("select-value", "apple")

        composeRule.onNodeWithTag("select-set-banana").performClick()
        waitForTagText("select-value", "banana")
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodesWithText("Banana").fetchSemanticsNodes().isNotEmpty()
        }

        composeRule.onNodeWithTag("select-citrus").performClick()
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodesWithText("Pick a fruit").fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithTag("select-value").assertTextEquals("banana")
    }

    /**
     * Requests that carry what the user ENTERED (#3978), asserted on what the
     * fixture server REFLECTS. The draft is typed, mutated, then cleared by the
     * same handler, so a request that read its values late shows the wrong
     * name. A rejected await must end its handler (and must not crash the app,
     * which an exception escaping `launch` would).
     */
    @Test
    fun requestsCarryRuntimeValuesAndRejectNon2xx() {
        composeRule.onNodeWithTag("login-username").performTextInput("abcde")
        composeRule.onNodeWithTag("login-submit").performClick()
        assertTagDisplayed("tasks-page", "after login-submit")
        composeRule.onNodeWithTag("tasks-requests").performScrollTo().performClick()
        assertTagDisplayed("requests-page", "after tasks-requests (/tasks -> /requests)")

        composeRule.onNodeWithTag("req-draft").performScrollTo().performTextInput("Grace Hopper")
        composeRule.onNodeWithTag("req-mutate").performScrollTo().performClick()
        waitForTagText("req-status", "Status: success")
        composeRule.onNodeWithTag("req-method").assertTextEquals("Method: POST")
        composeRule.onNodeWithTag("req-query").assertTextEquals("Query: tag=Grace+Hopper&page=3")
        composeRule.onNodeWithTag("req-type").assertTextEquals("Type: application/json")
        composeRule.onNodeWithTag("req-client").assertTextEquals("Client: pyreon")
        waitForTagText("req-body", "Body: {\"name\":\"Grace Hopper\",\"n\":2}")

        composeRule.onNodeWithTag("req-fail").performScrollTo().performClick()
        waitForTagText("req-fail-status", "Failing: rejected")

        composeRule.onNodeWithTag("req-direct").performScrollTo().performClick()
        waitForTagText("req-direct-status", "Direct: sent")
        composeRule.onNodeWithTag("req-direct-fail").performScrollTo().performClick()
        waitForTagText("req-direct-status", "Direct: failing")
        // Give a wrongly-continuing handler time to reach its next statement.
        Thread.sleep(3000)
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("req-direct-status").assertTextEquals("Direct: failing")

        composeRule.onNodeWithTag("requests-back").performScrollTo().performClick()
        assertTagDisplayed("tasks-page", "after requests-back (/requests -> /tasks)")
    }

    /**
     * `Intl` (#3980) — mirror of the iOS `test_intlFormatsLikeTheWebAndFollowsARuntimeTimeZone`.
     * The expected strings are Node's `Intl` output for the same (locale,
     * options, zone); `android.icu` on the emulator must print them, and a
     * runtime `timeZone` change must move the same instant.
     */
    @Test
    fun intlFormatsLikeTheWebAndFollowsARuntimeTimeZone() {
        composeRule.onNodeWithTag("login-username").performTextInput("abcde")
        composeRule.onNodeWithTag("login-submit").performClick()
        assertTagDisplayed("tasks-page", "after login-submit")
        composeRule.onNodeWithTag("tasks-intl").performScrollTo().performClick()
        assertTagDisplayed("intl-page", "after tasks-intl (/tasks -> /intl)")

        waitForTagText("intl-meeting", "22.10.2026, 10:00")
        composeRule.onNodeWithTag("intl-price").assertTextEquals("$1,234.50")
        composeRule.onNodeWithTag("intl-qty").assertTextEquals("1.234.567,891")
        composeRule.onNodeWithTag("intl-day").assertTextEquals("Thursday, October 22")
        composeRule.onNodeWithTag("intl-percent").assertTextEquals("26%")

        composeRule.onNodeWithTag("intl-utc").performClick()
        waitForTagText("intl-meeting", "22.10.2026, 08:00")
    }

    /**
     * `<Field multiline lines>` (#3980) — mirror of the iOS
     * `test_multilineFieldIsATextAreaBothWays`. HEIGHT is measured on the EMPTY
     * field against the single-line one (a field that grew with content, or
     * dropped `lines`, would pass a content-filled measurement), then a reactive
     * `lines` 4 -> 2 must shrink it. VALUE both ways: a signal write must show in
     * the control, and typed text with a newline must reach the signal.
     */
    @Test
    fun multilineFieldIsATextAreaBothWays() {
        composeRule.onNodeWithTag("login-username").performTextInput("abcde")
        composeRule.onNodeWithTag("login-submit").performClick()
        assertTagDisplayed("tasks-page", "after login-submit")
        composeRule.onNodeWithTag("tasks-fields").performScrollTo().performClick()
        assertTagDisplayed("fields-page", "after tasks-fields (/tasks -> /fields)")

        fun heightOf(tag: String): Float =
            composeRule.onNodeWithTag(tag).fetchSemanticsNode().boundsInRoot.height
        fun fieldText(tag: String): String =
            composeRule.onNodeWithTag(tag).fetchSemanticsNode().config
                .getOrNull(SemanticsProperties.EditableText)?.text ?: "<no EditableText>"

        // A height RATIO says nothing about rows: Material's TextField has 16dp of
        // padding above and below its text and a 56dp minimum, which a one-line
        // field already fills. The rows are checked against the LINE HEIGHT
        // instead (below): lines 4 -> 2 must remove exactly two of them.
        val oneRow = heightOf("fields-single")
        val fourRows = heightOf("fields-notes")
        assertTrue("single-line field has no height", oneRow > 0f)
        assertTrue(
            "lines=4 did not make the EMPTY field taller than one row (single $oneRow, multiline $fourRows)",
            fourRows > oneRow,
        )

        composeRule.onNodeWithTag("fields-fill").performClick()
        waitForTagText("fields-notes-echo", "alpha\nbeta\ngamma")
        composeRule.waitForIdle()
        assertTrue(
            "the text area does not show the value written to its signal: '${fieldText("fields-notes")}'",
            fieldText("fields-notes") == "alpha\nbeta\ngamma",
        )

        // The echo now holds three lines in the same body style: its height is
        // three line heights, measured independently of the field.
        val lineHeight = heightOf("fields-notes-echo") / 3f
        composeRule.onNodeWithTag("fields-rows-2").performClick()
        composeRule.waitUntil(timeoutMillis = 5_000) { heightOf("fields-notes") < fourRows }
        val twoRows = heightOf("fields-notes")
        assertTrue(
            "lines 4 -> 2 did not remove two line heights (four $fourRows, two $twoRows, line $lineHeight)",
            lineHeight > 0f && (fourRows - twoRows) / (2f * lineHeight) in 0.8f..1.25f,
        )

        composeRule.onNodeWithTag("fields-notes").performTextInput("\ndelta")
        waitForTagText("fields-notes-length", "22")
        val echo = textOf("fields-notes-echo")
        assertTrue("a typed newline did not reach the signal: '$echo'", echo.contains("\ndelta"))

        // A SINGLE-line field stays one line however long its text: Material's
        // TextField defaults to singleLine = false and used to wrap here, on
        // Android only, where the web <input> and the iOS TextField scroll.
        composeRule.onNodeWithTag("fields-single").performTextInput("word ".repeat(30))
        composeRule.waitForIdle()
        assertTrue(
            "long text wrapped the single-line field (${heightOf("fields-single")} vs $oneRow)",
            heightOf("fields-single") == oneRow,
        )
    }

    /**
     * #3979: a file resolved by `fileFromUri` goes out as a multipart part and as a raw body. The fixture server
     * parses the multipart with its own FormData parser and reports each part — filename, part type, contents, the
     * text field, an array as repeated parts — so this asserts the bytes were readable as sent.
     */
    @Test
    fun uploadsAMultipartFormAndARawFile() {
        composeRule.onNodeWithTag("login-username").performTextInput("abcde")
        composeRule.onNodeWithTag("login-submit").performClick()
        assertTagDisplayed("tasks-page", "after login-submit")
        composeRule.onNodeWithTag("tasks-requests").performScrollTo().performClick()
        assertTagDisplayed("requests-page", "after tasks-requests (/tasks -> /requests)")

        composeRule.onNodeWithTag("req-draft").performScrollTo().performTextInput("Ada L")
        composeRule.onNodeWithTag("req-upload").performScrollTo().performClick()
        waitForTagText("req-upload-parts", "Parts: note=note.txt|text/plain|Hello Pyreon;caption=Ada L;n=1;n=2")
        composeRule.onNodeWithTag("req-upload-type").assertTextEquals("Upload type: multipart/form-data")

        composeRule.onNodeWithTag("req-raw").performScrollTo().performClick()
        waitForTagText("req-raw-result", "Raw: PUT text/plain Hello Pyreon")
    }

    @Test
    fun authGateStoreMutationAndTypedParamsDetail() {
        // Phase 1: login — flips the store's auth flag; the beforeEnter
        // guard on /tasks reads it and admits the navigation.
        composeRule
            .onNodeWithTag("login-username")
            .performTextInput("ab")

        // Phase 1a: the ERROR path — "ab" fails the min-3 validator:
        // the error renders, navigation is blocked (device-scope proof
        // of the form-binding arc).
        composeRule
            .onNodeWithTag("login-submit")
            .performClick()

        composeRule
            .onNodeWithTag("login-error")
            .assertIsDisplayed()

        composeRule
            .onNodeWithTag("login-page")
            .assertIsDisplayed()

        // Phase 1b: more characters fix the field (setValue
        // re-validates after an error) and submit passes the gate.
        composeRule
            .onNodeWithTag("login-username")
            .performTextInput("cde")

        composeRule
            .onNodeWithTag("login-submit")
            .performClick()

        assertTagDisplayed("tasks-page", "after login-submit (first entry to /tasks)")

        // Icon-mapping arc (PR-1.3): the header's canonical
        // <Icon name="star"> references Icons.Filled.Star at compile
        // time (material-icons-core).
        composeRule
            .onNodeWithTag("header-icon")
            .assertIsDisplayed()

        // Phase 2: add a task — proves the STORE list mutation
        // (.set spread-append on the mutableStateOf-backed object)
        // re-renders the keyed list.
        composeRule
            .onNodeWithTag("new-task-title")
            .performTextInput("Verify on the emulator")

        composeRule
            .onNodeWithTag("new-task-add")
            .performScrollTo()
            .performClick()

        composeRule
            .onNodeWithText("Verify on the emulator")
            .assertIsDisplayed()

        // Phase 3: typed-params route — /tasks/1 constructs
        // TaskDetailPageParam(id = "1") in the dispatcher (auth-gated).
        composeRule
            .onNodeWithTag("tasks-open-first")
            .performScrollTo()
            .performClick()

        composeRule
            .onNodeWithTag("task-detail-page")
            .assertIsDisplayed()

        composeRule
            .onNodeWithText("Viewing task 1")
            .assertIsDisplayed()

        // Phase 4: back to the list.
        composeRule
            .onNodeWithTag("detail-back")
            .performClick()

        assertTagDisplayed("tasks-page", "after detail-back (/tasks/1 -> /tasks)")

        // Phase 5: networked fetch (the fetch-arc device proof) — the
        // quotes screen runs useFetch<Quote[]> through the emitted
        // LaunchedEffect + kotlinx-serialization harness against the
        // CI fixture server (http://127.0.0.1:8787, reverse-forwarded
        // into the emulator via `adb reverse`; cleartext allowed for
        // loopback only by the network security config). Asserted BY
        // CONTENT so a 200-with-wrong-body can't pass. waitUntil
        // because the request crosses a real network hop — Compose's
        // idle-sync does NOT cover URLSession-style background work.
        composeRule
            .onNodeWithTag("tasks-quotes")
            .performScrollTo()
            .performClick()

        composeRule
            .onNodeWithTag("quotes-page")
            .assertIsDisplayed()

        try {
            composeRule.waitUntil(timeoutMillis = 20_000) {
                composeRule
                    .onAllNodesWithText("Make it work, make it right, make it fast.")
                    .fetchSemanticsNodes()
                    .isNotEmpty()
            }
        } catch (t: androidx.compose.ui.test.ComposeTimeoutException) {
            // Surface the APP-SIDE failure: the quotes screen renders its
            // fetch error (quotes-error testid), so a reject()-ed request
            // names its exception in the test failure instead of an
            // opaque 20s timeout (round-4 lesson: server + adb reverse
            // were both fine and the failure was invisible from outside).
            val errNodes = composeRule
                .onAllNodesWithTag("quotes-error")
                .fetchSemanticsNodes()
            val detail = if (errNodes.isEmpty()) {
                "no quotes-error node — fetch still pending (request never settled)"
            } else {
                errNodes[0].config.toString()
            }
            throw AssertionError(
                "Quotes fetch did not render within 20s — app-side state: " + detail,
                t,
            )
        }

        composeRule
            .onNodeWithTag("quotes-back")
            .performClick()

        assertTagDisplayed("tasks-page", "after quotes-back (/quotes -> /tasks)")

        // Vocabulary-completion proof: Scroll (verticalScroll) + remote
        // Image (Coil AsyncImage over the fixture server) + Modal
        // (Dialog) — the three primitives whose androidx imports were
        // stub-masked until this screen. A missing import fails the
        // gradle build (this test can't run); a rendered node proves the
        // import + render.
        composeRule
            .onNodeWithTag("tasks-vocab")
            .performScrollTo()
            .performClick()

        composeRule
            .onNodeWithTag("vocab-page")
            .assertIsDisplayed()

        assertTagDisplayedAfterScroll("vocab-remote-img", "vocab: remote Image")

        composeRule
            .onNodeWithTag("vocab-open-modal")
            .performClick()

        composeRule.waitUntil(timeoutMillis = 20_000) {
            composeRule
                .onAllNodesWithTag("vocab-modal-text")
                .fetchSemanticsNodes()
                .isNotEmpty()
        }

        // Dismiss the Dialog (it's modal — leaving it open blocks every
        // tap behind it, incl. the logout below) and return to tasks.
        composeRule
            .onNodeWithTag("vocab-close-modal")
            .performClick()
        composeRule
            .onNodeWithTag("vocab-back")
            .performClick()
        assertTagDisplayed("tasks-page", "after vocab-back (/vocab -> /tasks)")

        // Phase 5.5: lifecycle (Phase 2 real-semantics proof). The
        // ErrorBoundary wraps a fetch to a MISSING path → rejects →
        // hasError true → fallback renders. waitUntil because the fetch
        // crosses a real network hop.
        // Flow-native proof: createFlow → PyreonFlowState on the device. Value
        // assertions on what the NATIVE engine produced. No performScrollTo: the
        // tasks page and FlowScreen are plain Stacks (no Scroll ancestor), and
        // scrollToNode throws without one — the scroll-first rule is for
        // Column(verticalScroll) pages only.
        composeRule.onNodeWithTag("tasks-flow").performScrollTo().performClick()
        assertTagDisplayed("flow-page", "after tasks-flow (/tasks -> /flow)")
        composeRule.onNodeWithTag("flow-node-count").assertTextEquals("2")
        composeRule.onNodeWithTag("flow-edge-count").assertTextEquals("2")
        composeRule.onNodeWithTag("flow-zoom").assertTextEquals("zoom 1.0")
        composeRule.onNodeWithTag("flow-add").performClick()
        composeRule.onNodeWithTag("flow-node-count").assertTextEquals("3")
        composeRule.onNodeWithTag("flow-select").performClick()
        composeRule.onNodeWithTag("flow-selected-count").assertTextEquals("1")
        // The RENDERER half (F3/F4): the <Flow> canvas and its chrome exist, a
        // touch drag moves a node through the native engine, and the Controls
        // drive the same engine the labels read. The drag runs FIRST, at the
        // initial zoom 1 / origin viewport, so the node sits where the seed put
        // it and no reset is needed.
        composeRule.onNodeWithContentDescription("Task flow").assertExists()
        // The default node is the web's DefaultNode box, painted from the
        // palette: the label in --pyreon-flow-node-color (#1a192b, not the
        // platform's default black) and, with node 'a' selected above, a
        // --pyreon-flow-node-selected (#3b82f6) border.
        run {
            fun count(bmp: android.graphics.Bitmap, r: Int, g: Int, b: Int): Int {
                var n = 0
                for (y in 0 until bmp.height) for (x in 0 until bmp.width) {
                    val c = bmp.getPixel(x, y)
                    if (kotlin.math.abs(android.graphics.Color.red(c) - r) <= 6 && kotlin.math.abs(android.graphics.Color.green(c) - g) <= 6 && kotlin.math.abs(android.graphics.Color.blue(c) - b) <= 6) n++
                }
                return n
            }
            val label = composeRule.onNodeWithText("Start").captureToImage().asAndroidBitmap()
            check(count(label, 0x1a, 0x19, 0x2b) > 50) { "the default node label is not --pyreon-flow-node-color (#1a192b)" }
            check(count(label, 0, 0, 0) == 0) { "the default node label painted the platform's default black" }
            val canvas = composeRule.onNodeWithContentDescription("Task flow").captureToImage().asAndroidBitmap()
            check(count(canvas, 0x3b, 0x82, 0xf6) > 500) { "the selected default node has no --pyreon-flow-node-selected (#3b82f6) border" }
        }
        // The `wire` custom edge draws ARBITRARY SVG path data (a template
        // literal), parsed by the native runtime: its #16a34a stroke must paint,
        // and at the right SCALE. Graph units are dp; a path drawn in px would
        // land shrunk by the density, well short of the End node.
        run {
            val canvasNode = composeRule.onNodeWithContentDescription("Task flow")
            val bmp = canvasNode.captureToImage().asAndroidBitmap()
            var green = 0
            var maxX = Int.MIN_VALUE
            for (y in 0 until bmp.height) for (x in 0 until bmp.width) {
                val c = bmp.getPixel(x, y)
                if (kotlin.math.abs(android.graphics.Color.red(c) - 0x16) <= 6 && kotlin.math.abs(android.graphics.Color.green(c) - 0xa3) <= 6 && kotlin.math.abs(android.graphics.Color.blue(c) - 0x4a) <= 6) {
                    green++
                    if (x > maxX) maxX = x
                }
            }
            check(green > 50) { "the custom edge's arbitrary SVG path did not paint natively ($green green px)" }
            // The path ends at node 'b', seeded at graph x = 200. The viewport is
            // still the origin at zoom 1 here, so that is 200dp from the canvas
            // edge. At 1/density it would stop at 200px, far short.
            val density = InstrumentationRegistry.getInstrumentation().targetContext.resources.displayMetrics.density
            check(kotlin.math.abs(maxX - 200 * density) <= 20f) {
                "the custom edge drew at the wrong scale: it ends at ${maxX}px, node 'b' is at ${200 * density}px"
            }
        }
        // The added node 'c' is a custom node with an inline <svg>: an 8-unit
        // viewBox drawn at 16x16dp. Measured by AREA, not bounding box: a couple
        // of antialiased pixels elsewhere on the canvas land within tolerance and
        // would stretch a box, but not a count. A 16dp square is (16·density)²
        // px; a viewBox that was not applied paints an 8dp square, and a missing
        // density a 16px one (about 6dp here).
        run {
            val bmp = composeRule.onNodeWithContentDescription("Task flow").captureToImage().asAndroidBitmap()
            var count = 0
            for (y in 0 until bmp.height) for (x in 0 until bmp.width) {
                val c = bmp.getPixel(x, y)
                if (kotlin.math.abs(android.graphics.Color.red(c) - 0x7c) <= 6 && kotlin.math.abs(android.graphics.Color.green(c) - 0x3a) <= 6 && kotlin.math.abs(android.graphics.Color.blue(c) - 0xed) <= 6) count++
            }
            check(count > 0) { "the custom node's inline <svg> did not paint natively" }
            val density = InstrumentationRegistry.getInstrumentation().targetContext.resources.displayMetrics.density
            val side = kotlin.math.sqrt(count.toFloat()) / density
            check(kotlin.math.abs(side - 16f) <= 1.5f) { "the <svg> badge measures ${side}dp a side ($count px), its size is 16x16" }
        }
        composeRule.onNodeWithContentDescription("minimap").assertExists()
        composeRule.onNodeWithContentDescription("source handle out").assertExists()
        composeRule.onNodeWithContentDescription("target handle in").assertExists()
        val before = textOf("flow-a-pos")
        composeRule.onNodeWithText("Start").performTouchInput {
            down(center)
            // Past the touch slop first (the drag starts at the slop point), then the move.
            moveBy(Offset(24f, 0f))
            moveBy(Offset(40f, 15f))
            moveBy(Offset(40f, 15f))
            up()
        }
        composeRule.waitUntil(5_000) { textOf("flow-a-pos") != before }
        check(textOf("flow-a-pos") != before) { "dragging node 'Start' did not move it (still ${textOf("flow-a-pos")})" }
        // A long-press on a node is the native context-menu gesture: it reaches
        // `flow.onNodeContextMenu`, which writes the node id to `flow-menu`.
        composeRule.onNodeWithTag("flow-menu").assertTextEquals("none")
        composeRule.onNodeWithText("End").performTouchInput { longClick(center) }
        composeRule.waitUntil(5_000) { textOf("flow-menu") == "menu b" }
        composeRule.onNodeWithTag("flow-menu").assertTextEquals("menu b")

        // Hover: a mouse moving onto node 'End' reaches `flow.onNodeMouseEnter`.
        composeRule.onNodeWithTag("flow-hover").assertTextEquals("none")
        composeRule.onNodeWithText("End").performMouseInput {
            moveTo(Offset(-4f, -4f))
            moveTo(center)
        }
        composeRule.waitUntil(5_000) { textOf("flow-hover") == "hover b" }
        composeRule.onNodeWithTag("flow-hover").assertTextEquals("hover b")

        fun centerInRoot(description: String) =
            composeRule.onNodeWithContentDescription(description, useUnmergedTree = true).fetchSemanticsNode().boundsInRoot.center
        fun textCenterInRoot(text: String) =
            composeRule.onNodeWithText(text, useUnmergedTree = true).fetchSemanticsNode().boundsInRoot.center

        // connectionMode 'strict' (the default), with B selected (raised): with e1 removed, a drag that
        // STARTS on node b's target handle and drops on node a's source handle
        // still creates the edge, in the source -> target direction.
        composeRule.onNodeWithTag("flow-drop-e1").performClick()
        waitForTagText("flow-edge-count", "1")
        val fromHandle = centerInRoot("target handle in")
        val toHandle = centerInRoot("source handle out")
        composeRule.onRoot().performTouchInput {
            down(fromHandle)
            // Past the touch slop first (the drag starts at the slop point), then across.
            moveTo(fromHandle + Offset(-24f, 0f))
            moveTo(Offset((fromHandle.x + toHandle.x) / 2f, (fromHandle.y + toHandle.y) / 2f))
            moveTo(toHandle)
            up()
        }
        composeRule.waitUntil(5_000) { textOf("flow-edge-count") == "2" }
        composeRule.onNodeWithTag("flow-edge-count").assertTextEquals("2")

        // zIndex: A and B overlap, B later in the array, A raised to zIndex 5
        // with nothing selected. A tap where they overlap must reach A.
        composeRule.onNodeWithTag("flow-stack").performClick()
        waitForTagText("flow-a-pos", "0,0")
        waitForTagText("flow-selected-ids", "none")
        composeRule.onRoot().performTouchInput { click(textCenterInRoot("Start")) }
        composeRule.waitUntil(5_000) { textOf("flow-selected-ids") != "none" }
        composeRule.onNodeWithTag("flow-selected-ids").assertTextEquals("a")

        // Auto-pan: holding the dragged node at the canvas edge pans the viewport.
        val vpBefore = textOf("flow-vp")
        val canvas = composeRule.onNodeWithContentDescription("Task flow").fetchSemanticsNode().boundsInRoot
        val grab = textCenterInRoot("Start")
        // While the node is held in the edge band the pan loop runs every frame,
        // so Compose is never idle: drive the test clock by hand for the hold.
        composeRule.mainClock.autoAdvance = false
        composeRule.onRoot().performTouchInput {
            down(grab)
            moveTo(grab + Offset(24f, 0f))
            moveTo(Offset(canvas.right - 6f, grab.y))
        }
        // The pointer stays down between performTouchInput calls: ~0.5s held at the edge.
        repeat(30) { composeRule.mainClock.advanceTimeByFrame() }
        val vpHeld = textOf("flow-vp")
        composeRule.onRoot().performTouchInput { up() }
        composeRule.mainClock.autoAdvance = true
        check(vpHeld != vpBefore) { "holding a node at the canvas edge did not auto-pan (viewport still $vpHeld)" }
        // Tapped past maxZoom (2) so the asserted value is the clamp, not a float product.
        repeat(5) { composeRule.onNodeWithContentDescription("Zoom in").performClick() }
        composeRule.onNodeWithTag("flow-zoom").assertTextEquals("zoom 2.0")
        composeRule.onNodeWithContentDescription("Fit view").performClick()
        composeRule.onNodeWithTag("flow-back").performClick()
        assertTagDisplayed("tasks-page", "after flow-back (/flow -> /tasks)")

        // F6 scale proof: 400 nodes with culling on. Every assertion is a COUNT
        // or an identity, so it is deterministic on any emulator.
        composeRule.onNodeWithTag("tasks-flow-scale").performScrollTo().performClick()
        assertTagDisplayed("flow-scale-page", "after tasks-flow-scale (/tasks -> /flow-scale)")
        composeRule.onNodeWithTag("flow-scale-total").assertTextEquals("0")
        composeRule.onNodeWithTag("flow-scale-load").performClick()
        waitForTagText("flow-scale-total", "400")
        fun gridNode(index: Int) = composeRule.onNodeWithContentDescription("grid node $index", useUnmergedTree = true)
        fun mountedGridNodes() = composeRule
            .onAllNodes(hasContentDescription("grid node ", substring = true), useUnmergedTree = true)
            .fetchSemanticsNodes().size
        composeRule.waitUntil(10_000) { mountedGridNodes() > 0 }
        gridNode(0).assertExists()
        // The ceiling: a phone canvas shows a few columns of 200dp-spaced nodes.
        // Mounting all 400 would mean culling is off.
        val mountedAtOrigin = mountedGridNodes()
        check(mountedAtOrigin in 2..40) { "culling mounted $mountedAtOrigin of 400 nodes at the origin viewport" }
        // The grid renders through a CUSTOM node with its own handles, so its
        // renderer is culled too: one target handle per mounted node, no more.
        val targetHandles = composeRule
            .onAllNodes(hasContentDescription("target handle in"), useUnmergedTree = true)
            .fetchSemanticsNodes().size
        check(targetHandles == mountedAtOrigin) { "custom-node handles are not culled with their nodes: $targetHandles handles for $mountedAtOrigin nodes" }
        // Panning swaps WHICH nodes are mounted: node 0 leaves, node 170 (row 8,
        // column 10, placed exactly at the new viewport origin) arrives.
        composeRule.onNodeWithTag("flow-scale-pan").performClick()
        composeRule.waitUntil(10_000) {
            composeRule.onAllNodes(hasContentDescription("grid node 170"), useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
        }
        gridNode(0).assertDoesNotExist()
        check(mountedGridNodes() <= 40) { "culling mounted ${mountedGridNodes()} nodes after the pan" }
        // A node that scrolled in is live: dragging it reaches the engine.
        val farBefore = textOf("flow-scale-far-pos")
        gridNode(170).performTouchInput {
            down(center)
            moveBy(Offset(24f, 0f))
            moveBy(Offset(40f, 15f))
            moveBy(Offset(40f, 15f))
            up()
        }
        composeRule.waitUntil(5_000) { textOf("flow-scale-far-pos") != farBefore }
        // Pinching out zooms the engine and widens the culled set, and the set
        // stays bounded rather than falling back to every node.
        val zoomBefore = textOf("flow-scale-zoom")
        composeRule.onNodeWithContentDescription("Scale flow").performTouchInput {
            pinch(
                start0 = center + Offset(-200f, 0f),
                end0 = center + Offset(-60f, 0f),
                start1 = center + Offset(200f, 0f),
                end1 = center + Offset(60f, 0f),
            )
        }
        composeRule.waitUntil(5_000) { textOf("flow-scale-zoom") != zoomBefore }
        check(mountedGridNodes() < 200) { "culling mounted ${mountedGridNodes()} of 400 nodes after zooming out" }
        composeRule.onNodeWithTag("flow-scale-back").performClick()
        assertTagDisplayed("tasks-page", "after flow-scale-back (/flow-scale -> /tasks)")

        composeRule
            .onNodeWithTag("tasks-lifecycle")
            .performScrollTo()
            .performClick()
        composeRule
            .onNodeWithTag("lifecycle-page")
            .assertIsDisplayed()
        composeRule.waitUntil(timeoutMillis = 20_000) {
            composeRule
                .onAllNodesWithTag("lc-error")
                .fetchSemanticsNodes()
                .isNotEmpty()
        }
        composeRule
            .onNodeWithTag("lifecycle-back")
            .performClick()
        assertTagDisplayed("tasks-page", "after lifecycle-back (/lifecycle -> /tasks)")

        // Phase 5.6: stats — the 2026-07 P1-sprint vocabulary in one page
        // (Object.keys/values over a declared struct, seeded reduce, Double
        // division, the filter-map flatMap idiom, a 2-param indexed filter
        // with Int×Double coercion, an identity-keyed <For> over strings —
        // key = { it }, the For-by fix this page surfaced). Int-derived
        // texts asserted exactly; Double TEXT deliberately not (Swift and
        // Kotlin stringify Doubles differently) — the average node
        // existing at all proves the Double pipeline.
        composeRule
            .onNodeWithTag("tasks-stats")
            .performScrollTo()
            .performClick()
        composeRule
            .onNodeWithTag("stats-page")
            .assertIsDisplayed()
        composeRule
            .onNodeWithTag("stats-total")
            .assertTextEquals("247")
        composeRule
            .onNodeWithTag("stats-high")
            .assertTextEquals("2")
        assertTagDisplayedAfterScroll("stats-average", "stats: average node")
        // #3255: the plot engine's native HOST — `<SankeyChart>` lowers to a
        // Compose Canvas (PyreonChartCanvas) walking the generated engine's
        // draw list; the testid rides Modifier.testTag on that canvas.
        composeRule
            .onNodeWithTag("stats-flow")
            .performScrollTo()
            .assertIsDisplayed()
        // #3257: `onSelectIndex` — a tap on the canvas runs hitSankeyIndex over the
        // same layout the canvas painted and binds the node index. The first band
        // (Backlog) is at x 80–96 dp (the host's gutter), nearly full height; the
        // tap position is in px, so the dp offset is scaled by the density.
        composeRule
            .onNodeWithTag("stats-flow-pick")
            .assertTextEquals("-1")
        val flowDensity = composeRule.density.density
        composeRule
            .onNodeWithTag("stats-flow")
            .performTouchInput { click(Offset(88f * flowDensity, 80f * flowDensity)) }
        waitForTagText("stats-flow-pick", "0")
        // #3263: `<PlotChart marks>` natively — a tap on the bars canvas runs
        // plotHitBars over the spec the canvas painted; (90, 100) dp is inside
        // the first bar, with or without the preset strip below the plot.
        composeRule
            .onNodeWithTag("stats-bars")
            .performScrollTo()
            .assertIsDisplayed()
        // The canvas carries the engine's DATA DESCRIPTION as its content
        // description (the web `aria-label`'s sentence), so TalkBack says what
        // the chart shows rather than announcing an unlabelled Canvas. Asserted
        // through the stable `assertContentDescriptionContains` rather than a
        // typed semantics read — this file's own note says an untyped config
        // read is the construct that compiles here, and a diagnostic must not
        // be the thing that breaks the build.
        composeRule
            .onNodeWithTag("stats-bars")
            .assertContentDescriptionContains("Scores by subject", substring = true)
        // Beyond the one-sentence description, each datum is its own TalkBack
        // node (PyreonChartPoints) labelled with the web table's row, so a
        // swipe walks the data and explore-by-touch finds the bar under the
        // finger. Exact match: "art, Score 91" is the second subject's row.
        composeRule
            .onNodeWithContentDescription("art, Score 91", useUnmergedTree = true)
            .assertExists()
        composeRule
            .onNodeWithTag("stats-bars")
            .assertContentDescriptionContains("3 categories", substring = true)
        composeRule
            .onNodeWithTag("stats-bars-pick")
            .assertTextEquals("-1")
        composeRule
            .onNodeWithTag("stats-bars")
            .performTouchInput { click(Offset(90f * flowDensity, 100f * flowDensity)) }
        waitForTagText("stats-bars-pick", "0")
        // #3268: `<PlotChart dataZoom>` — the pinch itself is asserted on the
        // iOS twin (PyreonTasksUITests), where XCUIElement.pinch(withScale:) is
        // a mature API. It is NOT asserted here: Compose's synthetic
        // `pinch()` has to drive `detectTransformGestures` past touch slop
        // through injected multi-touch, this repo has no working precedent for
        // that, and the assertion shipped un-compiled (its import was missing)
        // so it had never once run. The emit is verified separately:
        // `detectTransformGestures` on Kotlin and `MagnificationGesture` on
        // Swift, each in its OWN pointerInput block so the tap detector cannot
        // swallow the gesture.
        // #3270: the zoomPresets strip is asserted on the iOS twin, not here,
        // for the same reason as the pinch above — and this one is a coordinate
        // problem, not a gesture one. The strip is laid out RIGHT-ALIGNED from
        // MEASURED label widths, and the two targets measure differently:
        // Android's `pyreonChartMeasure` uses android.graphics.Paint (Roboto),
        // the Swift runtime uses its own metric. The hard-coded 72dp/25dp
        // offsets in this test were copied from the iOS twin, where they are
        // correct; on Android the buttons simply are not there, so the tap
        // lands off-button and leaves the window unchanged.
        //
        // Making it target-correct would mean the test re-deriving the layout
        // the engine computed — i.e. reimplementing renderPresets in the
        // assertion. The iOS twin already proves the whole chain end to end
        // (pinch → GLOBAL index 1, 'last 1' → 2, 'all' → 0) on a real
        // simulator, so the behaviour is device-proven; what is missing here
        // is only a second copy of that proof.
        // #3272: the legend tap toggle is asserted on the iOS twin only, for
        // the SAME reason as the preset strip above: the 'Score' entry's box is
        // sized from the MEASURED width of its label, and Android measures
        // through android.graphics.Paint (Roboto) while the Swift runtime uses
        // its own metric. A tap at a hard-coded 20dp is inside the entry on one
        // target and outside it on the other, so the series never hides and the
        // band tap reports 0 rather than -1. Confirmed on the device gate.
        //
        // The navigator (#3274) and brush (#3277) blocks below stay: they are
        // positioned by GEOMETRY (fractions of the strip width, constant strip
        // heights), not by measured text, so they are not subject to this.
        // #3274: the navigator strip (x 8…W-8dp, centred 40dp above the bottom).
        // Left handle dragged right by 55% → rows 1..2 → the first band is the
        // GLOBAL index 1; the band dragged left by 55% → rows 0..1 → 0 again.
        composeRule
            .onNodeWithTag("stats-bars")
            .performTouchInput {
                // A real finger moves in many small steps; one 55%-wide jump is
                // an input no user produces, and the emulator run is the only
                // place this gesture is exercised — so drive it the way a hand does.
                val navY = height - 40f * flowDensity
                val stripW = width - 16f * flowDensity
                down(Offset(10f * flowDensity, navY))
                repeat(10) { moveBy(Offset(stripW * 0.055f, 0f)) }
                up()
            }
        // The window itself, through onZoom: a failure here names what the
        // drag did (or did not) do before any tap is interpreted.
        waitForTagText("stats-zoom", "55-100")
        composeRule
            .onNodeWithTag("stats-bars")
            .performTouchInput { click(Offset(90f * flowDensity, 100f * flowDensity)) }
        waitForTagText("stats-bars-pick", "1")
        composeRule
            .onNodeWithTag("stats-bars")
            .performTouchInput {
                val navY = height - 40f * flowDensity
                val stripW = width - 16f * flowDensity
                down(Offset(8f * flowDensity + stripW * 0.775f, navY))
                repeat(10) { moveBy(Offset(-stripW * 0.055f, 0f)) }
                up()
            }
        composeRule
            .onNodeWithTag("stats-bars")
            .performTouchInput { click(Offset(90f * flowDensity, 100f * flowDensity)) }
        waitForTagText("stats-bars-pick", "0")
        // #3277: the brush-only line chart — a drag across its plot selects every
        // row → '0-2' through the named onBrush; a tap clears → 'none'.
        composeRule
            .onNodeWithTag("stats-brush-sel")
            .assertTextEquals("none")

        // The INDICATOR marks, on the device — mirror of the iOS assertion.
        // `sma` lowers to the crossing `smaValues` and the `bollinger` spread
        // expands to a band plus its middle line; "upper bound" in the content
        // description is true only if the two-channel a11y crossing worked AND
        // the envelope arithmetic produced numbers. `performScrollTo` because a
        // tap is not the only thing a Compose node needs to be reachable for.
        composeRule
            .onNodeWithTag("stats-indicators")
            .performScrollTo()
            .assertIsDisplayed()
        composeRule
            .onNodeWithTag("stats-indicators")
            .assertContentDescriptionContains("Weekly load", substring = true)
        composeRule
            .onNodeWithTag("stats-indicators")
            .assertContentDescriptionContains("upper bound", substring = true)
        composeRule
            .onNodeWithTag("stats-indicators")
            .assertContentDescriptionContains("lower bound", substring = true)
        composeRule
            .onNodeWithTag("stats-brush")
            .performScrollTo()
            .performTouchInput {
                down(Offset(50f * flowDensity, 60f * flowDensity))
                moveTo(Offset(width - 30f * flowDensity, 60f * flowDensity))
                up()
            }
        waitForTagText("stats-brush-sel", "0-2")
        composeRule
            .onNodeWithTag("stats-brush")
            .performTouchInput { click(Offset(60f * flowDensity, 60f * flowDensity)) }
        waitForTagText("stats-brush-sel", "none")
        composeRule
            .onNodeWithTag("stats-back")
            .performScrollTo()
            .performClick()
        assertTagDisplayed("tasks-page", "after stats-back (/stats -> /tasks)")

        // #3279: the DASHBOARD — the native wave's gate: six families on one
        // shared-source page; the funnel repaints from a signal (tap reads
        // 'Leads', drop the stage, the same tap reads 'Qualified'); the gauge
        // reads a signal a button moves (40 → 65).
        // The tasks page is a <For> list (a LazyColumn) with no <Scroll> around
        // it, so there is no scrollable ancestor for performScrollTo() to use —
        // the sibling `tasks-stats` button above is tapped the same way. The
        // first run to reach this line failed on exactly that.
        composeRule
            .onNodeWithTag("tasks-dashboard")
            .performScrollTo()
            .performClick()
        assertTagDisplayed("dash-page", "after tasks-dashboard (/tasks -> /dashboard)")
        composeRule
            .onNodeWithTag("dash-stage")
            .assertTextEquals("none")
        composeRule
            .onNodeWithTag("dash-funnel")
            .performTouchInput { click(Offset(width / 2f, 30f * flowDensity)) }
        waitForTagText("dash-stage", "Leads")
        composeRule
            .onNodeWithTag("dash-drop")
            .performScrollTo()
            .performClick()
        composeRule
            .onNodeWithTag("dash-funnel")
            .performTouchInput { click(Offset(width / 2f, 30f * flowDensity)) }
        waitForTagText("dash-stage", "Qualified")
        composeRule
            .onNodeWithTag("dash-load")
            .assertTextEquals("40")
        composeRule
            .onNodeWithTag("dash-load-up")
            .performScrollTo()
            .performClick()
        waitForTagText("dash-load", "65")
        for (id in listOf("dash-gauge", "dash-pie", "dash-radar", "dash-heat", "dash-tree", "dash-box")) {
            composeRule.onNodeWithTag(id).assertExists()
        }
        // The radar's tap (see the iOS twin for the geometry: the first vertex
        // sits at (W/2, 46dp) on a 200dp-tall radar with labels on).
        composeRule.onNodeWithTag("dash-radar-hit").assertTextEquals("none")
        composeRule
            .onNodeWithTag("dash-radar")
            .performScrollTo()
            .performTouchInput { click(Offset(width / 2f, 46f * flowDensity)) }
        waitForTagText("dash-radar-hit", "S0A0")
        // The boxplot host crossed: a tap in the left third is box 0, in the right third box 1.
        composeRule.onNodeWithTag("dash-box-pick").assertTextEquals("-1")
        composeRule
            .onNodeWithTag("dash-box")
            .performScrollTo()
            .performTouchInput { click(Offset(width * 0.35f, height / 2f)) }
        waitForTagText("dash-box-pick", "0")
        composeRule
            .onNodeWithTag("dash-box")
            .performTouchInput { click(Offset(width * 0.8f, height / 2f)) }
        waitForTagText("dash-box-pick", "1")
        composeRule
            .onNodeWithTag("dash-back")
            .performScrollTo()
            .performClick()
        assertTagDisplayed("tasks-page", "after dash-back (/dashboard -> /tasks)")

        // The GALLERY — the ten chart families that had never rendered on a
        // device. Nine of nineteen lowered hosts were device-proven before
        // this; the other ten rested on stub typechecking, which catches a type
        // error and cannot catch a chart that paints nothing.
        //
        // `tasks-gallery` lives on the same LazyColumn-backed tasks page as
        // `tasks-dashboard` above. It has no ancestor exposing Compose's Scroll
        // semantics action, so `performScrollTo()` here fails before the click.
        // Inside the gallery, scroll each chart into view: ten charts do not fit
        // on a phone, and an off-screen assertion is not device render proof.
        composeRule
            .onNodeWithTag("tasks-gallery")
            .performScrollTo()
            .performClick()
        assertTagDisplayed("gal-page", "after tasks-gallery (/tasks -> /gallery)")
        for (tag in listOf(
            "gal-calendar", "gal-candlestick", "gal-gantt", "gal-graph", "gal-map",
            "gal-parallel", "gal-polar", "gal-river", "gal-sunburst", "gal-tree",
            "gal-grammar-bars", "gal-grammar-pie",
            "gal-direct-labels", "gal-date-axis", "gal-zoom-window", "gal-cell-visualmap",
        )) {
            composeRule.onNodeWithTag(tag).performScrollTo().assertIsDisplayed()
        }
        // The stable `<Chart>` grammar on device. Its bars expose one TalkBack
        // node per subject; a click at the centre of the "math" node lands on
        // the first bar beneath it (the nodes take no pointer input), so the
        // chart's `onSelect` reports 0 — which proves the node sits over its
        // bar, the property explore-by-touch depends on.
        composeRule.onNodeWithTag("gal-grammar-bars").performScrollTo()
        composeRule
            .onNodeWithContentDescription("math, Points 82", useUnmergedTree = true)
            .assertExists()
            .performClick()
        waitForTagText("gal-grammar-pick", "0")
        // The framework-wide colour mode: under <ColorModeProvider mode="dark"> a
        // component's own useColorMode() reads "dark" whatever the device says
        // (the emulator runs light), because the provider pins the
        // configuration's night bit for its subtree.
        composeRule.onNodeWithTag("gal-color-mode").performScrollTo().assertTextEquals("dark")
        // The map ROAMS: a horizontal drag pans it, so its pixels change.
        // Driven as a hand does, like the flow and dataZoom drags above: past the
        // touch slop first, then many small steps. One 400ms `swipe` intermittently
        // never started `detectTransformGestures` (the gallery's vertical scroll
        // competes for the same touch), failing unrelated PRs with "did not pan".
        val roamMap = centred("gal-map")
        val mapBefore = waitForChartPaint("gal-map", roamMap)
        roamMap.performTouchInput {
            down(Offset(width * 0.3f, height * 0.5f))
            moveBy(Offset(24f * flowDensity, 0f))
            repeat(10) { moveBy(Offset(12f * flowDensity, 0f)) }
            up()
        }
        val panned = runCatching { composeRule.waitUntil(5_000) { !mapBefore.sameAs(roamMap.captureToImage().asAndroidBitmap()) } }.isSuccess
        if (!panned) {
            // Say what the map looked like before and after, so the next CI hit tells
            // "never painted" from "painted, but the drag never started".
            val mapAfter = roamMap.captureToImage().asAndroidBitmap()
            var changed = 0
            if (mapAfter.width == mapBefore.width && mapAfter.height == mapBefore.height) {
                for (y in 0 until mapAfter.height) for (x in 0 until mapAfter.width) if (mapAfter.getPixel(x, y) != mapBefore.getPixel(x, y)) changed++
            }
            throw AssertionError(
                "dragging the roaming map did not pan it: before ${paintSummary(mapBefore)}; after ${paintSummary(mapAfter)}; " +
                    "$changed px changed; ${nodePlace("gal-map")}; drag from (30%, 50%) by 144dp in 11 steps",
            )
        }
        composeRule.onNodeWithTag("gal-geo-trail").performScrollTo().assertIsDisplayed()
        // The toolbox (dataZoom, back, dataView, line, bar, restore — right-aligned, 25dp apart at the top).
        val toolbox = centred("gal-toolbox")
        val tool = { i: Int -> toolbox.performTouchInput { click(Offset(width - (9.5f + 25f * (5 - i)).dp.toPx(), 9.5.dp.toPx())) } }
        tool(0)
        composeRule.waitForIdle()
        toolbox.performTouchInput { swipe(start = Offset(width * 0.5f, height * 0.5f), end = Offset(width * 0.58f, height * 0.5f), durationMillis = 600) }
        composeRule.waitForIdle()
        val zoomText = composeRule.onNodeWithTag("gal-toolbox-zoom").performScrollTo()
        zoomText.assert(androidx.compose.ui.test.SemanticsMatcher("zoomed away from 0-100") { n -> n.config.getOrNull(androidx.compose.ui.semantics.SemanticsProperties.Text)?.joinToString("") { it.text } != "0-100" })
        centred("gal-toolbox")
        tool(1)
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("gal-toolbox-zoom").performScrollTo().assertTextEquals("0-100")
        centred("gal-toolbox")
        tool(2)
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("pyreon-dataview").assertExists()
        composeRule.onNodeWithTag("pyreon-dataview-close").performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("pyreon-dataview").assertDoesNotExist()
        // dispatchAction: the handle's dataZoom and restore move the window the toolbox moves.
        composeRule.onNodeWithTag("gal-h-zoom").performScrollTo().performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("gal-toolbox-zoom").performScrollTo().assertTextEquals("0-50")
        composeRule.onNodeWithTag("gal-h-reset").performScrollTo().performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("gal-toolbox-zoom").performScrollTo().assertTextEquals("0-100")
        // saveAsImage on a family chart: the offscreen PNG reaches onSaveImage.
        composeRule.onNodeWithTag("gal-save").performScrollTo()
        composeRule.onNodeWithTag("pyreon-save-image").performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("gal-saved").performScrollTo().assertTextEquals("data:image/png;")
        // The area brush: a lineX drag over the middle bars reports some of them; a tap clears it.
        val brushChart = composeRule.onNodeWithTag("gal-brush").performScrollTo()
        brushChart.performTouchInput { swipe(start = Offset(width * 0.4f, height * 0.5f), end = Offset(width * 0.66f, height * 0.5f), durationMillis = 600) }
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("gal-brush-count").performScrollTo().assert(androidx.compose.ui.test.SemanticsMatcher("a partial brush selection") { n -> (n.config.getOrNull(androidx.compose.ui.semantics.SemanticsProperties.Text)?.joinToString("") { it.text } ?: "") in listOf("1:1", "1:2", "1:3", "1:4", "1:5") })
        composeRule.onNodeWithTag("gal-brush").performScrollTo().performTouchInput { click(Offset(width * 0.5f, height * 0.5f)) }
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("gal-brush-count").performScrollTo().assertTextEquals("1:0")
        // selectedMode="series": a tap pins the whole series it lands on and still reports the datum under it.
        val seriesChart = composeRule.onNodeWithTag("gal-series-select").performScrollTo()
        seriesChart.performTouchInput { click(Offset(width * 0.15f, height * 0.82f)) }
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("gal-series-select-datum").performScrollTo().assert(androidx.compose.ui.test.SemanticsMatcher("a series-mode tap reports a datum") { n -> (n.config.getOrNull(androidx.compose.ui.semantics.SemanticsProperties.Text)?.joinToString("") { it.text } ?: "") != "none" })
        // universalTransition: toggling from 3 to 5 rows morphs instead of crashing, and settles on the new count.
        composeRule.onNodeWithTag("gal-growth").performScrollTo().assertIsDisplayed()
        composeRule.onNodeWithTag("gal-growth-toggle").performScrollTo().performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("gal-growth-count").performScrollTo().assertTextEquals("5")
        composeRule.onNodeWithTag("gal-growth-toggle").performScrollTo().performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("gal-growth-count").performScrollTo().assertTextEquals("3")
        // `@pyreon/flow/webview` on device — mirror of the iOS assertion: the
        // hosted renderer's `fit-view` posts `viewport-change` back over the
        // bridge into native Text; a second command id moves the count 1→2.
        composeRule.onNodeWithTag("gal-flow-webview").performScrollTo().assertExists()
        waitForTagText("gal-flow-webview-event", "viewport-change")
        waitForTagText("gal-flow-webview-events", "1")
        composeRule.onNodeWithTag("gal-flow-webview-fit").performScrollTo().performClick()
        waitForTagText("gal-flow-webview-events", "2")
        // F5: a node tap INSIDE the WebView reaches native `onSelect`. The graph is
        // one symmetric row, so fit-view centres the middle node and a tap at the
        // WebView's centre hits it; the touch is injected into the Compose root and
        // routed to the embedded WebView like a finger would be.
        waitForTagText("gal-flow-webview-selected", "none")
        // An unsized WebView used to collapse to ~18dp, leaving the fitted graph no
        // room and the centre tap nowhere to land. It now takes the web
        // `<iframe>`'s 150dp default.
        // Semantics size is CLIPPED to what is on screen, so measure the LAYOUT.
        // The View itself is the thing that must be tall: a padded Compose slot
        // around an 18dp WebView looks right here and still misses the tap.
        composeRule.onNodeWithTag("gal-flow-webview").performScrollTo()
        val webHeight = composeRule.onNodeWithTag("gal-flow-webview").fetchSemanticsNode().layoutInfo.height
        check(webHeight >= with(composeRule.density) { 149.dp.roundToPx() }) {
            "an unsized FlowWebView must get the iframe's 150dp default height, measured ${webHeight}px"
        }
        tapFlowWebViewCentre()
        waitForTagText("gal-flow-webview-selected", "transform")
        // Swapping the graph re-renders IN PLACE: the same tap now selects the new
        // middle node.
        composeRule.onNodeWithTag("gal-flow-webview-swap").performScrollTo().performClick()
        composeRule.waitForIdle()
        // The swapped graph crosses the JSON bridge asynchronously and the host
        // reports nothing when it has rendered, so one tap after a fixed wait
        // can land on the OLD graph. Tap until the new node answers, within
        // 10s: every tap is harmless, and the assertion is unchanged.
        val swapDeadline = SystemClock.uptimeMillis() + 10_000
        while (true) {
            tapFlowWebViewCentre()
            val answered = runCatching {
                composeRule.waitUntil(1_500) { textOf("gal-flow-webview-selected") == "enrich" }
            }.isSuccess
            if (answered || SystemClock.uptimeMillis() > swapDeadline) break
        }
        waitForTagText("gal-flow-webview-selected", "enrich")
        // A graph the hosted renderer cannot draw reaches native `onError`.
        composeRule.onNodeWithTag("gal-flow-webview-broken").performScrollTo().assertExists()
        waitForTagText("gal-flow-webview-failure", "error")
        // RELOAD: swapping `html` reloads the hosted page, and the NEW page must
        // receive the graph again and answer over the reverse bridge.
        composeRule.onNodeWithTag("gal-flow-webview-reload-status").performScrollTo()
        waitForTagText("gal-flow-webview-reload-status", "a:3")
        composeRule.onNodeWithTag("gal-flow-webview-reload-swap").performScrollTo().performClick()
        waitForTagText("gal-flow-webview-reload-status", "b:3")
        composeRule
            .onNodeWithTag("gal-back")
            .performScrollTo()
            .performClick()
        assertTagDisplayed("tasks-page", "after gal-back (/gallery -> /tasks)")

        // Phase 5b: the TOOLKIT screen — where eleven previously snippet-only
        // packages actually run. The web e2e asserts the same values in a
        // browser; this is the Android half. Until it existed the screen was
        // COMPILE-proven on device and nothing more.
        //
        // Values, not existence: a permissions container that wrongly denies
        // renders "false", which is displayed just as happily as "true".
        composeRule
            .onNodeWithTag("tasks-toolkit")
            .performScrollTo()
            .performClick()

        composeRule.waitUntil(timeoutMillis = 15_000) {
            composeRule
                .onAllNodesWithTag("toolkit-page")
                .fetchSemanticsNodes()
                .isNotEmpty()
        }
        composeRule
            .onNodeWithTag("toolkit-page")
            .assertIsDisplayed()

        // i18n: the TRANSLATED title. A missing catalogue renders the key.
        composeRule
            .onNodeWithTag("toolkit-title")
            .assertTextEquals("Toolkit")
        // url-state: the default reaches the view through the router's query.
        composeRule
            .onNodeWithTag("toolkit-filter")
            .assertTextEquals("all")
        // permissions: seeded with tasks.write, so the check GRANTS.
        composeRule
            .onNodeWithTag("toolkit-perm")
            .assertTextEquals("true")
        // a11y: `announce(i18n.t('saved'))` reaches TalkBack. Android speaks a
        // live region that is ON SCREEN, so the compiler wraps an announcing
        // component in PyreonA11yHost; before it did, `announce` compiled and
        // silently did nothing. Assert the message lands in a POLITE live
        // region (the call passes no politeness), which is what TalkBack reads.
        // toast: keep this one toast on screen long enough to assert it. The
        // harness shortens every toast to 1ms (see shortenToastAutoDismiss), so
        // make it persistent instead -- 0 schedules NO dismissal, which also
        // leaves nothing pending for waitForIdle -- and clear it afterwards.
        PyreonToast.defaultDurationMillis = 0
        composeRule
            .onNodeWithTag("toolkit-save")
            .performScrollTo()
            .performClick()
        // `<Toaster />` sits beside the RouterView. Until the router emit kept
        // RouterView's siblings, the Toaster was dropped on Android entirely:
        // every toast() compiled and showed nothing.
        val savedToast = hasTestTag("pyreon-toast") and hasText("Saved")
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodes(savedToast, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
        }
        // dismiss: the card's button removes it (after its leave animation).
        composeRule
            .onNode(hasTestTag("pyreon-toast-dismiss"), useUnmergedTree = true)
            .performClick()
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodes(savedToast, useUnmergedTree = true).fetchSemanticsNodes().isEmpty()
        }
        PyreonToast.defaultDurationMillis = 1
        val politeSaved = SemanticsMatcher("a polite live region announcing 'Saved'") { node ->
            node.config.getOrNull(SemanticsProperties.LiveRegion) == LiveRegionMode.Polite &&
                node.config.getOrNull(SemanticsProperties.ContentDescription)?.firstOrNull() == "Saved"
        }
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodes(politeSaved, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
        }
        // crash reporting: recorded, then PROVEN persisted by reading the app's
        // own files dir from the test process.
        //
        // `hadCrash` reflects the PREVIOUS session, so it cannot be asserted in
        // the run that records -- and the tempting alternative is worthless
        // here: this repo already has a `todosPersistAcrossActivityRecreation`
        // that passed against an in-memory store, because activity recreation
        // keeps the PROCESS. Reading the file the reporter actually wrote does
        // not have that hole. (iOS proves the same thing across a real
        // terminate + relaunch, which XCUITest can do and Compose cannot.)
        composeRule
            .onNodeWithTag("toolkit-crash-record")
            .performScrollTo()
            .performClick()
        // SURVIVED: the statement after recordError still ran.
        composeRule
            .onNodeWithTag("toolkit-crash-note")
            .performScrollTo()
            .assertTextEquals("survived")
        // FIRED: the report reached disk, with our message in it. Walking the
        // directory rather than naming a file keeps this robust to the
        // backend's filename choice. The directory was empty when this test
        // started (the orchestrator `pm clear`s the app before every test, see
        // build.gradle.kts), so a report found here was written by THIS run, not
        // left behind by an earlier test or attempt.
        val crashDir = java.io.File(
            InstrumentationRegistry.getInstrumentation().targetContext.filesDir,
            "pyreon-crash",
        )
        val persisted = crashDir.walkTopDown().filter { it.isFile }.toList()
        org.junit.Assert.assertTrue(
            "crash reporter persisted nothing to " + crashDir.absolutePath,
            persisted.isNotEmpty(),
        )
        org.junit.Assert.assertTrue(
            "persisted report did not carry the recorded message",
            persisted.any { it.readText().contains("device-proof") },
        )

        // sync: the CRDT-backed signal was RENDERED but asserted by neither device
        // test until now -- built, shipped, never verified.
        // "0.0", NOT "0" -- a REAL cross-platform divergence this assertion
        // exposed on its first device run, not a formatting nit. The web
        // renders "0" (JS has one number type and prints an integral value
        // without a decimal); both native targets lower a syncedSignal with an
        // integer initial to a DOUBLE, because PyreonScalar.Num carries a
        // Double and Kotlin has no Int case at all. Any app displaying a synced
        // number shows a different string on mobile than on web.
        //
        // Asserted as it behaves rather than as it should, so the divergence is
        // RECORDED rather than hidden by having no assertion -- which is
        // exactly how it survived until now. The real fix is an Int case on the
        // Kotlin scalar, which is a wire-format change of its own.
        composeRule
            .onNodeWithTag("toolkit-synced")
            .performScrollTo()
            .assertTextEquals("0.0")
        // sync: CONVERGENCE through the map handle. The key is written ONLY on
        // the peer doc, so `has` can be true only if applyOps actually merged
        // the peer's ops in. Reading back our own write would pass against a
        // plain Map with no CRDT in it.
        //
        // performScrollTo is not optional here: a Compose <Scroll> keeps every
        // child COMPOSED however far down it sits, so an assertion reads fine
        // off-screen -- but anything that needs the node on-screen does not, and
        // a page that grows past the fold breaks silently without it.
        composeRule
            .onNodeWithTag("toolkit-crdt-map")
            .performScrollTo()
            .assertTextEquals("true")
        // table: one row at pageSize 10 is exactly one page.
        composeRule
            .onNodeWithTag("toolkit-tablepages")
            .assertTextEquals("1")
        // rx: [1,2,3,4] -> evens -> doubled, so a length of 2.
        composeRule
            .onNodeWithTag("toolkit-evens")
            .assertTextEquals("2")
        // state-tree: the model's declared default.
        composeRule
            .onNodeWithTag("toolkit-pagesize")
            .assertTextEquals("20")

        // ui-system: styler + elements lower to native view modifiers. The
        // styling is not assertable through the semantics tree, so assert what
        // is — that each styled wrapper renders its CHILDREN. The web e2e
        // asserts the computed CSS, which only a browser can see.
        assertTagDisplayedAfterScroll("toolkit-card-text", "toolkit: styler Card child")
        assertTagDisplayedAfterScroll("toolkit-rocket-text", "toolkit: rocketstyle child")
        assertTagDisplayedAfterScroll("toolkit-el-a", "toolkit: Element child a")
        assertTagDisplayedAfterScroll("toolkit-el-b", "toolkit: Element child b")

        // attrs + coolgrid: structural wrappers, so what the semantics tree can
        // see is that each renders its leaf. The web e2e asserts attrs' baked
        // `gap` default, which needs a computed style.
        assertTagDisplayedAfterScroll("toolkit-attrs-text", "toolkit: attrs child")
        assertTagDisplayedAfterScroll("toolkit-grid-cell", "toolkit: coolgrid cell")
        // hotkeys: the counter renders at its initial value. The PRESS is not
        // asserted here — the focused key handler needs a hardware keyboard the
        // emulator has no reliable way to drive, so the web e2e owns that half.
        composeRule.onNodeWithTag("toolkit-hotkey").assertTextEquals("0")

        // validation: the schema-driven form. `isValid` derives from errors and
        // an untouched field has none, so submit is what runs the schema.
        composeRule.onNodeWithTag("toolkit-schema-name").performScrollTo().performTextInput("ab")
        composeRule.onNodeWithTag("toolkit-schema-submit").performClick()
        waitForTagText("toolkit-schema-valid", "false")

        // WebView bridge — mirror of the iOS assertion. The hosted page echoes
        // the host-pushed `__pyreonData` back, so both directions land in a
        // native Text the semantics tree can read; asserting inside the WebView
        // is what Compose testing cannot do.
        // Wait for the TEXT, not just the node: the echo is an async
        // WebView round-trip, so the Text exists (empty) before "ping"
        // lands — asserting on existence raced it on the 2-core emulator
        // (bit on #3160, whose emit diff was elsewhere entirely).
        waitForTagText("toolkit-bridge", "ping")

        // machine: the declared initial state, then a transition that must
        // actually MOVE it — the initial value alone would pass against a
        // machine that ignores every event.
        composeRule
            .onNodeWithTag("toolkit-machine")
            .assertTextEquals("off")
        composeRule
            .onNodeWithTag("toolkit-machine-toggle")
            .performScrollTo()
            .performClick()
        waitForTagText("toolkit-machine", "on")
        // storage: the default, since nothing has persisted a value yet.
        composeRule
            .onNodeWithTag("toolkit-storage")
            .assertTextEquals("light")

        // url-state WRITE: flipping it must move the value, which a
        // default-only assertion cannot see.
        snapshotTags()
        composeRule
            .onNodeWithTag("toolkit-filter-done")
            .performScrollTo()
            .performClick()
        waitForTagText("toolkit-filter", "done")
        // The write is a query-only navigation: the screen and its state must
        // survive it (native twin of web #4814).
        waitForTagText("toolkit-machine", "on")

        // performScrollTo() FIRST, like every other interaction on this screen
        // (toolkit-hotkey / toolkit-schema-* / toolkit-machine-toggle /
        // toolkit-filter-done all do). `toolkit-back` sits at the bottom of a
        // ~36-node screen and Compose's performClick does NOT scroll — it
        // resolves the node from the semantics tree, which reads fine past the
        // fold, and clicks coordinates that are off-screen. The app then never
        // navigates and `tasks-page` never appears.
        //
        // This was unreachable until the static-route dispatch fix landed: the
        // test died at the `toolkit-filter` wait three lines up, so the bare
        // click below had never once run.
        composeRule
            .onNodeWithTag("toolkit-back")
            .performScrollTo()
            .performClick()
        assertTagDisplayed("tasks-page", "after toolkit-back (/toolkit?filter=done -> /tasks)")

        // Phase 6: logout — flips the store flag back; lands on /login.
        // Returning from the long toolkit page can preserve a scroll position
        // that leaves the header action outside the viewport. Compose still
        // finds that semantics node, but a bare click then targets off-screen
        // coordinates and silently leaves the route unchanged.
        composeRule
            .onNodeWithTag("tasks-logout")
            .performScrollTo()
            .performClick()

        assertTagDisplayed("login-page", "after tasks-logout (/tasks -> /login)")
    }

    // ── Hosted web flow: browser chrome + fill sizing (#3982, #3956 item 5) ─────────────────────────────────

    /** Wait until the native result readout satisfies [ok], with the readout in the failure message. */
    private fun waitForWebResult(what: String, timeoutMs: Long = 20_000, ok: (String) -> Boolean) {
        try {
            composeRule.waitUntil(timeoutMillis = timeoutMs) { ok(textOf("webhost-result")) }
        } catch (e: Throwable) {
            throw AssertionError("$what — webhost-result is '${textOf("webhost-result")}'", e)
        }
    }

    /** Click a control INSIDE the WebView by its accessible text (the WebView is opaque to Compose). */
    private fun clickInPage(device: UiDevice, text: String) {
        val control = device.wait(Until.findObject(By.text(text)), 20_000)
        assertTrue("'$text' not found in the hosted page; visible: ${webTexts(device)}", control != null)
        control!!.click()
    }

    /** Click a NATIVE dialog button (AlertDialog) by its text. */
    private fun clickDialog(device: UiDevice, text: String) {
        // Case-insensitive: the platform AlertDialog theme renders button labels in caps.
        val label = java.util.regex.Pattern.compile("(?i)" + java.util.regex.Pattern.quote(text))
        val button = device.wait(Until.findObject(By.text(label).clazz("android.widget.Button")), 10_000)
        assertTrue("dialog button '$text' never appeared; visible: ${webTexts(device)}", button != null)
        button!!.click()
    }

    /**
     * A page hosted in `<WebView grow>` on a real emulator. Before #3982 the
     * Android host had NO WebChromeClient, so every one of these silently did
     * nothing: the file input never opened a picker, geolocation was never
     * answered, alert/confirm/prompt had no UI (confirm returned false), and a
     * target=_blank link replaced the page in place. Before #3956 item 5 the view
     * was a fixed 150dp however much room the screen had.
     */
    @Test
    fun webHostChromeAndFill() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val pkg = composeRule.activity.packageName
        // The page's position request goes through the RUNTIME permission flow.
        // Granting it up front isolates what is under test — the per-site consent
        // dialog and the WebView callback being answered — from the system's own
        // permission UI, which differs per API level.
        instrumentation.uiAutomation.grantRuntimePermission(pkg, android.Manifest.permission.ACCESS_FINE_LOCATION)
        instrumentation.uiAutomation.grantRuntimePermission(pkg, android.Manifest.permission.ACCESS_COARSE_LOCATION)
        val device = UiDevice.getInstance(instrumentation)

        composeRule.onNodeWithTag("login-username").performTextInput("abcde")
        composeRule.onNodeWithTag("login-submit").performClick()
        assertTagDisplayed("tasks-page", "after login-submit")
        composeRule.onNodeWithTag("tasks-webhost").performScrollTo().performClick()
        assertTagDisplayed("webhost-page", "after tasks-webhost")

        // ── SIZING ───────────────────────────────────────────────────────────────────────────────
        waitForWebResult("the page never reported its viewport", 120_000) { it.startsWith("size:") }
        val viewportCss = textOf("webhost-result").removePrefix("size:").toIntOrNull() ?: 0
        val density = composeRule.activity.resources.displayMetrics.density
        val viewDp = composeRule.onNodeWithTag("webhost-view").fetchSemanticsNode().size.height / density
        val screenDp = composeRule.activity.resources.displayMetrics.heightPixels / density
        assertTrue("grow did not fill: the WebView is ${viewDp}dp (unsized default 150dp)", viewDp > 300f)
        assertTrue("grow left most of the screen unused: ${viewDp}dp of ${screenDp}dp", viewDp > screenDp * 0.5f)
        assertTrue("the page's own viewport is ${viewportCss}px — the slot grew but the page did not", viewportCss > 300)

        // ── alert ────────────────────────────────────────────────────────────────────────────────
        clickInPage(device, "Alert")
        assertTrue("alert() showed no dialog", device.wait(Until.hasObject(By.text("hello from the page")), 10_000))
        clickDialog(device, "OK")
        waitForWebResult("alert() never returned") { it == "alert:done" }

        // ── confirm: Cancel, then OK ─────────────────────────────────────────────────────────────
        clickInPage(device, "Confirm")
        assertTrue("confirm() showed no dialog", device.wait(Until.hasObject(By.text("Proceed?")), 10_000))
        clickDialog(device, "Cancel")
        waitForWebResult("confirm() Cancel") { it == "confirm:false" }
        clickInPage(device, "Confirm")
        clickDialog(device, "OK")
        waitForWebResult("confirm() OK") { it == "confirm:true" }

        // ── prompt: replace the default text ─────────────────────────────────────────────────────
        clickInPage(device, "Prompt")
        val field = device.wait(Until.findObject(By.clazz("android.widget.EditText")), 10_000)
        assertTrue("prompt() showed no text field", field != null)
        assertTrue("prompt carries the page's default text (was '${field!!.text}')", field.text == "guest")
        field.text = "pyreon"
        clickDialog(device, "OK")
        waitForWebResult("prompt() OK") { it == "prompt:pyreon" }

        // ── geolocation: deny at the per-site prompt, then allow ─────────────────────────────────
        clickInPage(device, "Locate")
        assertTrue(
            "no per-site location prompt; visible: ${webTexts(device)}",
            device.wait(Until.hasObject(By.textContains("wants to use your location")), 15_000),
        )
        clickDialog(device, "Don't allow")
        waitForWebResult("a refused location request must fail with PERMISSION_DENIED") { it == "geo:err:1" }
        clickInPage(device, "Locate")
        assertTrue("no second location prompt", device.wait(Until.hasObject(By.textContains("wants to use your location")), 15_000))
        clickDialog(device, "Allow")
        // Allowed: the request is ANSWERED. Whether a fix arrives depends on the
        // emulator's location provider, so "answered" is the contract asserted;
        // without a WebChromeClient the request is never answered at all, and
        // PERMISSION_DENIED (1) here would mean the grant did not reach the page.
        waitForWebResult("an allowed location request was never answered", 30_000) {
            it == "geo:ok" || it == "geo:err:2" || it == "geo:err:3"
        }
        android.util.Log.i("PyreonWebHostTest", "allowed location request answered: ${textOf("webhost-result")}")

        // ── file input ───────────────────────────────────────────────────────────────────────────
        // A real file to pick: written to Downloads through MediaStore (no permission needed on
        // API 29+), so the system picker has something to offer.
        val pickName = "pyreon-pick-${System.currentTimeMillis()}.txt"
        run {
            val resolver = composeRule.activity.contentResolver
            val values = android.content.ContentValues().apply {
                put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, pickName)
                put(android.provider.MediaStore.MediaColumns.MIME_TYPE, "text/plain")
            }
            val uri = resolver.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)!!
            resolver.openOutputStream(uri)!!.use { it.write("picked from the host".toByteArray()) }
        }
        clickInPage(device, "Pick a file")
        val picker = java.util.regex.Pattern.compile(".*documentsui.*")
        assertTrue(
            "tapping the file input opened no picker; visible: ${webTexts(device)}",
            device.wait(Until.hasObject(By.pkg(picker)), 15_000),
        )
        // Cancel first. A cancelled chooser must still be ANSWERED: if it were not,
        // WebView would never ask again and the second tap below would open nothing.
        device.pressBack()
        assertTrue("the picker did not close", device.wait(Until.gone(By.pkg(picker)), 10_000))
        clickInPage(device, "Pick a file")
        assertTrue("the file input was dead after a cancelled pick", device.wait(Until.hasObject(By.pkg(picker)), 15_000))
        // Now pick the file. The picker opens on Recent, which lists a just-written download;
        // if a build opens elsewhere, go to Downloads through the roots drawer.
        var file = device.wait(Until.findObject(By.text(pickName)), 8_000)
        if (file == null) {
            device.findObject(By.desc(java.util.regex.Pattern.compile("(?i)show roots")))?.click()
            device.wait(Until.findObject(By.text(java.util.regex.Pattern.compile("(?i)downloads"))), 5_000)?.click()
            file = device.wait(Until.findObject(By.text(pickName)), 10_000)
        }
        assertTrue("the picker never listed $pickName; visible: ${webTexts(device)}", file != null)
        file!!.click()
        waitForWebResult("the picked file never reached the page's <input type=file>", 20_000) { it == "file:1:$pickName" }

        // ── target="_blank" ──────────────────────────────────────────────────────────────────────
        clickInPage(device, "External link")
        val leaveBy = SystemClock.uptimeMillis() + 20_000
        while (device.currentPackageName == pkg && SystemClock.uptimeMillis() < leaveBy) SystemClock.sleep(250)
        assertTrue(
            "target=_blank did not hand the URL to another app (foreground: ${device.currentPackageName})",
            device.currentPackageName != pkg,
        )
        device.pressBack()
        assertTrue("did not return to the app", device.wait(Until.hasObject(By.pkg(pkg).depth(0)), 20_000))
        assertTagDisplayed("webhost-page", "the hosted page must be kept, not replaced by the link")
    }

    /**
     * A download the hosted page starts (#4828). Before, the WebView had no
     * DownloadListener and the page's "export" did nothing. The page builds a
     * CSV in a `blob:` URL behind a DETACHED `<a download="pyreon-tasks.csv">`
     * clicked from script: the name must survive (WebView's listener does not
     * pass the `download` attribute; the host's shim remembers it), the host
     * must report it to `onDownload`, then read the blob from the page and open
     * the system "save as" picker with it.
     *
     * The page sends `Content-Security-Policy: connect-src 'self'` (#4945),
     * which refuses `fetch(blob:)`: the host used to read the blob that way and
     * dropped the download with only a log line. It must keep the Blob from
     * `URL.createObjectURL` and read it without the network stack, and a
     * failure would have reached `onDownloadError` (`webhost-download-error`)
     * instead of nothing.
     */
    @Test
    fun webHostDownloadReachesOnDownloadAndTheSavePicker() {
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        val pkg = composeRule.activity.packageName
        composeRule.onNodeWithTag("login-username").performTextInput("abcde")
        composeRule.onNodeWithTag("login-submit").performClick()
        assertTagDisplayed("tasks-page", "after login-submit")
        composeRule.onNodeWithTag("tasks-webhost").performScrollTo().performClick()
        assertTagDisplayed("webhost-page", "after tasks-webhost")
        // The page is ready once it has reported its size.
        waitForWebResult("the page never loaded", 120_000) { it.startsWith("size:") }

        clickInPage(device, "Download CSV")
        // onDownload fires once the blob is fully read, which is also when the
        // system picker opens and covers the app: the app's Compose tree is not
        // reachable until the picker closes, so the callback is checked after.
        val picker = java.util.regex.Pattern.compile(".*documentsui.*")
        if (!device.wait(Until.hasObject(By.pkg(picker)), 20_000)) {
            throw AssertionError(
                "the page's blob download (under connect-src 'self') opened no save picker; onDownloadError: '${textOf("webhost-download-error")}'; visible: ${webTexts(device)}",
            )
        }
        // The picker offers the page's file name.
        assertTrue(
            "the save picker does not offer pyreon-tasks.csv; visible: ${webTexts(device)}",
            device.wait(Until.hasObject(By.text(java.util.regex.Pattern.compile("pyreon-tasks.*\\.csv"))), 10_000),
        )
        // Cancel. The first Back may only close the keyboard over the file name.
        var closed = false
        for (attempt in 0 until 3) {
            device.pressBack()
            if (device.wait(Until.gone(By.pkg(picker)), 5_000)) {
                closed = true
                break
            }
        }
        assertTrue("the save picker did not close", closed)
        assertTrue("did not return to the app", device.wait(Until.hasObject(By.pkg(pkg).depth(0)), 20_000))
        assertTagDisplayed("webhost-page", "the hosted page must survive the save picker")
        try {
            composeRule.waitUntil(timeoutMillis = 20_000) { textOf("webhost-download").startsWith("pyreon-tasks.csv|") }
        } catch (e: Throwable) {
            throw AssertionError("onDownload never reported the download — webhost-download is '${textOf("webhost-download")}'", e)
        }
        android.util.Log.i("PyreonWebHostTest", "onDownload reported: ${textOf("webhost-download")}")
        // Cancelling the picker is the user's choice, not a failed download.
        assertEquals("no download error may be reported", "none", textOf("webhost-download-error"))
    }
}
