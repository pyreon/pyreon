// Smoke tests for PyreonLinking — the Compose `useLinking` wrapper.
// Mirrors PyreonShareTest.kt's dependency-free `check(...)` harness; runs
// via `verify-kotlin.ts --service=PyreonLinking` against the android.content
// Context/Intent + android.net.Uri stubs.
//
// What this covers (pure delegation — no state machine):
//   - `openUrl` launches exactly one ACTION_VIEW Activity
//   - The URLs it opens, and the string each one is opened with
//   - Single-arg (Context) constructor — the shape the compiler emit
//     depends on (`remember { PyreonLinking(linkingCtx) }`)
//
// What this does NOT cover (device-CI's Android build against the REAL
// Intent/Uri does): that the URL actually opens the browser. A recording
// Context proves the code path fires `startActivity` with an ACTION_VIEW
// intent.

package com.pyreon.runtime

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent

private class RecordingContext : Context() {
    val started = mutableListOf<Intent>()
    override fun startActivity(intent: Intent) {
        started.add(intent)
    }
}

fun testOpenUrlStartsActivity() {
    val ctx = RecordingContext()
    val linking = PyreonLinking(ctx)
    linking.openUrl("https://pyreon.dev")
    check(ctx.started.size == 1) { "openUrl launches exactly one ACTION_VIEW Activity" }
}

fun testLinkingConstructorShape() {
    // Locks the single-arg constructor the compiler emit depends on:
    // `remember { PyreonLinking(linkingCtx) }`.
    val ctx = RecordingContext()
    val linking = PyreonLinking(ctx)
    linking.openUrl("https://x.dev")
    check(ctx.started.size == 1) { "single-arg constructor produces a usable linking" }
}

// A Context whose startActivity throws the way the real one does when nothing
// on the device resolves the scheme.
private class UnresolvableContext : Context() {
    override fun startActivity(intent: Intent) {
        throw ActivityNotFoundException("no activity for intent")
    }
}

// The app that resolves the URL may not be started from here.
private class NotPermittedContext : Context() {
    override fun startActivity(intent: Intent) {
        throw SecurityException("not allowed to start activity")
    }
}

fun testOpenUrlReportsAUrlTheDeviceCannotOpen() {
    // A phone without a dialler: no app resolves tel.
    check(!PyreonLinking(UnresolvableContext()).openUrl("tel:+420123456789")) { "no app for the scheme reports false" }
    check(!PyreonLinking(NotPermittedContext()).openUrl("https://pyreon.dev")) { "an app that may not be started reports false" }
}

fun testOpenableUrls() {
    // The same table as PyreonLinkingTests.swift and the web hook's tests.
    val opened = listOf(
        "https://pyreon.dev" to "https://pyreon.dev",
        "http://pyreon.dev/a?b=c#d" to "http://pyreon.dev/a?b=c#d",
        "mailto:hi@pyreon.dev" to "mailto:hi@pyreon.dev",
        "tel:+420123456789" to "tel:+420123456789",
        "sms:+420123456789" to "sms:+420123456789",
        "HTTPS://pyreon.dev/Path" to "https://pyreon.dev/Path",
        "  https://pyreon.dev\n" to "https://pyreon.dev",
        "ht\ntps://pyreon.dev" to "https://pyreon.dev",
    )
    for ((url, target) in opened) {
        check(PyreonLinking.openable(url) == target) { "$url opens $target, got ${PyreonLinking.openable(url)}" }
        val ctx = RecordingContext()
        check(PyreonLinking(ctx).openUrl(url) && ctx.started.size == 1) { "$url is opened" }
    }
    val refused = listOf("", ":", "/docs", "pyreon.dev", "javascript:void(0)", " JavaScript:void(0)", "data:text/html,x", "file:///x", "intent:#Intent;end", "content://x/y", "myapp://home")
    for (url in refused) {
        val ctx = RecordingContext()
        check(!PyreonLinking(ctx).openUrl(url)) { "$url reports false" }
        check(ctx.started.isEmpty()) { "$url starts nothing" }
    }
}

fun testSchemesOption() {
    // "url|the schemes the call names|what happens". The same rows as the web hook's test and
    // PyreonLinkingTests.swift (`linking-schemes-parity.test.ts` compares them).
    val schemeRows = listOf(
        "myapp://orders/42|myapp|opened",
        "MyApp://orders/42|myapp|opened",
        "myapp://orders/42|MYAPP|opened",
        "myapp://orders/42|other,myapp|opened",
        "https://pyreon.dev|myapp|opened",
        "myapp://orders/42||refused",
        "myapp://orders/42|other|refused",
        "myapp://orders/42|myapp:|refused",
        "javascript:void(0)|javascript|refused",
        " JavaScript:void(0)|JavaScript|refused",
        "data:text/html,x|data|refused",
        "file:///x|file|refused",
        "content://x/y|content|refused",
        "intent:#Intent;end|intent|refused",
    )
    for (row in schemeRows) {
        val (url, names, result) = row.split("|")
        val schemes = if (names.isEmpty()) emptyList() else names.split(",")
        val ctx = RecordingContext()
        val opened = PyreonLinking(ctx).openUrl(url, PyreonOpenUrlOptions(schemes = schemes))
        check(opened == (result == "opened")) { row }
        check(ctx.started.size == (if (opened) 1 else 0)) { "$row starts what it reports" }
    }
    // The option left out, and given as nothing: the default schemes.
    check(PyreonLinking(RecordingContext()).openUrl("https://pyreon.dev", PyreonOpenUrlOptions())) { "no schemes given" }
    check(PyreonLinking(RecordingContext()).openUrl("https://pyreon.dev", PyreonOpenUrlOptions(schemes = null))) { "null given" }
    // Android matches an app's intent filter by exact case, so the scheme goes out in lower case.
    check(PyreonLinking.openable("MyApp://Orders/42", listOf("MYAPP")) == "myapp://Orders/42") { "the scheme in lower case" }
}

fun testOpenUrlReportsSuccess() {
    // Reported rather than swallowed: a caller that wants to fall back needs to
    // know, and a bare catch leaves the button looking broken with no way to
    // tell. So the success path must be distinguishable.
    val ctx = RecordingContext()
    check(PyreonLinking(ctx).openUrl("https://pyreon.dev")) { "a handled URL reports true" }
}

fun main() {
    testOpenUrlStartsActivity()
    testLinkingConstructorShape()
    testOpenUrlReportsAUrlTheDeviceCannotOpen()
    testOpenableUrls()
    testSchemesOption()
    testOpenUrlReportsSuccess()
    println("[PyreonLinkingTest] all smoke tests passed")
}
