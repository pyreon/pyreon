// Smoke tests for PyreonHttp — the richer-request layer. Dependency-free
// `check(...)` harness; runs via `verify-kotlin.ts --service=PyreonHttp`.
//
// Scope: the PURE request builders + response helpers + executor routing.
// The real OkHttp executor has its own test, `PyreonHttpOkHttpTest.kt`.

package com.pyreon.runtime

fun testHttpGetBuilder() {
    val r = PyreonHttpRequest.get("https://api/x", mapOf("Accept" to "application/json"))
    check(r.method == PyreonHttpMethod.GET) { "get() → GET" }
    check(r.url == "https://api/x") { "url set" }
    check(r.headers["Accept"] == "application/json") { "headers set" }
    check(r.body == null) { "get() has no body" }
    check(r.method.verb == "GET") { "verb wire string" }
}

fun testHttpPostBuilder() {
    val r = PyreonHttpRequest.post("https://api/x", body = "raw")
    check(r.method == PyreonHttpMethod.POST) { "post() → POST" }
    check(r.body == "raw") { "post() body set" }
}

fun testHttpPostJsonSetsContentType() {
    val r = PyreonHttpRequest.postJson("https://api/x", jsonBody = "{\"a\":1}")
    check(r.method == PyreonHttpMethod.POST) { "postJson() → POST" }
    check(r.body == "{\"a\":1}") { "postJson() body set" }
    check(r.headers["Content-Type"] == "application/json") { "postJson sets Content-Type" }
}

fun testHttpPostJsonHonorsExistingContentType() {
    // Case-insensitive: an existing content-type header is NOT overwritten.
    val r = PyreonHttpRequest.postJson(
        "https://api/x",
        jsonBody = "{}",
        headers = mapOf("content-type" to "application/vnd.api+json"),
    )
    check(r.headers["content-type"] == "application/vnd.api+json") {
        "existing content-type preserved"
    }
    check(!r.headers.containsKey("Content-Type")) {
        "no duplicate Content-Type added when one exists (case-insensitive)"
    }
}

fun testHttpResponseIsOk() {
    check(PyreonHttpResponse(200).isOk) { "200 is ok" }
    check(PyreonHttpResponse(204).isOk) { "204 is ok" }
    check(PyreonHttpResponse(299).isOk) { "299 is ok" }
    check(!PyreonHttpResponse(199).isOk) { "199 not ok" }
    check(!PyreonHttpResponse(300).isOk) { "300 not ok" }
    check(!PyreonHttpResponse(404).isOk) { "404 not ok" }
    check(!PyreonHttpResponse(500).isOk) { "500 not ok" }
}

fun testHttpResponseBody() {
    val res = PyreonHttpResponse(200, mapOf("X-Trace" to "abc"), "hello")
    check(res.body == "hello") { "body carried" }
    check(res.headers["X-Trace"] == "abc") { "response headers carried" }
}

/**
 * The injected executor routes a request → response. Pins the pluggable-
 * executor contract: a `useFetch` emit calling `executor.send(req)` gets
 * exactly the app's OkHttp result.
 */
fun testHttpExecutorRoutes() {
    var received: PyreonHttpRequest? = null
    val executor = object : PyreonHttpExecutor {
        override fun send(request: PyreonHttpRequest): PyreonHttpResponse {
            received = request
            return PyreonHttpResponse(201, body = "created")
        }
    }
    val req = PyreonHttpRequest.postJson("https://api/users", "{\"name\":\"x\"}")
    val res = executor.send(req)
    check(received === req) { "executor received the exact request" }
    check(res.status == 201) { "executor returned the response" }
    check(res.body == "created") { "response body routed" }
}

/**
 * How `PyreonHttp.send` picks an executor: installed, then the caller's
 * fallback, then a loud `NoExecutor`. The generated code passes the OkHttp
 * executor as the fallback, so before this a scaffolded app (which installs
 * nothing) threw `NoExecutor` on every request with a verb, a header or a body.
 *
 * Runs BEFORE anything is installed, since `install` is process-wide.
 */
fun testHttpSendResolvesFallbackThenInstalled() {
    fun executor(status: Int) = object : PyreonHttpExecutor {
        override fun send(request: PyreonHttpRequest): PyreonHttpResponse = PyreonHttpResponse(status)
    }
    val req = PyreonHttpRequest.get("https://api/x")

    var threw = false
    try {
        PyreonHttp.send(req)
    } catch (_: PyreonHttpError.NoExecutor) {
        threw = true
    }
    check(threw) { "nothing installed and no fallback → NoExecutor, not a silent no-op" }

    check(PyreonHttp.send(req, fallback = executor(201)).status == 201) {
        "nothing installed → the caller's fallback is used"
    }

    PyreonHttp.install(executor(202))
    check(PyreonHttp.send(req, fallback = executor(201)).status == 202) {
        "an installed executor wins over the fallback"
    }
    check(PyreonHttp.send(req).status == 202) { "an installed executor serves calls with no fallback" }
}

