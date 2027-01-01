// Smoke tests for PyreonStream — wire parsers, backoff, and the connection
// loop over a scripted transport. The Kotlin twin of PyreonStreamTests.swift;
// runs via `verify-kotlin.ts --service=PyreonStream`.
//
// Byte-for-byte agreement with the WEB parser is proven by execution in
// @pyreon/native-compiler's native-stream-parser-parity test.

package com.pyreon.runtime

private fun sse(vararg chunks: String): List<PyreonSseMessage> {
    val splitter = PyreonStreamLineSplitter()
    val parser = PyreonSseParser()
    val out = ArrayList<PyreonSseMessage>()
    for (c in chunks) {
        for (b in c.toByteArray(Charsets.UTF_8)) {
            val line = splitter.push(b) ?: continue
            parser.line(line)?.let { out.add(it) }
        }
    }
    return out
}

fun testGrammar() {
    check(sse("event: tick\ndata: a\ndata: b\n\n") == listOf(PyreonSseMessage("tick", "a\nb", "", null))) { "multi-line data" }
    check(sse(": keep-alive\n\ndata: x\n\n").map { it.type } == listOf("message")) { "comment + default type" }
    check(sse("data: one\r", "\n\r", "\ndata: two\r\n\r\n").map { it.data } == listOf("one", "two")) { "split CRLF" }
    check(sse("﻿data: x\n\n").map { it.data } == listOf("x")) { "BOM stripped" }
    check(sse("﻿﻿data: x\n\n").isEmpty()) { "a second BOM is content" }
    val ids = sse("id: 1\ndata: a\n\ndata: b\n\nid: 2\u0000x\ndata: c\n\nid\ndata: d\n\n").map { it.id }
    check(ids == listOf("1", "1", "1", "")) { "id semantics: $ids" }
    val retries = sse("retry: 1x\ndata: a\n\nretry: 250\n\ndata: b\n\n").map { it.retry }
    check(retries == listOf(null, 250L)) { "retry semantics: $retries" }
    check(sse("data\ndata:  two spaces\nfoo: bar\n\n").map { it.data } == listOf("\n two spaces")) { "space + no-colon" }
    check(sse("event: x\n\ndata: done\n\ndata: partial").map { it.data } == listOf("done")) { "unterminated discarded" }
    check(sse("data: héllo 🙂\n\n").map { it.data } == listOf("héllo 🙂")) { "multi-byte" }
}

fun testDecoder() {
    check(pyreonStreamDecode("héllo 🙂".toByteArray(Charsets.UTF_8)) == "héllo 🙂") { "valid utf-8" }
    // Maximal subparts: a truncated 3-byte sequence is ONE replacement; a lone
    // continuation byte is one; the byte that broke a sequence starts the next.
    val bad = byteArrayOf(0xE2.toByte(), 0x82.toByte(), 0x41, 0x80.toByte(), 0xF0.toByte(), 0x9F.toByte())
    check(pyreonStreamDecode(bad) == "�A��") { "replacement: ${pyreonStreamDecode(bad)}" }
}

fun testNdjsonLines() {
    val splitter = PyreonStreamLineSplitter()
    val lines = PyreonNdjsonLines()
    val got = ArrayList<String>()
    for (b in "{\"a\":1}\n\n  \n{\"a\":2}\n{\"a\":3}".toByteArray(Charsets.UTF_8)) {
        val l = splitter.push(b) ?: continue
        lines.line(l)?.let { got.add("${it.first}:${it.second}") }
    }
    splitter.finish()?.let { t -> lines.line(t)?.let { got.add("${it.first}:${it.second}") } }
    check(got == listOf("1:{\"a\":1}", "4:{\"a\":2}", "5:{\"a\":3}")) { "ndjson lines: $got" }
}

