// Executable checks for PyreonWebChromePolicy — the decisions behind
// PyreonWebView's WebChromeClient (#3982). Plain JVM, no Android SDK: the
// WebChromeClient itself is SDK plumbing the device gate covers, and what it
// DECIDES is all here.

package com.pyreon.runtime

private fun expect(cond: Boolean, what: String) {
    if (!cond) {
        System.err.println("FAIL: $what")
        kotlin.system.exitProcess(1)
    }
}

private val mimeMap = mapOf("pdf" to "application/pdf", "png" to "image/png", "jpg" to "image/jpeg")
private fun plan(accept: List<String>, multiple: Boolean = false, capture: Boolean = false) =
    pyreonFileChooserPlan(accept, multiple, capture) { mimeMap[it] }

private fun fileChooserPlans() {
    // `<input type=file>` with no accept arrives as [""] — the picker must
    // still open, on anything.
    expect(plan(listOf("")).mimeTypes == listOf("*/*"), "no accept → any type")
    expect(plan(emptyList()).mimeTypes == listOf("*/*"), "empty accept → any type")
    // Comma-joined tokens, case, whitespace, extensions, duplicates.
    expect(
        plan(listOf("image/*, .PDF", "image/*")).mimeTypes == listOf("image/*", "application/pdf"),
        "tokens split, extensions mapped, de-duplicated in order",
    )
    // An extension the platform cannot map is dropped, not passed through.
    expect(plan(listOf(".weird")).mimeTypes == listOf("*/*"), "unmappable extension → any type")
    expect(plan(listOf("x"), multiple = true).multiple, "multiple carries through")

    // Capture only when the camera can satisfy EVERY accepted type.
    expect(plan(listOf("image/*"), capture = true).capture == PyreonCaptureKind.IMAGE, "image capture")
    expect(plan(listOf(".png", ".jpg"), capture = true).capture == PyreonCaptureKind.IMAGE, "image extensions capture")
    expect(plan(listOf("video/mp4"), capture = true).capture == PyreonCaptureKind.VIDEO, "video capture")
    expect(plan(listOf("image/*", ".pdf"), capture = true).capture == null, "mixed types → picker")
    expect(plan(listOf(""), capture = true).capture == null, "capture with no accept → picker")
    expect(plan(listOf("image/*")).capture == null, "no capture attribute → picker")
}

private fun mediaPermissions() {
    expect(pyreonPermissionForResource(PYREON_RESOURCE_VIDEO_CAPTURE) == PYREON_PERMISSION_CAMERA, "camera")
    expect(pyreonPermissionForResource(PYREON_RESOURCE_AUDIO_CAPTURE) == PYREON_PERMISSION_RECORD_AUDIO, "mic")
    expect(pyreonPermissionForResource("android.webkit.resource.PROTECTED_MEDIA_ID") == null, "unmapped stays unmapped")
    val requested = listOf(PYREON_RESOURCE_VIDEO_CAPTURE, PYREON_RESOURCE_AUDIO_CAPTURE, "android.webkit.resource.MIDI_SYSEX")
    // Only what the user actually granted is granted to the page; an unmapped
    // resource is never granted.
    expect(
        pyreonGrantableResources(requested, setOf(PYREON_PERMISSION_CAMERA)) == listOf(PYREON_RESOURCE_VIDEO_CAPTURE),
        "grant only the permitted subset",
    )
    expect(pyreonGrantableResources(requested, emptySet()).isEmpty(), "nothing granted → nothing")
    expect(pyreonDescribeResources(requested) == "your camera and microphone", "describe both")
    expect(pyreonDescribeResources(listOf(PYREON_RESOURCE_AUDIO_CAPTURE)) == "your microphone", "describe mic")
}

private fun externalUrls() {
    for (ok in listOf("https://example.com/terms", "http://x.test", "mailto:a@b.c", "tel:+1555", "sms:+1555", "HTTPS://X.TEST")) {
        expect(pyreonMayOpenExternally(ok), "$ok is handed to the system")
    }
    for (no in listOf("javascript:alert(1)", "file:///sdcard/x", "intent://x#Intent;end", "content://x/y", "about:blank", "myapp://pay", ":nope", "", null)) {
        expect(!pyreonMayOpenExternally(no), "$no is refused")
    }
}

