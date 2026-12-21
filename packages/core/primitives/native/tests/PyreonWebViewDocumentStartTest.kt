// Executable checks for the <WebView> document-start seam (#4958). Compiled by
// the co-source gate with android.webkit.WebView as a one-line stub and NO
// androidx.webkit on the classpath: the always-compiled host must build and run
// in an app that never wired native/kotlin-webview.

package com.pyreon.runtime

import android.webkit.WebView

private fun expect(cond: Boolean, what: String) {
    if (!cond) {
        System.err.println("FAIL: $what")
        kotlin.system.exitProcess(1)
    }
}

/** Stands in for PyreonWebViewDocumentStartWebkit (found by name, like the real one). */
class PyreonWebViewDocumentStartFake : PyreonWebViewDocumentStartScripts {
    override fun isSupported(): Boolean = true
    override fun add(view: WebView, script: String, rules: Set<String>): PyreonWebViewScriptHandle = PyreonWebViewScriptHandle {}
}

/** Not an implementation: found, but refused. */
class PyreonWebViewDocumentStartWrongType

public fun main() {
    // The co-source gate runs this twice: with the seam alone (an app that never
    // wired native/kotlin-webview) and with the use-gated implementation beside it.
    val wired = try {
        Class.forName(PYREON_WEBVIEW_DOCUMENT_START_IMPL)
        true
    } catch (_: ClassNotFoundException) {
        false
    }
    if (wired) {
        // The real class, found by the name the R8 keep rule names (the stub WebView says unsupported).
        val impl = pyreonWebViewLoadDocumentStart()
        expect(impl != null && impl::class.java.name == PYREON_WEBVIEW_DOCUMENT_START_IMPL, "the wired implementation is found by name")
        expect(pyreonWebViewDocumentStart != null, "the process-wide lookup finds it too")
    } else {
        // No class, no crash: the host keeps the evaluateJavascript path.
        expect(pyreonWebViewLoadDocumentStart() == null, "without native/kotlin-webview the host gets null")
        expect(pyreonWebViewDocumentStart == null, "the process-wide lookup is null too")
    }
    expect(PYREON_WEBVIEW_DOCUMENT_START_IMPL == "com.pyreon.runtime.PyreonWebViewDocumentStartWebkit", "the name the R8 keep rule names")
    // Wired: the class is instantiated through the interface.
    val found = pyreonWebViewLoadDocumentStart("com.pyreon.runtime.PyreonWebViewDocumentStartFake")
    expect(found is PyreonWebViewDocumentStartFake && found.isSupported(), "a wired implementation is found by name")
    expect(pyreonWebViewLoadDocumentStart("com.pyreon.runtime.PyreonWebViewDocumentStartWrongType") == null, "a class of another type is refused")
    expect(pyreonWebViewLoadDocumentStart("not a class") == null, "a bad name is refused")
    println("PyreonWebViewDocumentStartTest: ok")
}