fun testPolicy() {
    check(PyreonStreamPolicy.isRetryable(java.io.IOException("reset"))) { "network retries" }
    check(PyreonStreamPolicy.isRetryable(PyreonStreamError.BadStatus(503))) { "5xx retries" }
    check(PyreonStreamPolicy.isRetryable(PyreonStreamError.BadStatus(429))) { "429 retries" }
    check(!PyreonStreamPolicy.isRetryable(PyreonStreamError.BadStatus(401))) { "401 does not" }
    check(!PyreonStreamPolicy.isRetryable(PyreonStreamError.Decode("x", null))) { "decode does not" }
    check(PyreonStreamPolicy.wait(true, 1000, 1, 30_000) == 1000L) { "1st" }
    check(PyreonStreamPolicy.wait(true, 1000, 3, 30_000) == 4000L) { "3rd" }
    check(PyreonStreamPolicy.wait(true, 1000, 9, 30_000) == 30_000L) { "capped" }
    check(PyreonStreamPolicy.wait(false, 250, 4, 100) == 250L) { "clean end" }
}

/** A transport that replays scripted responses and records request headers. */
private class Scripted(private val script: List<Pair<Int, String?>>) : PyreonStreamTransport {
    val seen = ArrayList<Map<String, String>>()
    override fun open(request: PyreonStreamRequest, headers: Map<String, String>): PyreonStreamResponse {
        synchronized(seen) { seen.add(headers) }
        val (status, text) = script[minOf(seen.size - 1, script.size - 1)]
        if (text == null) throw java.io.IOException("connection refused")
        return PyreonStreamResponse(status, java.io.ByteArrayInputStream(text.toByteArray(Charsets.UTF_8)))
    }
}

private fun <E> awaitStatus(s: PyreonStream<E>, vararg done: String) {
    val deadline = System.currentTimeMillis() + 10_000
    while (s.status.value !in done) {
        check(System.currentTimeMillis() < deadline) { "timed out waiting for ${done.toList()}; status=${s.status.value}" }
        Thread.sleep(5)
    }
}

fun testLoopReconnectsWithLastEventId() {
    // Connection 1 delivers id 1 then drops (network error on reconnect 1),
    // connection 3 resumes and ends cleanly.
    val t = Scripted(
        listOf(
            200 to "id: 1\nretry: 5\ndata: {\"n\":1}\n\n",
            0 to null,
            200 to "id: 2\ndata: {\"n\":2}\n\n",
            // A terminal status ends the run deterministically.
            401 to "",
        ),
    )
    val s = PyreonStream<PyreonSseEvent<String>>()
    // onEnd so the clean end of connection 1 reconnects, as EventSource does.
    s.startSse(
        PyreonStreamRequest(url = "http://x/events", headers = mapOf("Authorization" to "Bearer t", "accept" to "ignored")),
        PyreonSseOptions(reconnect = PyreonStreamReconnect(attempts = 3, delay = 5, maxDelay = 50, onEnd = true)),
        transport = t,
    ) { PyreonSseEvent(it.type, it.data, it.id) }
    awaitStatus(s, "error")
    check((s.error.value as? PyreonStreamError.BadStatus)?.status == 401) { "ended on the scripted 401: ${s.error.value}" }
    check(s.events.value.map { it.id } == listOf("1", "2")) { "events: ${s.events.value}" }
    val first = synchronized(t.seen) { t.seen[0] }
    val later = synchronized(t.seen) { t.seen[2] }
    check(synchronized(t.seen) { t.seen[1] }["Last-Event-ID"] == "1") { "the retry after a failure resumes too" }
    check(first["Accept"] == "text/event-stream") { "accept header: $first" }
    check(first["Authorization"] == "Bearer t") { "caller headers kept: $first" }
    check(!first.containsKey("accept")) { "the stream's accept wins: $first" }
    check(!first.containsKey("Last-Event-ID")) { "no id on the first request" }
    check(later["Last-Event-ID"] == "1") { "resumes with the last id: $later" }
}