private fun originHosts() {
    expect(pyreonOriginHost("https://a.example:8443/path?q#f") == "a.example", "host without port/path")
    expect(pyreonOriginHost("https://user:pw@b.example") == "b.example", "userinfo stripped")
    expect(pyreonOriginHost("http://[::1]:80/") == "[::1]", "ipv6 literal kept")
    expect(pyreonOriginHost("file://") == null, "file origin has no host")
    expect(pyreonOriginHost("file:///android_asset/x.html") == null, "file url has no host")
    expect(pyreonOriginHost(null) == null, "null")
    expect(pyreonOriginHost("not a url") == null, "no scheme")
}

private fun onceSlot() {
    val answers = mutableListOf<String?>()
    val slot = PyreonOnceSlot<String>()
    expect(!slot.isPending, "starts empty")
    slot.hold { answers.add("a:$it") }
    // A second request before the first is answered cancels the first —
    // otherwise WebView waits on it forever and the input stays dead.
    slot.hold { answers.add("b:$it") }
    expect(answers == listOf("a:null"), "previous answered null exactly once")
    slot.deliver("file")
    slot.deliver("again")
    expect(answers == listOf("a:null", "b:file"), "delivered once, second deliver is a no-op")
    slot.hold { answers.add("c:$it") }
    slot.cancel()
    slot.cancel()
    expect(answers == listOf("a:null", "b:file", "c:null"), "cancel answers once")
}

private fun permissionQueue() {
    val launches = mutableListOf<List<String>>()
    val results = mutableListOf<Pair<String, Set<String>>>()
    val q = PyreonPermissionQueue { launches.add(it) }
    q.request(listOf("loc")) { results.add("geo" to it) }
    q.request(listOf("cam", "mic")) { results.add("media" to it) }
    // Serial: the second launch waits for the first verdict.
    expect(launches == listOf(listOf("loc")), "one launch in flight")
    q.deliver(mapOf("loc" to true))
    expect(results == listOf("geo" to setOf("loc")), "first answered")
    expect(launches.size == 2 && launches[1] == listOf("cam", "mic"), "second launched after")
    // A verdict for a permission it did not ask for is ignored.
    q.deliver(mapOf("cam" to true, "mic" to false, "loc" to true))
    expect(results[1] == ("media" to setOf("cam")), "only the asked-for, granted subset")
    q.deliver(mapOf("x" to true))
    expect(results.size == 2, "a stray verdict with nothing in flight is ignored")
    // Empty requests never touch the system.
    q.request(emptyList()) { results.add("empty" to it) }
    expect(launches.size == 2 && results.last() == ("empty" to emptySet<String>()), "empty answered locally")
    // Teardown answers everything outstanding with nothing granted.
    q.request(listOf("a")) { results.add("t1" to it) }
    q.request(listOf("b")) { results.add("t2" to it) }
    q.cancelAll()
    expect(results.takeLast(2) == listOf("t1" to emptySet<String>(), "t2" to emptySet<String>()), "cancelAll answers all")
    q.deliver(mapOf("a" to true))
    expect(results.size == 5, "no double answer after cancelAll")
}

