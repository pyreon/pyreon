// PyreonWebViewDocumentStart — the seam between the always-compiled `<WebView>`
// host and androidx.webkit's document-start scripts (#4958).
//
// `native/kotlin-webview-host` is compiled into EVERY Android app that renders a
// `<WebView>`, including one whose app module cannot take androidx.webkit, so
// nothing here may import it: an app without the artifact must still build. The one
// class that calls androidx.webkit, `PyreonWebViewDocumentStartWebkit`, lives in
// the use-gated dir `native/kotlin-webview` (`pyreon.native.kotlinOptIn`):
// `pyreon-native wire` adds that dir, the `androidx.webkit:webkit` artifact and
// a keep rule for the class only to an app whose source uses `WebView` (or a
// component that lowers to it). The host finds the class by NAME at runtime;
// absent (not wired, or stripped), it gets null and keeps the
// `evaluateJavascript` path, whose bridge announces itself with `pyreonready`.
//
// Pure apart from `android.webkit.WebView` as a type, so the co-source gate
// compiles and RUNS it on a plain JVM against a one-line stub, with no
// androidx.webkit on the classpath (PyreonWebViewDocumentStartTest.kt).

package com.pyreon.runtime

import android.webkit.WebView

/** A registered document-start script; [remove] unregisters it for later documents. */
fun interface PyreonWebViewScriptHandle {
    fun remove()
}

/** Document-start scripts for one WebView (androidx.webkit's `addDocumentStartJavaScript`). */
interface PyreonWebViewDocumentStartScripts {
    /** Whether this system WebView supports document-start scripts (`WebViewFeature.DOCUMENT_START_SCRIPT`). */
    fun isSupported(): Boolean

    /**
     * Run [script] at the start of every document of [view] whose origin matches
     * [rules], from the next navigation on. Throws IllegalArgumentException for
     * a rule androidx.webkit rejects.
     */
    fun add(view: WebView, script: String, rules: Set<String>): PyreonWebViewScriptHandle
}

/** The implementation's class, in the use-gated `native/kotlin-webview` dir; kept by that dir's R8 rule. */
const val PYREON_WEBVIEW_DOCUMENT_START_IMPL = "com.pyreon.runtime.PyreonWebViewDocumentStartWebkit"

/**
 * An instance of [className] when it is on the classpath and is a
 * [PyreonWebViewDocumentStartScripts]; null when the app was built without it
 * (the dir was not wired, R8 removed it, or the androidx.webkit classes it links
 * against are missing).
 */
fun pyreonWebViewLoadDocumentStart(className: String = PYREON_WEBVIEW_DOCUMENT_START_IMPL): PyreonWebViewDocumentStartScripts? =
    try {
        Class.forName(className).getDeclaredConstructor().newInstance() as? PyreonWebViewDocumentStartScripts
    } catch (_: ClassNotFoundException) {
        null
    } catch (_: ReflectiveOperationException) {
        null
    } catch (_: LinkageError) {
        // The class is there but androidx.webkit is not (NoClassDefFoundError).
        null
    }

/** Looked up once per process. */
internal val pyreonWebViewDocumentStart: PyreonWebViewDocumentStartScripts? by lazy { pyreonWebViewLoadDocumentStart() }