fun testLoopGivesUpOnNonRetryable() {
    val t = Scripted(listOf(401 to ""))
    val s = PyreonStream<PyreonSseEvent<String>>()
    s.startSse(PyreonStreamRequest(url = "http://x"), PyreonSseOptions(), transport = t) { PyreonSseEvent(it.type, it.data, it.id) }
    awaitStatus(s, "error")
    val e = s.error.value
    check(e is PyreonStreamError.BadStatus && e.status == 401) { "401 is terminal: $e" }
    check(t.seen.size == 1) { "no retry on 401: ${t.seen.size}" }
}

fun testNdjsonLoop() {
    val t = Scripted(listOf(200 to "1\n\n2\n3"))
    val s = PyreonStream<Int>()
    s.startNdjson(PyreonStreamRequest(url = "http://x"), transport = t) { it.trim().toInt() }
    awaitStatus(s, "closed", "error")
    check(s.status.value == "closed") { "closed: ${s.error.value}" }
    check(s.events.value == listOf(1, 2, 3)) { "values incl. the unterminated tail: ${s.events.value}" }
    check(t.seen[0]["Accept"] == "application/x-ndjson") { "ndjson accept" }

    val bad = PyreonStream<Int>()
    bad.startNdjson(PyreonStreamRequest(url = "http://x"), transport = Scripted(listOf(200 to "1\nnope\n"))) { it.trim().toInt() }
    awaitStatus(bad, "error")
    val e = bad.error.value
    check(e is PyreonStreamError.Parse && e.line == 2) { "parse error names the line: $e" }
    check(bad.events.value == listOf(1)) { "values before the bad line stay" }
}

fun testContainer() {
    val s = PyreonStream<Int>(maxEvents = 2)
    check(s.status.value == "idle") { "starts idle" }
    s.begin()
    s.push(1); s.push(2); s.push(3)
    check(s.events.value == listOf(2, 3)) { "bounded: ${s.events.value}" }
    check(s.latest.value == 3 && s.status.value == "open") { "latest + open" }
    s.abort()
    check(s.status.value == "closed") { "abort closes" }
    s.startNdjson(PyreonStreamRequest(url = "http://x"), transport = Scripted(listOf(200 to "9\n"))) { it.toInt() }
    Thread.sleep(50)
    check(s.status.value == "closed") { "an aborted stream does not start again until restart()" }
    val tick = s.restartTick.value
    s.restart()
    check(s.restartTick.value == tick + 1) { "restart bumps the effect key" }
}

/** `onEvent` runs once per event that lands, after the state write, in order. */
fun testOnEvent() {
    val seen = java.util.Collections.synchronizedList(ArrayList<String>())
    val s = PyreonStream<Int>()
    s.startNdjson(
        PyreonStreamRequest(url = "http://x"),
        transport = Scripted(listOf(200 to "1\n2\n3\n")),
        onEvent = { v -> seen.add("$v:${s.events.value.size}") },
    ) { it.trim().toInt() }
    awaitStatus(s, "closed", "error")
    // The size read inside the callback proves the push happened FIRST.
    check(seen == listOf("1:1", "2:2", "3:3")) { "onEvent per event, after the push: $seen" }
}

/** `enabled` → false: stop, read `idle`, keep what was received. */
fun testIdle() {
    val s = PyreonStream<Int>()
    s.begin()
    s.push(4)
    s.idle()
    check(s.status.value == "idle") { "idle reads idle: ${s.status.value}" }
    check(s.events.value == listOf(4)) { "idle keeps the events: ${s.events.value}" }
    s.abort()
    s.idle()
    check(s.status.value == "closed") { "idle after abort is a no-op, like the web effect" }
}

/** An executor that only QUEUES — the test drains it, standing in for a main looper. */
private class Queued : java.util.concurrent.Executor {
    val queue = java.util.concurrent.LinkedBlockingQueue<Runnable>()
    override fun execute(command: Runnable) { queue.add(command) }
    fun awaitSize(n: Int) {
        val deadline = System.currentTimeMillis() + 10_000
        while (queue.size < n) {
            check(System.currentTimeMillis() < deadline) { "timed out: ${queue.size} of $n posts queued" }
            Thread.sleep(5)
        }
    }
    fun drain() { while (true) (queue.poll() ?: return).run() }
}