// Origin scope: data and the bridge belong to the page the app loaded.
private fun originScope() {
    expect(pyreonWebViewOrigin("HTTPS://App.Example.com/x?y") == "https://app.example.com", "https origin")
    expect(pyreonWebViewOrigin("https://a.test:443/") == "https://a.test", "default https port dropped")
    expect(pyreonWebViewOrigin("http://a.test:8080/") == "http://a.test:8080", "explicit port kept")
    expect(pyreonWebViewOrigin("file:///android_asset/index.html") == "file://", "file is one origin")
    for (opaque in listOf("about:blank", "data:text/html,x", "javascript:alert(1)", "blob:https://a.test/1", "myapp://x", "", null)) {
        expect(pyreonWebViewOrigin(opaque) == null, "$opaque is opaque")
    }

    val app = "https://app.test"
    expect(pyreonWebViewMayDeliver("https://app.test/page", app), "main frame of the app origin")
    expect(!pyreonWebViewMayDeliver("https://evil.test/", app), "another origin never delivers")
    expect(!pyreonWebViewMayDeliver("data:text/html,x", app), "an opaque origin never delivers")
    expect(!pyreonWebViewMayDeliver("https://app.test/", null), "nothing allowed before a load commits")

    val evil = "https://evil.test/phish"
    fun nav(main: Boolean, pending: Boolean, url: String?, gesture: Boolean) =
        pyreonWebViewNavigationDecision(main, pending, url, app, gesture)
    expect(nav(false, false, evil, false) == PyreonWebViewNavigation.ALLOW, "sub-frame navigates")
    expect(nav(true, true, "https://www.app.test/", false) == PyreonWebViewNavigation.ALLOW, "the host's load follows its redirects")
    expect(nav(true, false, "https://app.test/next", false) == PyreonWebViewNavigation.ALLOW, "same-origin navigation")
    expect(nav(true, false, evil, true) == PyreonWebViewNavigation.OPEN_EXTERNALLY, "a tapped off-origin link goes to the system")
    expect(nav(true, false, evil, false) == PyreonWebViewNavigation.CANCEL, "a scripted off-origin navigation is cancelled")
    expect(nav(true, false, "data:text/html,x", true) == PyreonWebViewNavigation.CANCEL, "a data: main frame is cancelled")
    expect(nav(true, false, "file:///data/data/app/x", true) == PyreonWebViewNavigation.CANCEL, "a remote page cannot navigate to file:")

    expect(pyreonWebViewTokenMatches("abc-123", "abc-123"), "the shim's token passes")
    expect(!pyreonWebViewTokenMatches("abc-123", "abc-124"), "a wrong token fails")
    expect(!pyreonWebViewTokenMatches("abc-123", "abc"), "a short token fails")
    expect(!pyreonWebViewTokenMatches("abc-123", null), "no token fails")

    for (ok in listOf("chart.html", "webhost/bridge.html", "a/b/c.html")) {
        expect(pyreonWebViewAssetPath(ok) == ok, "$ok is a bundled asset")
    }
    expect(pyreonWebViewAssetPath("my chart.html") == "my chart.html", "an inner space is an ordinary asset name")
    // #52: the URL parser deletes tab/CR/LF and trims trailing controls/spaces,
    // so each of these reaches the WebView as a `..` segment.
    for (bad in listOf("../secret.xml", "a/../../x", "a/%2e%2e/x", "/etc/hosts", "a\\..\\x", "file:///etc/hosts", "", "a//b", "./x",
        ".\t./x", ".\r./x", ".\n./x", "\t../x", "x/..\u0001", "x/.. ", "..%09/x", "a\u007fb")) {
        expect(pyreonWebViewAssetPath(bad) == null, "$bad is refused as an asset")
    }
    expect(pyreonWebViewIsRemoteSrc("https://a.test/x"), "https src loads")
    expect(pyreonWebViewIsRemoteSrc("http://a.test"), "http src loads")
    for (bad in listOf("file:///etc/hosts", "javascript:alert(1)", "content://x/y", "myapp://x", "https://", "chart.html")) {
        expect(!pyreonWebViewIsRemoteSrc(bad), "$bad is not a remote src")
    }
}