// NOTE: the PyreonHttp ⇄ PyreonFetch composition (an executor result feeding
// the fetcher's load path — the shape the useFetch emit produces) is NOT
// tested here: `verify-kotlin.ts` compiles ONE service file at a time, so
// PyreonFetch isn't on the classpath in this service's verify run. The Swift
// side has the same single-service boundary. The composition is covered by
// the (future) useFetch emit's end-to-end device gate.

// ── Client middleware (the lowered `use: [...]` array) ─────────────────────

/** A scripted transport: one entry per attempt — a status, or `-1` for a thrown network error. */
private class Scripted(vararg val script: Int, val headers: Map<String, String> = emptyMap()) {
    val seen = mutableListOf<PyreonHttpRequest>()
    fun send(request: PyreonHttpRequest): PyreonHttpResponse {
        val step = script[seen.size.coerceAtMost(script.size - 1)]
        seen += request
        if (step < 0) throw java.io.IOException("offline")
        return PyreonHttpResponse(step, headers)
    }
}

private class Recorder {
    val sleeps = mutableListOf<Double>()
    val lines = mutableListOf<String>()
    fun env(debug: Boolean = true, now: Double = 0.0) = PyreonHttpPipelineEnv(
        sleep = { sleeps += it },
        random = { 0.5 },
        now = { now },
        log = { line, _ -> lines += line },
        isDebug = debug,
    )
}

fun testMiddlewareBearerSetsHeaderOnce() {
    val t = Scripted(200)
    val r = Recorder()
    var reads = 0
    val res = PyreonHttpPipeline.run(
        PyreonHttpRequest.get("https://a.dev/api/u", mapOf("Authorization" to "old")),
        listOf(PyreonHttpMiddleware.Bearer("https://a.dev/api") { reads++; "tok" }),
        r.env(),
    ) { t.send(it) }
    check(res.status == 200) { "bearer passes the response through" }
    check(t.seen.single().headers == mapOf("authorization" to "Bearer tok")) {
        "bearer REPLACES any case-variant of Authorization: ${t.seen.single().headers}"
    }
    check(reads == 1) { "token read once" }
}

fun testMiddlewareBearerNullOrEmptyTokenSendsNoHeader() {
    for (token in listOf<String?>(null, "")) {
        val t = Scripted(200)
        PyreonHttpPipeline.run(
            PyreonHttpRequest.get("/api/u"),
            listOf(PyreonHttpMiddleware.Bearer("/api") { token }),
            Recorder().env(),
        ) { t.send(it) }
        check(t.seen.single().headers.isEmpty()) { "token=$token sends no header (not an empty `Bearer `)" }
    }
}

fun testMiddlewareBearerStaysOnBaseOrigin() {
    val t = Scripted(200)
    PyreonHttpPipeline.run(
        PyreonHttpRequest.get("https://evil.dev/x"),
        listOf(PyreonHttpMiddleware.Bearer("https://a.dev/api") { "tok" }),
        Recorder().env(),
    ) { t.send(it) }
    check(t.seen.single().headers.isEmpty()) { "the token does not leave the baseUrl origin" }
    val t2 = Scripted(200)
    PyreonHttpPipeline.run(
        PyreonHttpRequest.get("https://evil.dev/x"),
        listOf(PyreonHttpMiddleware.Bearer("https://a.dev/api", crossOrigin = true) { "tok" }),
        Recorder().env(),
    ) { t2.send(it) }
    check(t2.seen.single().headers["authorization"] == "Bearer tok") { "crossOrigin = true opts in" }
}

fun testMiddlewareRetryReplaysWithBackoff() {
    val t = Scripted(503, 503, 200)
    val r = Recorder()
    val res = PyreonHttpPipeline.run(
        PyreonHttpRequest.get("/api/u"),
        listOf(PyreonHttpMiddleware.Retry()),
        r.env(),
    ) { t.send(it) }
    check(res.status == 200) { "the third attempt's 200 is returned" }
    check(t.seen.size == 3) { "two retries: ${t.seen.size}" }
    // random = 0.5 → base/2 + 0.5·base/2 = 0.75·base, base = 1000·2^(n-1)
    check(r.sleeps == listOf(750.0, 1500.0)) { "equal-jitter backoff: ${r.sleeps}" }
}

