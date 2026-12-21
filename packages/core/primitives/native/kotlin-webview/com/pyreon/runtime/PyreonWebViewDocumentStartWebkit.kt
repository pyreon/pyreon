// PyreonWebViewDocumentStartWebkit — androidx.webkit's document-start scripts
// for the `<WebView>` host (#4958). The ONLY file that imports androidx.webkit.
//
// Use-gated (`pyreon.native.kotlinOptIn` in @pyreon/primitives' package.json):
// `pyreon-native wire` compiles this dir, adds `androidx.webkit:webkit` and the
// keep rule in proguard.pro only for an app whose source uses `WebView` (or a
// component lowering to it). The always-compiled host reaches this class by name
// (`pyreonWebViewLoadDocumentStart`, PyreonWebViewDocumentStart.kt); without it
// the host defines the bridge from `onPageStarted` and announces it with
// `pyreonready`.

package com.pyreon.runtime

import android.webkit.WebView
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

class PyreonWebViewDocumentStartWebkit : PyreonWebViewDocumentStartScripts {
    override fun isSupported(): Boolean = WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)

    override fun add(view: WebView, script: String, rules: Set<String>): PyreonWebViewScriptHandle {
        val handler = WebViewCompat.addDocumentStartJavaScript(view, script, rules)
        return PyreonWebViewScriptHandle { handler.remove() }
    }
}