/**
 * Nothing observable happens on the reader thread: every state write and every
 * `onEvent` call waits for the `main` executor, in wire order. On Android that
 * executor is the main looper, which is where the web runs the whole hook.
 */
fun testObservableWorkRunsOnMain() {
    val main = Queued()
    val seen = ArrayList<String>()
    val s = PyreonStream<Int>(main = main)
    s.startNdjson(
        PyreonStreamRequest(url = "http://x"),
        transport = Scripted(listOf(200 to "1\n2\n3\n")),
        onEvent = { v -> seen.add("$v:${s.events.value.size}:${Thread.currentThread().name}") },
    ) { it.trim().toInt() }
    // open, three push+onEvent blocks, closed.
    main.awaitSize(5)
    check(s.status.value == "connecting" && s.events.value.isEmpty() && seen.isEmpty()) {
        "the reader thread wrote state directly: ${s.status.value} ${s.events.value} $seen"
    }
    main.drain()
    check(s.status.value == "closed") { "closed once drained: ${s.status.value}" }
    check(s.events.value == listOf(1, 2, 3)) { "events once drained: ${s.events.value}" }
    val me = Thread.currentThread().name
    check(seen == listOf("1:1:$me", "2:2:$me", "3:3:$me")) { "onEvent on the draining thread, after its push: $seen" }

    // A stop() between the post and its execution wins: queued writes are dropped.
    val later = Queued()
    val t = PyreonStream<Int>(main = later)
    t.startNdjson(PyreonStreamRequest(url = "http://x"), transport = Scripted(listOf(200 to "7\n"))) { it.trim().toInt() }
    later.awaitSize(3)
    t.stop()
    later.drain()
    check(t.events.value.isEmpty() && t.status.value == "connecting") {
        "writes queued before stop() landed after it: ${t.status.value} ${t.events.value}"
    }
}

private class Arrival(val method: String, val path: String, val headers: Map<String, String>, val body: String) {
    override fun toString(): String = "$method $path $body".trim()
}

/**
 * A server on a real socket, for the default transport. It reads every request to its end and writes it down.
 * `/break` closes the connection then, without an answer. `/to/<status>?<url>` redirects, `/bye/<status>?<url>`
 * redirects and closes the connection without having said so, `/chain/<n>` redirects n times. Every other path
 * answers with one NDJSON line.
 */
private class SocketServer : AutoCloseable {
    private val listener = java.net.ServerSocket(0, 50, java.net.InetAddress.getByName("127.0.0.1"))
    val origin = "http://127.0.0.1:${listener.localPort}"
    val arrived = java.util.concurrent.CopyOnWriteArrayList<Arrival>()

    init {
        kotlin.concurrent.thread(isDaemon = true) {
            while (!listener.isClosed) {
                val socket = try { listener.accept() } catch (_: java.io.IOException) { break }
                kotlin.concurrent.thread(isDaemon = true) { socket.use { serve(it) } }
            }
        }
    }

    private fun serve(socket: java.net.Socket) {
        val input = socket.getInputStream().buffered()
        while (true) {
            val head = StringBuilder()
            while (!head.endsWith("\r\n\r\n")) {
                val b = try { input.read() } catch (_: java.io.IOException) { -1 }
                if (b < 0) return
                head.append(b.toChar())
            }
            val headers = head.trim().lines().drop(1).associate { it.substringBefore(':').lowercase() to it.substringAfter(':').trim() }
            val body = String(input.readNBytes(headers["content-length"]?.toInt() ?: 0), Charsets.UTF_8)
            val (method, path) = head.split(" ")
            arrived.add(Arrival(method, path, headers, body))
            if (path == "/break") return
            val parts = path.substringBefore('?').split('/')
            val left = if (parts[1] == "chain") parts[2].toInt() else 0
            val answer = when {
                left > 0 -> "307 Redirect\r\nLocation: /chain/${left - 1}\r\nContent-Length: 0\r\n\r\n"
                parts[1] == "to" || parts[1] == "bye" -> {
                    val location = if ('?' in path) "Location: ${path.substringAfter('?')}\r\n" else ""
                    "${parts[2]} Redirect\r\n${location}Content-Length: 0\r\n\r\n"
                }
                else -> "200 OK\r\nContent-Length: 2\r\n\r\n1\n"
            }
            socket.getOutputStream().write("HTTP/1.1 $answer".toByteArray())
            if (parts[1] == "bye") return
        }
    }