fun testMiddlewareRetryStopsAtLimitAndSkipsPost() {
    val t = Scripted(500)
    val res = PyreonHttpPipeline.run(
        PyreonHttpRequest.get("/x"),
        listOf(PyreonHttpMiddleware.Retry(PyreonRetryPolicy(limit = 1))),
        Recorder().env(),
    ) { t.send(it) }
    check(res.status == 500 && t.seen.size == 2) { "limit 1 → two attempts, last response returned" }

    val post = Scripted(503)
    PyreonHttpPipeline.run(
        PyreonHttpRequest.post("/x", body = "{}"),
        listOf(PyreonHttpMiddleware.Retry()),
        Recorder().env(),
    ) { post.send(it) }
    check(post.seen.size == 1) { "POST is not idempotent → never replayed" }
}

fun testMiddlewareRetryAfterAndMaxDelay() {
    val r = Recorder()
    val t = Scripted(429, 200, headers = mapOf("Retry-After" to "2"))
    val res = PyreonHttpPipeline.run(
        PyreonHttpRequest.get("/x"),
        listOf(PyreonHttpMiddleware.Retry(PyreonRetryPolicy(limit = 1, maxDelay = 1500.0))),
        r.env(),
    ) { t.send(it) }
    check(res.status == 200 && t.seen.size == 2) { "429 replayed once" }
    check(r.sleeps == listOf(1500.0)) { "Retry-After 2s capped at maxDelay: ${r.sleeps}" }

    check(PyreonHttpPipeline.parseRetryAfter("Thu, 01 Jan 1970 00:00:10 GMT", now = 4000.0) == 6000.0) {
        "an HTTP date is a delta from now"
    }
    check(PyreonHttpPipeline.parseRetryAfter("soon", now = 0.0) == null) { "unparseable → backoff" }
    check(PyreonHttpPipeline.parseRetryAfter("   ", now = 0.0) == 0.0) { "whitespace is Number('') = 0" }
}

fun testMiddlewareRetryNeverReplaysATimeout() {
    // OkHttp's callTimeout (the request's timeoutMs) throws InterruptedIOException("timeout").
    var attempts = 0
    var threw = false
    try {
        PyreonHttpPipeline.run(
            PyreonHttpRequest(url = "/x", timeoutMs = 50),
            listOf(PyreonHttpMiddleware.Retry()),
            Recorder().env(),
        ) {
            attempts++
            throw java.io.InterruptedIOException("timeout")
        }
    } catch (_: java.io.InterruptedIOException) {
        threw = true
    }
    check(threw && attempts == 1) { "a timed-out request is never retried, as on the web: attempts=$attempts" }
}

// ── The call deadline (#4978): one for the whole call, as on the web ─────────
//
// The Swift twin is PyreonHttpDeadlineTests.swift. Time is VIRTUAL: the env's
// sleep and the fake transport advance a clock, nothing sleeps for real.

/** A clock the env's `sleep` advances; [sleeps] records each wait. */
private class FakeClock {
    var now = 0.0
    val sleeps = mutableListOf<Double>()
    fun env() = PyreonHttpPipelineEnv(
        sleep = { ms -> sleeps += ms; now += ms },
        random = { 0.5 },
        now = { now },
        log = { _, _ -> },
        isDebug = false,
    )
}

/**
 * A transport whose attempts each take [latency] virtual ms and answer `statuses[attempt]` (`-1` = a network
 * failure) — unless the attempt's `timeoutMs` is shorter, which cuts it off there with OkHttp's `callTimeout`
 * exception, as the OkHttp default does. [timeouts] records the `timeoutMs` each attempt received.
 */
private class SlowTransport(val clock: FakeClock, val latency: Double, vararg val statuses: Int) {
    val timeouts = mutableListOf<Long?>()
    fun send(request: PyreonHttpRequest): PyreonHttpResponse {
        val status = statuses[timeouts.size.coerceAtMost(statuses.size - 1)]
        timeouts += request.timeoutMs
        val limit = request.timeoutMs
        if (limit != null && limit < latency) {
            clock.now += limit
            throw java.io.InterruptedIOException("timeout")
        }
        clock.now += latency
        if (status < 0) throw java.io.IOException("offline")
        return PyreonHttpResponse(status)
    }
}

private fun runOrThrown(block: () -> PyreonHttpResponse): Any = try {
    block()
} catch (e: Throwable) {
    e
}

fun testDeadlineTimeoutErrorIsTheWebTimeoutError() {
    val e = PyreonHttpTimeoutError(1000, "GET", "https://u:p@a.dev/x?token=s#f")
    // Byte for byte the web's message (the http package's abort-reason.test.ts pins the same string).
    check(e.message == "[Pyreon] GET https://a.dev/x timed out after 1000ms. Pass `timeout` to raise it, or `timeout: false` to disable.") {
        "the web's TimeoutError message: ${e.message}"
    }
    check(e.name == "TimeoutError" && e.toString() == "TimeoutError: ${e.message}") { "String(error): $e" }
    check(e is java.io.InterruptedIOException) { "a timeout, by the type OkHttp's timeouts have" }
}