/** Downloads (#4828) — mirrors `PyreonWebViewTests.downloads()` (Swift) where the rule is shared. */
private fun downloads() {
    // Route: only the page can read blob:/data:, DownloadManager fetches http(s).
    expect(pyreonWebViewDownloadRoute("https://x.test/a.pdf") == PyreonDownloadRoute.SYSTEM, "https → system")
    expect(pyreonWebViewDownloadRoute("HTTP://x.test/a") == PyreonDownloadRoute.SYSTEM, "scheme case")
    expect(pyreonWebViewDownloadRoute("blob:https://x.test/uuid") == PyreonDownloadRoute.PAGE, "blob → page")
    expect(pyreonWebViewDownloadRoute("data:text/csv,a,b") == PyreonDownloadRoute.PAGE, "data → page")
    for (no in listOf("file:///sdcard/x", "javascript:alert(1)", "content://x/y", "myapp://x", "", null)) {
        expect(pyreonWebViewDownloadRoute(no) == PyreonDownloadRoute.UNSUPPORTED, "$no is not downloaded")
    }

    // File names: first usable candidate, one path component, never hidden.
    expect(pyreonWebViewDownloadFilename("report.csv", "ignored") == "report.csv", "page name wins")
    expect(pyreonWebViewDownloadFilename(null, "", "file.zip") == "file.zip", "falls through empty candidates")
    expect(pyreonWebViewDownloadFilename("", "  ", null) == "download", "fallback")
    expect(pyreonWebViewDownloadFilename("../../etc/passwd") == "_.._etc_passwd", "separators: ${pyreonWebViewDownloadFilename("../../etc/passwd")}")
    expect(pyreonWebViewDownloadFilename("a\\b:c") == "a_b_c", "backslash and colon")
    expect(pyreonWebViewDownloadFilename("..hidden") == "hidden", "leading dots")
    expect(pyreonWebViewDownloadFilename("a\u0000b\nc") == "a_b_c", "control characters")
    expect(pyreonWebViewDownloadFilename("///", "x.txt") == "x.txt", "an all-separator name is no name")
    expect(pyreonWebViewDownloadFilename("Résumé 2026.pdf") == "Résumé 2026.pdf", "unicode and spaces kept")
    // Bidi controls removed (no "photo<RLO>gpj.apk" posing as a JPEG); C1 controls become "_".
    expect(pyreonWebViewDownloadFilename("photo‮gpj.apk") == "photogpj.apk", "RLO removed")
    expect(pyreonWebViewDownloadFilename("a‎⁦b⁩‏.txt") == "ab.txt", "marks and isolates removed")
    expect(pyreonWebViewDownloadFilename("a\u0085b\u009Fc") == "a_b_c", "C1 controls replaced")
    // One trim rule (same list as Swift), then leading dots.
    expect(pyreonWebViewDownloadFilename("　  .x.txt﻿ ") == "x.txt", "trim set, then leading dots")
    // At most 255 UTF-8 BYTES, extension kept, cut on a character boundary.
    fun bytes(s: String) = s.toByteArray(Charsets.UTF_8).size
    val long = pyreonWebViewDownloadFilename("a".repeat(300) + ".pdf")
    expect(bytes(long) == 255 && long.endsWith(".pdf"), "ASCII capped at 255 bytes: ${bytes(long)}")
    val cjk = pyreonWebViewDownloadFilename("報".repeat(120) + ".csv")
    expect(bytes(cjk) in 241..255 && cjk.endsWith(".csv"), "CJK capped by bytes: ${bytes(cjk)}")
    expect(cjk.dropLast(4).all { it == '報' }, "no CJK character split")
    val emoji = pyreonWebViewDownloadFilename("😀".repeat(80) + ".png")
    expect(bytes(emoji) in 249..255 && emoji.endsWith(".png"), "emoji capped by bytes: ${bytes(emoji)}")
    expect(emoji.dropLast(4).chunked(2).all { it == "😀" }, "no surrogate pair split")
    expect(pyreonWebViewDownloadFilename("short.csv") == "short.csv", "a short name is untouched")

    // URL names.
    expect(pyreonWebViewDownloadURLName("https://x.test/files/q3%20final.csv?x=1#y") == "q3 final.csv", "http segment, decoded")
    expect(pyreonWebViewDownloadURLName("https://x.test/") == null, "no segment")
    expect(pyreonWebViewDownloadURLName("https://x.test") == null, "no path")
    expect(pyreonWebViewDownloadURLName("blob:https://x.test/uuid") == null, "blob has no name")
    expect(pyreonWebViewDownloadURLName("data:text/csv,a") == null, "data has no name")

    // Content-Disposition.
    expect(pyreonContentDispositionFilename("attachment; filename=\"q3 report.csv\"") == "q3 report.csv", "quoted")
    expect(pyreonContentDispositionFilename("attachment; filename=plain.txt") == "plain.txt", "token")
    expect(pyreonContentDispositionFilename("attachment; filename=\"a\\\"b.txt\"") == "a\"b.txt", "escaped quote")
    expect(
        pyreonContentDispositionFilename("attachment; filename=\"fallback.pdf\"; filename*=UTF-8''%C5%BElu%C5%A5ou%C4%8Dk%C3%BD.pdf") == "žluťoučký.pdf",
        "filename* wins and is decoded",
    )
    expect(pyreonContentDispositionFilename("attachment; FILENAME*=iso-8859-1''caf%E9.txt") == "café.txt", "other charset")
    expect(pyreonContentDispositionFilename("attachment; filename*=UTF-8''%ZZ; filename=ok.txt") == "ok.txt", "malformed filename* falls back")
    expect(pyreonContentDispositionFilename("attachment") == null, "no name")
    expect(pyreonContentDispositionFilename(null) == null, "no header")
    expect(pyreonContentDispositionFilename("inline; xfilename=x") == null, "not a filename parameter")

    // Public Downloads folder: API 29+, or the legacy write permission.
    expect(pyreonDownloadToPublicDir(29, false), "API 29 needs no permission")
    expect(!pyreonDownloadToPublicDir(28, false), "API 28 without permission → app directory")
    expect(pyreonDownloadToPublicDir(26, true), "API 26 with permission")

    // Cookies only to the page's exact origin.
    expect(pyreonDownloadCookieAllowed("https://x.test/a.pdf", "https://x.test"), "same origin")
    expect(!pyreonDownloadCookieAllowed("https://cdn.test/a.pdf", "https://x.test"), "other host")
    expect(!pyreonDownloadCookieAllowed("http://x.test/a.pdf", "https://x.test"), "other scheme")
    expect(!pyreonDownloadCookieAllowed("https://x.test:8443/a", "https://x.test"), "other port")
    expect(!pyreonDownloadCookieAllowed("https://x.test/a", null), "no page origin")
    expect(!pyreonDownloadCookieAllowed("https://x.test/a", "file://"), "a file page has no cookies to send")

    // The download rule — mirror of PyreonWebViewTests.downloads() (Swift).
    expect(pyreonWebViewDownloadVerdict(true, true, 100, false) == PyreonWebViewDownloadVerdict.ALLOW, "allowed")
    expect(pyreonWebViewDownloadVerdict(false, true, 100, false) == PyreonWebViewDownloadVerdict.NOT_MAIN_FRAME, "sub-frame refused")
    expect(pyreonWebViewDownloadVerdict(true, false, 100, false) == PyreonWebViewDownloadVerdict.NOT_MAIN_FRAME, "other origin refused")
    expect(pyreonWebViewDownloadVerdict(true, true, null, false) == PyreonWebViewDownloadVerdict.NO_ACTIVATION, "no gesture refused")
    expect(pyreonWebViewDownloadVerdict(true, true, 5_001, false) == PyreonWebViewDownloadVerdict.NO_ACTIVATION, "stale gesture refused")
    expect(pyreonWebViewDownloadVerdict(true, true, -1, false) == PyreonWebViewDownloadVerdict.NO_ACTIVATION, "future gesture refused")
    expect(pyreonWebViewDownloadVerdict(true, true, 5_000, true) == PyreonWebViewDownloadVerdict.BUSY, "busy refused")
    expect(pyreonWebViewDownloadVerdict(false, false, null, true) == PyreonWebViewDownloadVerdict.NOT_MAIN_FRAME, "frame is checked first")
    expect(!pyreonWebViewDownloadBusy(null, 0), "idle")
    expect(pyreonWebViewDownloadBusy(1_000, 60_000), "in flight")
    expect(!pyreonWebViewDownloadBusy(1_000, 1_000 + PYREON_WEBVIEW_DOWNLOAD_BUSY_STALE_MS), "a lost callback stops blocking")

    // Activations: one per download, exact match for blob:/data:, expiry, bounded.
    val blob = "blob:https://x.test/uuid-1"
    val intents = mutableListOf(PyreonDownloadIntent(blob, "a.csv", 1_000))
    expect(pyreonWebViewTakeIntent(intents, "blob:https://ad.test/uuid-9", PyreonDownloadRoute.PAGE, 1_500) == null, "an ad frame's blob matches no main-frame link")
    expect(pyreonWebViewTakeIntent(intents, blob, PyreonDownloadRoute.PAGE, 1_500)?.name == "a.csv", "the activated link")
    expect(pyreonWebViewTakeIntent(intents, blob, PyreonDownloadRoute.PAGE, 1_600) == null, "an activation is used once (a click loop gets one)")
    intents.add(PyreonDownloadIntent("https://x.test/export", null, 2_000))
    expect(pyreonWebViewTakeIntent(intents, "https://cdn.test/q3.csv", PyreonDownloadRoute.SYSTEM, 2_500)?.href == "https://x.test/export", "http(s) after a redirect takes the newest")
    intents.add(PyreonDownloadIntent("https://x.test/export", null, 3_000))
    expect(pyreonWebViewTakeIntent(intents, "https://x.test/export", PyreonDownloadRoute.SYSTEM, 9_000) == null, "an expired activation is dropped")
    expect(intents.isEmpty(), "expired ones are removed")
    val many = mutableListOf<PyreonDownloadIntent>()
    for (k in 0 until 20) pyreonWebViewRecordIntent(many, PyreonDownloadIntent("h$k", null, k.toLong()))
    expect(many.size == PYREON_WEBVIEW_MAX_DOWNLOAD_INTENTS && many.first().href == "h12", "bounded, newest kept")

    // Scripts: every interpolated value is a JS string literal.
    expect(pyreonJsString("a\"b\\c\n</script> ") == "\"a\\\"b\\\\c\\n\\u003c/script>\\u2028\"", "js string: ${pyreonJsString("a\"b\\c\n</script> ")}")
    val hostile = "blob:https://x.test/\"));alert(1)//"
    val fetchScript = pyreonWebViewDownloadFetchScript(hostile, "tok", "1")
    expect(fetchScript.contains(pyreonJsString(hostile)), "fetch script quotes the URL")
    expect(!fetchScript.contains("\"blob:https://x.test/\"))"), "the URL cannot close the string")
    expect(fetchScript.contains("__pyreonDownloadBlobs") && fetchScript.contains("downloadChunk(t,i,"), "reads the click-time stash, streams chunks")
    val shim = pyreonWebViewDownloadShim("tok\"x")
    expect(shim.contains(pyreonJsString("tok\"x")), "shim quotes the token")
    expect(shim.contains("fetch(h)") && shim.contains("navigator.userActivation"), "shim reads blobs at click time, under user activation")
}

