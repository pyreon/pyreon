// PyreonWebViewDocumentStartTest — the reverse bridge exists before a hosted
// page's FIRST script (#4958).
//
// `window.pyreonPostMessage` used to be defined by `evaluateJavascript` from
// `onPageStarted`, which races the new document's own scripts: a page that
// checks for the bridge while it starts found nothing on some loads and never
// posted. The host now registers the bridge with androidx.webkit's
// `addDocumentStartJavaScript` before each load, and where the WebView lacks
// `DOCUMENT_START_SCRIPT` the bridge appears late but announces itself with
// `pyreonready`.
//
// The page is the issue's: its first inline script looks ONCE. With document
// start supported every load must report `startup:function`; without it, every
// load must still report (`startup:undefined:then-ready` is allowed), so no
// load is ever silent. Inline html (the `file://` origin, which needs the `*`
// rule plus the script's own guard) is loaded many times via `reloadKey`; a
// remote page comes from the CI stream server on http://127.0.0.1:8791 (exact
// origin rule), like PyreonWebViewOriginScopeTest. The iOS twin is
// `PyreonWebViewTests.bridgeAtDocumentStart` (a real WKWebView on macOS).

package com.pyreon

import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.webkit.WebViewFeature
import com.pyreon.runtime.PyreonWebView
import com.pyreon.runtime.PyreonWebViewRendering
import java.util.concurrent.CopyOnWriteArrayList
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class PyreonWebViewDocumentStartTest {
    @get:Rule
    val rule = createComposeRule()

    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    private val messages = CopyOnWriteArrayList<String>()
    private var root: View? = null

    @Before
    fun softwareWebViews() {
        // The CI emulator renders hardware WebViews blank (see PyreonWebViewRendering).
        PyreonWebViewRendering.softwareLayer = true
    }

    @After
    fun restore() {
        PyreonWebViewRendering.softwareLayer = false
    }

    private val documentStart: Boolean get() = WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)

    /** Set by build.gradle.kts when CI=true: the gate's emulator image. */
    private val onCi: Boolean get() = InstrumentationRegistry.getArguments().getString("pyreonCi") == "true"

    /**
     * Without DOCUMENT_START_SCRIPT this test only proves the fallback (every load
     * still reports, via pyreonready), and the regression lock is gone. Locally a
     * device without it is tolerated; on CI it fails, so a change of emulator
     * image cannot quietly turn the lock off.
     */
    @Before
    fun documentStartOnTheGateImage() {
        if (onCi && !documentStart) {
            fail(
                "[Pyreon] the CI emulator's system WebView does not support androidx.webkit DOCUMENT_START_SCRIPT, " +
                    "so PyreonWebViewDocumentStartTest cannot prove the bridge exists at document start (#4958). " +
                    "Use an emulator image whose WebView supports it, or update the WebView on the image.",
            )
        }
    }

    private fun collect(v: View, out: MutableList<WebView>) {
        if (v is WebView) out.add(v)
        if (v is ViewGroup) for (i in 0 until v.childCount) collect(v.getChildAt(i), out)
    }

    private fun mainFrameUrl(): String {
        val out = ArrayList<WebView>()
        var url = "none"
        instrumentation.runOnMainSync {
            root?.let { collect(it, out) }
            url = out.joinToString { it.url ?: "null" }
        }
        return url
    }

    private fun waitForMessages(count: Int, what: String) {
        try {
            rule.waitUntil(30_000) { messages.size >= count }
        } catch (e: Throwable) {
            fail("$what: expected $count startup reports, got ${messages.toList()} (document start supported: $documentStart; main frame: ${mainFrameUrl()})")
        }
    }

    /** Every load reported, and with document start every load saw the bridge synchronously. */
    private fun assertEveryLoadSawTheBridge(loads: Int) {
        assertEquals("one report per load, none lost or doubled: $messages", loads, messages.size)
        for (m in messages) {
            if (documentStart) {
                assertEquals("the page's first script must find the bridge on every load (document start supported)", "startup:function", m)
            } else if (m != "startup:function") {
                assertEquals("without document start the late bridge must announce itself", "startup:undefined:then-ready", m)
            }
        }
    }

    @Test
    fun inlineHtmlFindsTheBridgeInItsFirstScriptOnEveryLoad() {
        val reload = mutableIntStateOf(0)
        rule.setContent {
            root = LocalView.current
            PyreonWebView(
                html = "<!doctype html><html><head><script>$STARTUP_SCRIPT</script></head><body>startup</body></html>",
                reloadKey = reload.intValue.toString(),
                onMessage = { messages.add(it) },
                modifier = Modifier.fillMaxWidth().height(120.dp),
            )
        }
        waitForMessages(1, "the first load")
        // The issue: it worked on the first load and failed on a later one.
        for (n in 2..LOADS) {
            rule.runOnIdle { reload.intValue = n }
            waitForMessages(n, "load $n")
        }
        // Nothing late (a second announcement) after the last load settled.
        Thread.sleep(1_000)
        assertEveryLoadSawTheBridge(LOADS)
    }

    @Test
    fun aRemotePageFindsTheBridgeInItsFirstScript() {
        val reload = mutableIntStateOf(0)
        rule.setContent {
            root = LocalView.current
            PyreonWebView(
                src = "http://127.0.0.1:8791/webview/startup",
                reloadKey = reload.intValue.toString(),
                onMessage = { messages.add(it) },
                modifier = Modifier.fillMaxWidth().height(120.dp),
            )
        }
        waitForMessages(1, "the first load")
        for (n in 2..REMOTE_LOADS) {
            rule.runOnIdle { reload.intValue = n }
            waitForMessages(n, "load $n")
        }
        Thread.sleep(1_000)
        assertEveryLoadSawTheBridge(REMOTE_LOADS)
    }

    private companion object {
        const val LOADS = 8
        const val REMOTE_LOADS = 4

        /** Same script as `STARTUP_SCRIPT` in examples/native-tasks/scripts/webview-scope-pages.ts. */
        const val STARTUP_SCRIPT =
            "var t=typeof window.pyreonPostMessage;" +
                "if(t==='function')window.pyreonPostMessage('startup:function');" +
                "else window.addEventListener('pyreonready',function(){window.pyreonPostMessage('startup:'+t+':then-ready')});"
    }
}