fun testDeadlineCoversRetriesAndBackoff() {
    // Attempt 1 fails at 300; the 750 ms backoff would end at 1050, past the 1000 ms deadline, so the wait ends AT
    // the deadline and the call fails there. Per attempt (before #4978): 300 + 750 + 300 + 1500 + 300 = 3150 ms,
    // then the network error.
    val clock = FakeClock()
    val t = SlowTransport(clock, 300.0, -1, -1, -1)
    val result = runOrThrown {
        PyreonHttpPipeline.run(PyreonHttpRequest(url = "https://a.dev/x", timeoutMs = 1000), listOf(PyreonHttpMiddleware.Retry()), clock.env()) {
            t.send(it)
        }
    }
    check(result == PyreonHttpTimeoutError(1000, "GET", "https://a.dev/x")) { "the call's TimeoutError: $result" }
    check(clock.now == 1000.0) { "fails AT the deadline: now=${clock.now}" }
    check(t.timeouts == listOf<Long?>(1000L)) { "one attempt, given the whole deadline: ${t.timeouts}" }
    check(clock.sleeps == listOf(700.0)) { "the backoff waits only the time left: ${clock.sleeps}" }
}

fun testDeadlineCutsTheAttemptInFlight() {
    // Attempt 1 fails at 300, the backoff ends at 1050, and attempt 2 gets the 950 ms LEFT of the 2000 ms deadline:
    // OkHttp's callTimeout cuts it at 2000.
    val clock = FakeClock()
    val t = SlowTransport(clock, 300.0, -1, 200)
    val slow = SlowTransport(clock, 5000.0, 200)
    var calls = 0
    val result = runOrThrown {
        PyreonHttpPipeline.run(PyreonHttpRequest(url = "https://a.dev/x", timeoutMs = 2000), listOf(PyreonHttpMiddleware.Retry()), clock.env()) {
            if (++calls == 1) t.send(it) else slow.send(it)
        }
    }
    check(result is PyreonHttpTimeoutError) { "the call's TimeoutError: $result" }
    check((result as Throwable).cause is java.io.InterruptedIOException) { "the transport's timeout is its cause" }
    check(clock.now == 2000.0) { "now=${clock.now}" }
    check(t.timeouts == listOf<Long?>(2000L) && slow.timeouts == listOf<Long?>(950L)) { "the time left: ${t.timeouts} ${slow.timeouts}" }
}

fun testDeadlineNotReachedAndNoTimeout() {
    val clock = FakeClock()
    val t = SlowTransport(clock, 300.0, 503, 200)
    val ok = PyreonHttpPipeline.run(PyreonHttpRequest(url = "/x", timeoutMs = 30_000), listOf(PyreonHttpMiddleware.Retry()), clock.env()) {
        t.send(it)
    }
    check(ok.status == 200 && clock.sleeps == listOf(750.0)) { "inside the deadline nothing changes: ${clock.sleeps}" }
    check(t.timeouts == listOf<Long?>(30_000L, 28_950L)) { "each attempt gets the time left: ${t.timeouts}" }

    // No timeoutMs: no deadline, the transport gets none, the backoff is not bounded.
    val free = FakeClock()
    val f = SlowTransport(free, 60_000.0, 503, 503, 200)
    val res = PyreonHttpPipeline.run(PyreonHttpRequest(url = "/x"), listOf(PyreonHttpMiddleware.Retry()), free.env()) { f.send(it) }
    check(res.status == 200 && free.sleeps == listOf(750.0, 1500.0)) { "no deadline: ${free.sleeps}" }
    check(f.timeouts == listOf<Long?>(null, null, null)) { "no timeoutMs reaches the transport: ${f.timeouts}" }
}

fun testDeadlineReachesTheExecutorWithNoMiddleware() {
    // `PyreonHttp.send` with no middleware runs the same pipeline, so a call without `use: [...]` has the deadline too.
    // The executor behaves like OkHttp's callTimeout: it gives up once the `timeoutMs` it got has passed (real time,
    // a short one: this path uses the live env).
    val seen = mutableListOf<Long?>()
    val executor = object : PyreonHttpExecutor {
        override fun send(request: PyreonHttpRequest): PyreonHttpResponse {
            seen += request.timeoutMs
            Thread.sleep(request.timeoutMs ?: 0L)
            throw java.io.InterruptedIOException("timeout")
        }
    }
    val result = try {
        // A fallback, not `install`: an installed executor is process-wide and the resolution test expects none.
        PyreonHttp.send(PyreonHttpRequest(url = "https://a.dev/x", timeoutMs = 50), fallback = executor)
    } catch (e: Throwable) {
        e
    }
    check(result is PyreonHttpTimeoutError && (result as PyreonHttpTimeoutError).timeoutMs == 50L) { "the call's TimeoutError: $result" }
    check(seen.size == 1 && (seen[0] ?: 0L) in 1L..50L) { "the executor got the time left: $seen" }
}