private fun rendererGone() {
    // A system kill always reloads: at once, then with a doubling delay capped at 30 s.
    val kills = PyreonRendererLossHistory()
    val killDelays = (0 until 8).map { pyreonWebViewRendererGone(kills, PAGE, didCrash = false, nowMs = it * 1_000L) }
    expect(killDelays == listOf(0L, 1_000L, 2_000L, 4_000L, 8_000L, 16_000L, 30_000L, 30_000L), "kill backoff: $killDelays")

    // Crashes in a row: two reloads (the second delayed), then the host stays empty.
    val crashes = PyreonRendererLossHistory()
    expect(pyreonWebViewRendererGone(crashes, PAGE, didCrash = true, nowMs = 0L) == 0L, "first crash reloads at once")
    expect(pyreonWebViewRendererGone(crashes, PAGE, didCrash = true, nowMs = 5_000L) == 1_000L, "second crash reloads after 1 s")
    expect(pyreonWebViewRendererGone(crashes, PAGE, didCrash = true, nowMs = 10_000L) == null, "third crash in a row stays empty")

    // Not in a row: a gap of the window or more restarts the count.
    val spaced = PyreonRendererLossHistory()
    for (i in 0 until 5) {
        val at = i * PYREON_WEBVIEW_RENDERER_LOSS_WINDOW_MS
        expect(pyreonWebViewRendererGone(spaced, PAGE, didCrash = true, nowMs = at) == 0L, "crash $i, a window apart, reloads at once")
    }
    // Just inside the window still counts as in a row.
    val tight = PyreonRendererLossHistory()
    pyreonWebViewRendererGone(tight, PAGE, didCrash = true, nowMs = 0L)
    pyreonWebViewRendererGone(tight, PAGE, didCrash = true, nowMs = PYREON_WEBVIEW_RENDERER_LOSS_WINDOW_MS - 1)
    expect(pyreonWebViewRendererGone(tight, PAGE, didCrash = true, nowMs = 2 * PYREON_WEBVIEW_RENDERER_LOSS_WINDOW_MS - 2) == null, "a chain of gaps under the window is one run")
    // Kills in between do not spend the crash budget, but do lengthen the delay.
    val mixed = PyreonRendererLossHistory()
    pyreonWebViewRendererGone(mixed, PAGE, didCrash = true, nowMs = 0L)
    pyreonWebViewRendererGone(mixed, PAGE, didCrash = false, nowMs = 1L)
    expect(pyreonWebViewRendererGone(mixed, PAGE, didCrash = true, nowMs = 2L) == 2_000L, "crash, kill, crash: reload after 2 s")

    // A newer loss supersedes a pending reload: crash 2 schedules +1 s, crash 3
    // inside that second says "stay empty", and the +1 s reload must not run.
    val pending = PyreonRendererLossHistory()
    pyreonWebViewRendererGone(pending, PAGE, didCrash = true, nowMs = 0L)
    expect(pyreonWebViewRendererGone(pending, PAGE, didCrash = true, nowMs = 100L) == 1_000L, "crash 2 schedules a reload")
    val scheduled = pending.generation
    expect(pyreonWebViewReloadStillDue(pending, scheduled), "a reload with no newer loss runs")
    expect(pyreonWebViewRendererGone(pending, PAGE, didCrash = true, nowMs = 500L) == null, "crash 3 stays empty")
    expect(!pyreonWebViewReloadStillDue(pending, scheduled), "crash 2's reload is superseded")

    // A different html / src is a new page: a fresh count, even after the cap.
    expect(pyreonWebViewRendererGone(pending, "other.html", didCrash = true, nowMs = 600L) == 0L, "a new page's first crash reloads")

    // A loss with no page key (the frame in which a reload is pending) is not a new page.
    val frame = PyreonRendererLossHistory()
    pyreonWebViewRendererGone(frame, PAGE, didCrash = true, nowMs = 0L)
    pyreonWebViewRendererGone(frame, null, didCrash = true, nowMs = 10L)
    expect(pyreonWebViewRendererGone(frame, PAGE, didCrash = true, nowMs = 20L) == null, "a loss in the reload frame does not reset the count")
}