    override fun close() = listener.close()
}

/** Everything that arrived at `/break`, after one stream that was read to its end and left its connection open. */
private fun sentToBreak(body: String?, start: (PyreonStream<Int>, PyreonStreamRequest) -> Unit): List<String> =
    SocketServer().use { server ->
        val first = PyreonStream<Int>()
        first.startNdjson(PyreonStreamRequest("POST", "${server.origin}/first", body = "{}")) { it.toInt() }
        awaitStatus(first, "closed", "error")
        check(first.events.value == listOf(1)) { "first stream: ${first.events.value} ${first.error.value}" }
        val second = PyreonStream<Int>()
        start(second, PyreonStreamRequest("POST", "${server.origin}/break", body = body))
        awaitStatus(second, "closed", "error")
        check(second.status.value == "error") { "a broken connection ends in: ${second.status.value}" }
        server.arrived.filter { it.path == "/break" }.map { "$it" }
    }

/**
 * `HttpURLConnection` keeps a body in memory and sends the request again by itself when a connection that was used
 * before breaks. The server had the first one already.
 */
fun testBodyIsSentOnce() {
    val ndjson = sentToBreak("héllo") { s, request -> s.startNdjson(request) { it.toInt() } }
    check(ndjson == listOf("POST /break héllo")) { "an NDJSON request with a body: $ndjson" }
    val empty = sentToBreak(null) { s, request -> s.startNdjson(request) { it.toInt() } }
    check(empty == listOf("POST /break")) { "a POST without a body: $empty" }
    val once = sentToBreak("{}") { s, request ->
        s.startSse(request, PyreonSseOptions(reconnect = null)) { it.data.toInt() }
    }
    check(once == listOf("POST /break {}")) { "an SSE request without `reconnect`: $once" }
    val again = sentToBreak("{}") { s, request ->
        s.startSse(request, PyreonSseOptions(reconnect = PyreonStreamReconnect(attempts = 2, delay = 1, maxDelay = 1))) {
            it.data.toInt()
        }
    }
    check(again == List(3) { "POST /break {}" }) { "an SSE request with two reconnects: $again" }
}