fun testDeadlineInterruptBeforeTheDeadlineIsNotATimeout() {
    // A thread interrupt (or any InterruptedIOException) BEFORE the deadline is not the call's timeout: it is rethrown
    // as it is. Mapping every InterruptedIOException made an interrupted call report "timed out after 1000ms" at 0 ms.
    val clock = FakeClock()
    val interrupt = java.io.InterruptedIOException("interrupted")
    val early = runOrThrown {
        PyreonHttpPipeline.run(PyreonHttpRequest(url = "https://a.dev/x", timeoutMs = 1000), emptyList(), clock.env()) { throw interrupt }
    }
    check(early === interrupt) { "rethrown as it is: $early" }
    // The same exception once the deadline has passed IS the deadline.
    val late = runOrThrown {
        PyreonHttpPipeline.run(PyreonHttpRequest(url = "https://a.dev/x", timeoutMs = 1000), emptyList(), clock.env()) {
            clock.now += 1000.0
            throw interrupt
        }
    }
    check(late is PyreonHttpTimeoutError && (late as Throwable).cause === interrupt) { "the call's TimeoutError: $late" }
}

fun testDeadlineReadsTheMonotonicClock() {
    // The deadline is measured on `clock`, not the wall clock `now`: a wall-clock step forward of an hour between two
    // reads (NTP, the user) must not time the call out, and `now` stays what a Retry-After date is measured against.
    var wall = 0.0
    var mono = 0.0
    val env = PyreonHttpPipelineEnv(
        sleep = { ms -> mono += ms },
        random = { 0.5 },
        now = { wall.also { wall += 3_600_000.0 } },
        log = { _, _ -> },
        isDebug = false,
        clock = { mono },
    )
    val seen = mutableListOf<Long?>()
    val ok = PyreonHttpPipeline.run(PyreonHttpRequest(url = "/x", timeoutMs = 1000), emptyList(), env) {
        seen += it.timeoutMs
        mono += 10.0
        PyreonHttpResponse(200)
    }
    check(ok.status == 200 && seen == listOf<Long?>(1000L)) { "the wall clock does not move the deadline: $seen" }
    check(PyreonHttpPipelineEnv.live.clock().isFinite()) { "the live env has its own clock" }
}

fun testMiddlewareRetryNetworkErrors() {
    val t = Scripted(-1, 200)
    check(
        PyreonHttpPipeline.run(PyreonHttpRequest.get("/x"), listOf(PyreonHttpMiddleware.Retry()), Recorder().env()) {
            t.send(it)
        }.status == 200,
    ) { "a transport failure is retried" }
    val off = Scripted(-1, 200)
    var threw = false
    try {
        PyreonHttpPipeline.run(
            PyreonHttpRequest.get("/x"),
            listOf(PyreonHttpMiddleware.Retry(PyreonRetryPolicy(network = false))),
            Recorder().env(),
        ) { off.send(it) }
    } catch (_: java.io.IOException) {
        threw = true
    }
    check(threw && off.seen.size == 1) { "network = false rethrows the first failure" }
}

fun testMiddlewareOrderIsAnOnion() {
    // [retry, bearer]: bearer is BELOW retry, so it runs on every attempt.
    var reads = 0
    val t = Scripted(503, 200)
    PyreonHttpPipeline.run(
        PyreonHttpRequest.get("/api/x"),
        listOf(PyreonHttpMiddleware.Retry(), PyreonHttpMiddleware.Bearer("/api") { reads++; "t$reads" }),
        Recorder().env(),
    ) { t.send(it) }
    check(reads == 2) { "inner bearer re-runs per attempt" }
    check(t.seen.map { it.headers["authorization"] } == listOf("Bearer t1", "Bearer t2")) { "fresh token per attempt" }
}

fun testMiddlewareLogger() {
    val r = Recorder()
    PyreonHttpPipeline.run(
        PyreonHttpRequest.get("https://u:p@a.dev/x?token=s#f"),
        listOf(PyreonHttpMiddleware.Logger()),
        r.env(),
    ) { PyreonHttpResponse(204) }
    check(r.lines == listOf("[Pyreon] http GET https://a.dev/x → 204")) { "redacted line: ${r.lines}" }

    val quiet = Recorder()
    PyreonHttpPipeline.run(PyreonHttpRequest.get("/x"), listOf(PyreonHttpMiddleware.Logger()), quiet.env(debug = false)) {
        PyreonHttpResponse(200)
    }
    check(quiet.lines.isEmpty()) { "silent outside a debug build" }
    PyreonHttpPipeline.run(
        PyreonHttpRequest.get("/x"),
        listOf(PyreonHttpMiddleware.Logger(production = true)),
        quiet.env(debug = false),
    ) { PyreonHttpResponse(200) }
    check(quiet.lines.size == 1) { "production = true logs everywhere" }
}