// When the bridge exists (#4958): the document-start script, its scope and the
// fate of a message posted before the host's load has started.
private fun documentStart() {
    // The expected origin of a host load, before redirects.
    expect(pyreonWebViewExpectedOrigin("<p>x</p>", "https://a.test/x") == "file://", "inline html wins and is file://")
    expect(pyreonWebViewExpectedOrigin(null, PAGE) == "file://", "a bundled page is file://")
    expect(pyreonWebViewExpectedOrigin(null, "https://A.test:443/p?q") == "https://a.test", "a remote page: its origin")
    expect(pyreonWebViewExpectedOrigin(null, "http://127.0.0.1:8791/webview/main") == "http://127.0.0.1:8791", "a port stays")
    expect(pyreonWebViewExpectedOrigin(null, "../escape.html") == null, "a refused src loads nothing")
    expect(pyreonWebViewExpectedOrigin(null, null) == null, "nothing to load")

    // Origin rules: exact for http(s); file:// has no rule, so `*` plus the script's own guard.
    expect(pyreonWebViewDocumentStartRules("https://a.test") == setOf("https://a.test"), "https origin is its own rule")
    expect(pyreonWebViewDocumentStartRules("http://127.0.0.1:8791") == setOf("http://127.0.0.1:8791"), "http origin with port")
    expect(pyreonWebViewDocumentStartRules("file://") == setOf("*"), "file:// needs the wildcard")

    // The script: the guard wraps every part, values are JS string literals.
    val bridge = pyreonWebViewBridgeShim("tok\"x", "7")
    expect(bridge.startsWith(PYREON_WEBVIEW_BRIDGE_JS), "the bridge is the raw function")
    expect(bridge.endsWith("(window,window.__pyreonNative,\"tok\\\"x\",\"7\");"), "token and load id are escaped literals")
    val script = pyreonWebViewDocumentStartScript("https://a.test", listOf(bridge, "x()"))
    expect(script.startsWith(PYREON_WEBVIEW_DOCUMENT_START_JS + "(window,\"https://a.test\",["), "the guard gets the origin")
    expect(script.endsWith(",function(){x()}]);"), "each part is a function, in order")
    expect(script.contains("function(){$bridge}"), "the bridge is the first part")
    for (raw in listOf(PYREON_WEBVIEW_DOCUMENT_START_JS, PYREON_WEBVIEW_BRIDGE_JS)) {
        expect(!raw.contains('$'), "a raw script has no template character (the JS test lifts it)")
    }
    expect(PYREON_WEBVIEW_DOCUMENT_START_JS.contains("w!==w.top"), "main frame only")
    expect(PYREON_WEBVIEW_BRIDGE_JS.contains("pyreonready"), "the bridge announces itself")

    // A message posted before the host's load started is held, not dropped.
    expect(
        pyreonWebViewMessageRoute(initialLoadPending = true, fromCurrentLoad = true, mainFrameAllowed = false) == PyreonWebViewMessageRoute.HOLD,
        "the new page posting at document start is held",
    )
    expect(
        pyreonWebViewMessageRoute(initialLoadPending = true, fromCurrentLoad = false, mainFrameAllowed = true) == PyreonWebViewMessageRoute.DROP,
        "the page being replaced is dropped, as before",
    )
    expect(
        pyreonWebViewMessageRoute(initialLoadPending = false, fromCurrentLoad = true, mainFrameAllowed = true) == PyreonWebViewMessageRoute.DELIVER,
        "on the allowed origin: delivered",
    )
    // The replaced page's pagehide / unload handler posts after the new page
    // started, on the same origin (every inline html load is file://): not the new page's.
    expect(
        pyreonWebViewMessageRoute(initialLoadPending = false, fromCurrentLoad = false, mainFrameAllowed = true) == PyreonWebViewMessageRoute.DROP,
        "a message from a replaced load is dropped after the new page started too",
    )
    expect(
        pyreonWebViewMessageRoute(initialLoadPending = false, fromCurrentLoad = true, mainFrameAllowed = false) == PyreonWebViewMessageRoute.DROP,
        "off the allowed origin: dropped",
    )
    expect(PYREON_WEBVIEW_HELD_MESSAGES_MAX in 1..1024, "held messages are bounded")
}