/** A redirect gives what `fetch` gives: one row per kind, all of them run before the test says which are wrong. */
fun testRedirects() {
    val wrong = ArrayList<String>()
    val sent = mapOf("Content-Type" to "application/json", "Authorization" to "Bearer t", "X-Own" to "own")
    /** Opens one stream at [path] and compares how it ends and what reached the target. */
    fun row(method: String, path: String, expected: String, target: (Arrival) -> Boolean = { it.path == "/target" }) =
        SocketServer().use { server ->
            val s = PyreonStream<Int>()
            val body = if (method == "GET") null else "{}"
            s.startNdjson(PyreonStreamRequest(method, server.origin + path, sent, body)) { it.toInt() }
            awaitStatus(s, "closed", "error")
            val ends = if (s.status.value == "closed") "${s.events.value}" else "${s.error.value?.message}"
            val got = server.arrived.filter(target).joinToString { a ->
                listOf(a.method, a.body, a.headers["content-type"], a.headers["authorization"], a.headers["x-own"])
                    .joinToString(" ") { if (it.isNullOrEmpty()) "-" else it }
            }
            val first = server.arrived.count { it.path == path }
            val actual = "$ends after $first: $got"
            if (actual != expected) wrong.add("$method $path\n    expected $expected\n    got      $actual")
        }

    val asGet = "[1] after 1: GET - - Bearer t own"
    for (status in listOf(301, 302, 303)) row("POST", "/to/$status?/target", asGet)
    for (status in listOf(307, 308)) row("POST", "/to/$status?/target", "[1] after 1: POST {} application/json Bearer t own")
    for (status in listOf(301, 302, 307, 308)) row("PUT", "/to/$status?/target", "[1] after 1: PUT {} application/json Bearer t own")
    row("PUT", "/to/303?/target", asGet)
    for (status in listOf(301, 302, 303, 307, 308)) {
        row("GET", "/to/$status?/target", "[1] after 1: GET - application/json Bearer t own")
    }
    // The server closes the connection behind its answer, or in the middle of the second request: each arrives once.
    for (status in listOf(302, 307)) row("POST", "/bye/$status?/target", if (status == 302) asGet else "[1] after 1: POST {} application/json Bearer t own")
    SocketServer().use { server ->
        val s = PyreonStream<Int>()
        s.startNdjson(PyreonStreamRequest("POST", "${server.origin}/to/307?/break", body = "{}")) { it.toInt() }
        awaitStatus(s, "closed", "error")
        val got = "${s.status.value} ${server.arrived}"
        if (got != "error [POST /to/307?/break {}, POST /break {}]") wrong.add("a connection that breaks after a 307: $got")
    }
    // Not a redirect: no address, or a status that `fetch` does not follow. 401 is one that `HttpURLConnection` would answer itself.
    row("POST", "/to/302", "HTTP 302 after 1: ")
    row("POST", "/to/300?/target", "HTTP 300 after 1: ")
    row("POST", "/to/401", "HTTP 401 after 1: ")
    row("POST", "/to/307?ftp://127.0.0.1/target", "a redirect to ftp: after 1: ")
    row("POST", "/chain/20", "[1] after 1: POST {} application/json Bearer t own") { it.path == "/chain/0" }
    row("POST", "/chain/21", "more than 20 redirects after 1: ") { it.path == "/chain/0" }
    SocketServer().use { other ->
        row("POST", "/to/307?${other.origin}/target", "[1] after 1: ")
        val got = other.arrived.map { "$it ${it.headers["authorization"]} ${it.headers["x-own"]}" }
        if (got != listOf("POST /target {} null own")) wrong.add("another origin: $got")
    }
    check(wrong.isEmpty()) { "${wrong.size} redirect(s) differ from fetch:\n" + wrong.joinToString("\n") }
}

/** What a socket without TLS cannot show. */
fun testRedirectsBetweenHttpAndHttps() {
    fun next(from: String, to: String) =
        PyreonStreamHop(java.net.URL(from), "POST", mapOf("authorization" to "Bearer t", "cookie" to "a=1", "x-own" to "own"), "{}")
            .next(307, to)
    check(next("https://a.example/x", "http://a.example/y") == null) { "https to http is not followed" }
    val up = next("http://a.example/x", "https://a.example/y")
    check(up?.headers == mapOf("x-own" to "own") && up.body == "{}") { "http to https is another origin: ${up?.headers}" }
    val same = next("https://a.example/x", "https://A.example:443/y")
    check(same?.headers?.keys == setOf("authorization", "cookie", "x-own")) { "the default port is the same origin: ${same?.headers}" }
}

fun main() {
    testGrammar()
    testDecoder()
    testNdjsonLines()
    testPolicy()
    testLoopReconnectsWithLastEventId()
    testLoopGivesUpOnNonRetryable()
    testNdjsonLoop()
    testContainer()
    testOnEvent()
    testIdle()
    testObservableWorkRunsOnMain()
    testBodyIsSentOnce()
    testRedirects()
    testRedirectsBetweenHttpAndHttps()
    println("[PyreonStreamTest] all checks passed")
}