fun testMiddlewareThroughSend() {
    val executor = object : PyreonHttpExecutor {
        var auth: String? = null
        override fun send(request: PyreonHttpRequest): PyreonHttpResponse {
            auth = request.headers["authorization"]
            return PyreonHttpResponse(200)
        }
    }
    PyreonHttp.send(
        PyreonHttpRequest.get("/api/x"),
        fallback = executor,
        middleware = listOf(PyreonHttpMiddleware.Bearer("/api") { "abc" }),
    )
    check(executor.auth == "Bearer abc") { "PyreonHttp.send applies the middleware before the executor" }
}

/** `call` hands the executor the request as built, and REJECTS a non-2xx (the web's `throwHttpErrors` default). */
fun testHttpCallRejectsNon2xx() {
    val seen = ArrayList<PyreonHttpRequest>()
    val exec = object : PyreonHttpExecutor {
        override fun send(request: PyreonHttpRequest): PyreonHttpResponse {
            seen.add(request)
            return PyreonHttpResponse(if (request.url.endsWith("/ok")) 201 else 500)
        }
    }
    val ok = PyreonHttp.call(PyreonHttpRequest(PyreonHttpMethod.POST, "https://h/ok", body = "{}"), fallback = exec)
    check(ok.status == 201) { "a 2xx resolves" }
    var threw: PyreonHttpError? = null
    try {
        PyreonHttp.call(PyreonHttpRequest(PyreonHttpMethod.POST, "https://h/bad"), fallback = exec)
    } catch (e: PyreonHttpError.BadStatus) {
        threw = e
    }
    check((threw as? PyreonHttpError.BadStatus)?.status == 500) { "a 500 throws BadStatus(500)" }
    check(seen.size == 2 && seen[0].body == "{}") { "the request reaches the executor unchanged" }
}

/** The runtime query builder — byte parity with the web is asserted by the compiler's executed differential test. */
fun testUrlQuery() {
    check(PyreonURL.query("?", "q", "a b", "page", 2L, "n", 1.5, "skip", null) == "?q=a+b&page=2&n=1.5") {
        "form-encoded, JS number text, a null pair dropped"
    }
    check(PyreonURL.query("&", "tag", listOf("x", null, "y")) == "&tag=x&tag=y") { "a list repeats its key" }
    check(PyreonURL.query("?", "a", null) == "") { "every pair dropped -> no `?`" }
    check(PyreonURL.query("?", "w", 7.0, "e", 1e21, "ninf", Double.NEGATIVE_INFINITY) == "?w=7&e=1e%2B21&ninf=-Infinity") {
        "whole double, exponent form, non-finite"
    }
}

/**
 * A picked file streams from disk: `from` reads only its name, type and length, the multipart writer copies it past
 * one read buffer intact, and the length it STATES matches the bytes it writes (OkHttp sends that as Content-Length).
 * Byte parity with the web's FormData is asserted by the compiler's executed differential test.
 */
fun testUploadFileStreamsIntoMultipart() {
    val bytes = ByteArray(200_003) { ((it * 31 + 7) and 0xff).toByte() }
    val tmp = java.io.File.createTempFile("pyreon-upload-", ".jpg")
    try {
        tmp.writeBytes(bytes)
        val file = PyreonUploadFiles.from(tmp.toURI().toString())
        check(file.name == tmp.name && file.type == "image/jpeg" && file.length == bytes.size.toLong()) {
            "name, type and length come from the file: ${file.name} ${file.type} ${file.length}"
        }
        val body = PyreonMultipartBody("avatar", file, "caption", "a\nb", "tag", listOf("x", null, "y"))
        val out = java.io.ByteArrayOutputStream()
        body.writeTo(out, "B")
        val written = out.toByteArray()
        check(body.contentLength("B") == written.size.toLong()) { "the stated length is the written length" }
        val text = String(written, Charsets.ISO_8859_1)
        val start = text.indexOf("\r\n\r\n") + 4
        val sent = written.copyOfRange(start, start + bytes.size)
        check(sent.contentEquals(bytes)) { "the file arrives byte for byte" }
        check(text.contains("name=\"caption\"\r\n\r\na\r\nb\r\n")) { "a text value is newline-normalized" }
        check(text.split("name=\"tag\"").size == 3) { "a list field repeats its part, its null dropped" }
        check(text.endsWith("--B--\r\n")) { "the closing delimiter" }

        val unknown = PyreonUploadFile("u.bin", "", null) { java.io.ByteArrayInputStream(byteArrayOf(1, 2)) }
        check(PyreonMultipartBody("f", unknown).contentLength("B") == null) { "an unknown file size is sent chunked" }
    } finally {
        tmp.delete()
    }
}