private const val PAGE = "bridge.html"

private fun loadOutcome() {
    // Main frame only, and never a cancellation.
    expect(pyreonWebViewReportsLoadError(isMainFrame = true, description = "net::ERR_INTERNET_DISCONNECTED"), "offline main frame is reported")
    expect(pyreonWebViewReportsLoadError(isMainFrame = true, description = "net::ERR_CONNECTION_REFUSED"), "refused main frame is reported")
    expect(!pyreonWebViewReportsLoadError(isMainFrame = false, description = "net::ERR_CONNECTION_REFUSED"), "a failed image / XHR is the page's business")
    expect(!pyreonWebViewReportsLoadError(isMainFrame = true, description = "net::ERR_ABORTED"), "a cancelled navigation is not an error")
    expect(pyreonWebViewIsHttpError(404) && pyreonWebViewIsHttpError(500) && pyreonWebViewIsHttpError(400), "4xx / 5xx fail the load")
    expect(!pyreonWebViewIsHttpError(200) && !pyreonWebViewIsHttpError(304) && !pyreonWebViewIsHttpError(399), "2xx / 3xx do not")
    // A failed page still finishes on Android; it is not a load.
    expect(pyreonWebViewFinishedIsLoad("https://a.test/", null, documentStarted = true), "no failure: a finished page is a load")
    expect(!pyreonWebViewFinishedIsLoad("https://a.test/", "https://a.test/", documentStarted = true), "the failed page finishing is not a load")
    expect(pyreonWebViewFinishedIsLoad("https://a.test/b", "https://a.test/", documentStarted = true), "a later page finishing is a load")
    expect(!pyreonWebViewFinishedIsLoad("https://a.test/#b", null, documentStarted = false), "a same-document (hash) navigation is not a load")
    val alias: WebViewError = PyreonWebViewError("load", -2, "x", "u")
    expect(alias.kind == "load", "WebViewError names the same type")
    // Back goes back in the page only when opted in AND there is history.
    expect(pyreonWebViewHandlesBack(backNavigation = true, canGoBack = true), "opted in with history: the page goes back")
    expect(!pyreonWebViewHandlesBack(backNavigation = true, canGoBack = false), "first page: Back leaves the screen")
    expect(!pyreonWebViewHandlesBack(backNavigation = false, canGoBack = true), "not opted in: Back leaves the screen")
    // reloadKey is part of the load key: bumping it loads the page again.
    expect(pyreonWebViewLoadKey(null, PAGE, "1") != pyreonWebViewLoadKey(null, PAGE, "2"), "a new reloadKey reloads")
    expect(pyreonWebViewLoadKey(null, PAGE, null) == pyreonWebViewLoadKey(null, PAGE, null), "the same props do not")
    expect(pyreonWebViewLoadKey("a", null, null) != pyreonWebViewLoadKey(null, "a", null), "html and src are distinct")
    val e = PyreonWebViewError(PYREON_WEBVIEW_ERROR_HTTP, 503, "Service Unavailable", "https://a.test/")
    expect(e.kind == "http" && e.code == 503 && e.url == "https://a.test/", "the error carries kind, code and url")
}

public fun main() {
    loadOutcome()
    rendererGone()
    originScope()
    documentStart()
    downloads()
    fileChooserPlans()
    mediaPermissions()
    externalUrls()
    originHosts()
    onceSlot()
    permissionQueue()
    println("PyreonWebChromePolicyTest: ok")
}
