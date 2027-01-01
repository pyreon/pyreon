// PyreonLinking — the Compose side of Pyreon's external-URL service
// (M3.2b). Mirrors the Swift `PyreonLinking` one-for-one + the core
// `@pyreon/hooks` `useLinking` shape.
//
// Surface:
//
//     linking.openUrl("https://pyreon.dev")   // hand the URL to the OS
//     linking.openUrl("myapp://orders/42", PyreonOpenUrlOptions(schemes = listOf("myapp")))
//
// Android opens a URL with an `ACTION_VIEW` intent — the system routes it
// to the browser (or the app registered for the scheme). The `Context` is
// captured at CONSTRUCTION time (not per-call) so the public method matches
// Swift's one-for-one. The schemes are the web hook's (`useLinking.ts`): http,
// https, mailto, tel and sms, and what a call names in `schemes`. PMTC emits
// `remember { PyreonLinking(LocalContext.current) }`.

package com.pyreon.runtime

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Log
import java.util.Locale

/**
 * What one `openUrl` call allows besides the default schemes: [schemes] are
 * written without the colon (`listOf("myapp")`), and the case does not matter.
 */
class PyreonOpenUrlOptions(val schemes: List<String>? = null)

/**
 * External-URL opener — the Compose half of `useLinking`. Lives as
 * `remember { PyreonLinking(LocalContext.current) }` inside a composable.
 * No reactive state; `openUrl` fires an ACTION_VIEW intent.
 */
class PyreonLinking(private val context: Context) {
    /**
     * Open an http, https, mailto, tel or sms `url`, or one whose scheme
     * [options] names, in the platform browser / the app registered for its
     * scheme.
     *
     * Returns whether it was opened. `false` for any other URL, and when the
     * system cannot open it: `startActivity` throws when no app resolves the
     * scheme, and when the app that does may not be started from here.
     *
     * Reported rather than swallowed: a caller that wants to fall back (show a
     * message) needs to know, and a bare `catch` would leave the button looking
     * broken with no way to tell.
     */
    fun openUrl(url: String, options: PyreonOpenUrlOptions = PyreonOpenUrlOptions()): Boolean {
        val target = openable(url, options.schemes)
        if (target == null) {
            Log.w(
                "PyreonLinking",
                "[Pyreon] useLinking: this URL was not opened. It opens http, https, mailto, tel and sms URLs, and a scheme the call names " +
                    "(`openUrl(url, { schemes: ['myapp'] })`), but never javascript, data, file, content or intent.",
            )
            return false
        }
        return try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(target)).apply {
                // startActivity may be called from a non-Activity Context; ACTION_VIEW
                // then needs NEW_TASK (harmless for an Activity Context too).
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            true
        } catch (e: RuntimeException) {
            false
        }
    }

    internal companion object {
        /** The schemes [openUrl] opens without being told to. The same list as the web hook
         *  and the Swift `PyreonLinking` (locked by `linking-schemes-parity.test.ts`). */
        internal val SCHEMES: Set<String> = setOf("http", "https", "mailto", "tel", "sms")

        /** The schemes no call opens, also when it names them. The same list on every platform. */
        internal val REFUSED_SCHEMES: Set<String> = setOf("javascript", "data", "file", "content", "intent")

        /**
         * The URL [openUrl] hands to the system, or `null` when its scheme is
         * neither one of [SCHEMES] nor [allowed]. Read as the web's URL parser reads it:
         * surrounding spaces and control characters and any tab or newline are
         * ignored, and the scheme's case does not matter. It is written in
         * lower case, because Android matches intent filters by exact case. A
         * URL without a scheme has no page to resolve against here, so it is
         * not opened.
         */
        internal fun openable(url: String, allowed: List<String>? = null): String? {
            val cleaned = url.trim { it <= ' ' }.filterNot { it == '\t' || it == '\n' || it == '\r' }
            val end = cleaned.indexOf(':')
            if (end <= 0) return null
            val scheme = cleaned.substring(0, end).lowercase(Locale.ROOT)
            if (scheme in REFUSED_SCHEMES) return null
            val opens = scheme in SCHEMES || allowed?.any { it.lowercase(Locale.ROOT) == scheme } == true
            return if (opens) scheme + cleaned.substring(end) else null
        }
    }
}