/** A URI that names no readable file rejects, as `fileFromUri` does on the web; `content://` needs the Android overload. */
fun testUploadFileRejectsUnreadable() {
    for (uri in listOf("file:///definitely/not/here.png", "content://media/1", "https://x/y.png")) {
        var threw = false
        try {
            PyreonUploadFiles.from(uri)
        } catch (_: PyreonHttpError.UnreadableFile) {
            threw = true
        }
        check(threw) { "$uri must throw UnreadableFile" }
    }
}

/** The upload rides on the request to the executor, built where the call is made. */
fun testUploadReachesTheExecutor() {
    var seen: PyreonHttpRequest? = null
    val exec = object : PyreonHttpExecutor {
        override fun send(request: PyreonHttpRequest): PyreonHttpResponse {
            seen = request
            return PyreonHttpResponse(200)
        }
    }
    val file = PyreonUploadFiles.from("data:text/plain;base64,aGk=")
    PyreonHttp.call(PyreonHttpRequest(PyreonHttpMethod.PUT, "https://h/blob", upload = PyreonHttpUpload.File(file)), fallback = exec)
    val up = seen?.upload as? PyreonHttpUpload.File
    check(up != null && up.file.name == "blob" && up.file.type == "text/plain") { "a raw file body: $up" }
}

// ── PyreonHttpMessageError (`@pyreon/feature`'s error contract) ────────────

fun testMessageErrorReadsTheBody() {
    fun err(status: Int, body: String) = PyreonHttpResponse(status, body = body).messageError("PUT", "https://a.dev/todos/a b")
    val plain = err(500, "")
    check(plain.message == "PUT https://a.dev/todos/a b failed: 500" && plain.status == 500 && plain.errors == null) {
        "no body → the default message: ${plain.message}"
    }
    check(err(422, """{"message":"Title is required"}""").message == "Title is required") { "the body's message" }
    check(err(400, """{"message":""}""").message == "PUT https://a.dev/todos/a b failed: 400") { "an empty message is falsy" }
    check(err(400, """{"message":7}""").message == "PUT https://a.dev/todos/a b failed: 400") { "a non-string message is not read" }
    check(err(400, "<html>oops</html>").message == "PUT https://a.dev/todos/a b failed: 400") { "a non-JSON body keeps the default" }
    check(err(400, """{"message":"x",}""").message == "PUT https://a.dev/todos/a b failed: 400") { "invalid JSON keeps the default" }
    check(err(400, """{"message":"a","message":"b"}""").message == "b") { "a duplicate key keeps its LAST value" }
    check(err(400, "{\"message\":\"caf\\u00e9 \\\"q\\\" \\ud83d\\ude42\"}").message == "café \"q\" 🙂") { "escapes decode" }
    val withErrors = err(422, """{"message":"Invalid","errors": {"title" : ["required"]} }""")
    check(withErrors.errors == """{"title" : ["required"]}""") { "errors is the value's JSON text: ${withErrors.errors}" }
    check(err(422, """{"errors":0}""").errors == null && err(422, """{"errors":false}""").errors == null) { "falsy errors are absent" }
    check(err(422, """[{"message":"x"}]""").message == "PUT https://a.dev/todos/a b failed: 422") { "a non-object body has no message" }
    check(plain.toString() == "Error: PUT https://a.dev/todos/a b failed: 500") { "String(error) as the web renders it" }
}

fun testMiddlewareRejectThrowsTheBuiltError() {
    val ok = PyreonHttpPipeline.run(
        PyreonHttpRequest.get("https://a.dev/x"),
        listOf(PyreonHttpMiddleware.Reject { it.messageError("GET", "https://a.dev/x") }),
        Recorder().env(),
    ) { PyreonHttpResponse(204) }
    check(ok.status == 204) { "a 2xx passes through" }
    var thrown: Throwable? = null
    try {
        PyreonHttpPipeline.run(
            PyreonHttpRequest.get("https://a.dev/x"),
            listOf(PyreonHttpMiddleware.Reject { it.messageError("GET", "https://a.dev/x") }),
            Recorder().env(),
        ) { PyreonHttpResponse(404, body = """{"message":"Not here"}""") }
    } catch (e: Throwable) {
        thrown = e
    }
    check(thrown is PyreonHttpMessageError && thrown.message == "Not here" && (thrown as PyreonHttpMessageError).status == 404) {
        "a non-2xx throws the built error: $thrown"
    }
}

// ── `@pyreon/http`'s HttpError and `useFetch`'s error (the Swift twin runs the same cases) ──

fun testHttpErrorIsTheWebHttpError() {
    val e = PyreonHttpResponse(404, body = """{"message":"ignored"}""").httpError("GET", "https://u:p@a.dev/users/1?token=s#f")
    check(e.message == "[Pyreon] GET https://a.dev/users/1 \u2014 HTTP 404") { "redacted, the body not read: ${e.message}" }
    check(e.name == "ClientError" && e.status == 404) { "a 4xx is a ClientError: ${e.name}" }
    check(e.toString() == "ClientError: [Pyreon] GET https://a.dev/users/1 \u2014 HTTP 404") { "String(error): $e" }
    check(PyreonHttpResponse(503).httpError("POST", "/x").name == "ServerError") { "a 5xx is a ServerError" }
    check(PyreonHttpResponse(302).httpError("POST", "/x").name == "HttpError") { "otherwise an HttpError" }
    val f = PyreonHttpResponse(500).fetchError("https://a.dev/x?q=1")
    check(f.message == "[Pyreon] useFetch https://a.dev/x?q=1: HTTP 500") { "useFetch names the url as written: ${f.message}" }
}

fun testIsNoContentIsTheHttpJsonRule() {
    for (status in listOf(204, 205, 304)) check(PyreonHttpResponse(status, body = "{}").isNoContent) { "$status carries no body" }
    check(PyreonHttpResponse(200).isNoContent) { "an empty body" }
    check(!PyreonHttpResponse(200, body = "null").isNoContent) { "a JSON null is content" }
}

fun testMiddlewareThrowHttpErrorsNamesTheSentRequest() {
    val ok = PyreonHttpPipeline.run(
        PyreonHttpRequest.get("https://a.dev/x"),
        listOf(PyreonHttpMiddleware.ThrowHttpErrors),
        Recorder().env(),
    ) { PyreonHttpResponse(204) }
    check(ok.status == 204) { "a 2xx passes through" }
    var thrown: Throwable? = null
    try {
        PyreonHttpPipeline.run(
            PyreonHttpRequest(PyreonHttpMethod.DELETE, "https://a.dev/api/u/1?x=1"),
            listOf(PyreonHttpMiddleware.ThrowHttpErrors, PyreonHttpMiddleware.Bearer("https://a.dev/api") { "t" }),
            Recorder().env(),
        ) { PyreonHttpResponse(500) }
    } catch (e: Throwable) {
        thrown = e
    }
    check(thrown == PyreonHttpMessageError("[Pyreon] DELETE https://a.dev/api/u/1 \u2014 HTTP 500", 500, name = "ServerError")) {
        "the web's HttpError of the sent request: $thrown"
    }
}

fun main() {
    testHttpErrorIsTheWebHttpError()
    testIsNoContentIsTheHttpJsonRule()
    testMiddlewareThrowHttpErrorsNamesTheSentRequest()
    testMessageErrorReadsTheBody()
    testMiddlewareRejectThrowsTheBuiltError()
    testMiddlewareBearerSetsHeaderOnce()
    testMiddlewareBearerNullOrEmptyTokenSendsNoHeader()
    testMiddlewareBearerStaysOnBaseOrigin()
    testMiddlewareRetryReplaysWithBackoff()
    testMiddlewareRetryStopsAtLimitAndSkipsPost()
    testMiddlewareRetryAfterAndMaxDelay()
    testMiddlewareRetryNetworkErrors()
    testMiddlewareRetryNeverReplaysATimeout()
    testDeadlineTimeoutErrorIsTheWebTimeoutError()
    testDeadlineCoversRetriesAndBackoff()
    testDeadlineCutsTheAttemptInFlight()
    testDeadlineNotReachedAndNoTimeout()
    testMiddlewareOrderIsAnOnion()
    testMiddlewareLogger()
    // Before the executor-resolution test: `install` is process-wide.
    testMiddlewareThroughSend()
    testDeadlineReachesTheExecutorWithNoMiddleware()
    testDeadlineInterruptBeforeTheDeadlineIsNotATimeout()
    testDeadlineReadsTheMonotonicClock()
    testUploadFileStreamsIntoMultipart()
    testUploadFileRejectsUnreadable()
    testUploadReachesTheExecutor()
    testHttpCallRejectsNon2xx()
    testUrlQuery()
    testHttpGetBuilder()
    testHttpPostBuilder()
    testHttpPostJsonSetsContentType()
    testHttpPostJsonHonorsExistingContentType()
    testHttpResponseIsOk()
    testHttpResponseBody()
    testHttpExecutorRoutes()
    testHttpSendResolvesFallbackThenInstalled()
    println("[PyreonHttpTest] all smoke tests passed")
}
