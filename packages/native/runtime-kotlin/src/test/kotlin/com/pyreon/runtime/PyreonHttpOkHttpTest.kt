// PyreonHttpOkHttp on the REAL OkHttp, over real sockets: how many times a
// request arrives, and what its bytes are. `run-kotlin-tests.ts` compiles and
// runs this file once per supported OkHttp (4.12 and 5.x); the stubs of
// `verify-kotlin.ts` can only prove the types.
//
// The server below reads each request to its end, writes it down, and only
// then answers or closes the connection. So "the connection broke" always means
// "after the server had the whole request", which is the case that must not
// lead to a second one.

package com.pyreon.runtime

import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

private class Arrived(val method: String, val path: String, val headers: Map<String, String>, val body: String)

private class CountingServer : AutoCloseable {
    private val listener = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
    private val sockets = CopyOnWriteArrayList<Socket>()
    private val first = AtomicInteger(0)
    val port: Int = listener.localPort
    val origin: String = "http://127.0.0.1:$port"
    val arrived = CopyOnWriteArrayList<Arrived>()

    init {
        thread(isDaemon = true) {
            while (true) {
                val socket = try {
                    listener.accept()
                } catch (_: IOException) {
                    return@thread
                }
                sockets.add(socket)
                thread(isDaemon = true) { socket.use { serve(it) } }
            }
        }
    }

    fun count(path: String): Int = arrived.count { it.path.substringBefore('?') == path }
    fun last(path: String): Arrived = arrived.last { it.path.substringBefore('?') == path }

    private fun line(input: InputStream): String? {
        val out = ByteArrayOutputStream()
        while (true) {
            val b = input.read()
            if (b < 0) return null
            if (b == '\n'.code) return out.toString("UTF-8").trimEnd('\r')
            out.write(b)
        }
    }

    private fun read(input: InputStream): Arrived? {
        val (method, path) = (line(input) ?: return null).split(" ")
        val headers = LinkedHashMap<String, String>()
        while (true) {
            val text = line(input) ?: return null
            if (text.isEmpty()) break
            headers[text.substringBefore(':').lowercase()] = text.substringAfter(':').trim()
        }
        val body = ByteArrayOutputStream()
        if (headers["transfer-encoding"] == "chunked") {
            while (true) {
                val size = (line(input) ?: return null).toInt(16)
                body.write(input.readNBytes(size))
                line(input)
                if (size == 0) break
            }
        } else {
            body.write(input.readNBytes(headers["content-length"]?.toInt() ?: 0))
        }
        return Arrived(method, path, headers, body.toString("UTF-8"))
    }

    /** The path says what happens. `first` counts the requests to the `-once` paths: only the first gets the special answer. */
    private fun serve(socket: Socket) {
        val input = BufferedInputStream(socket.getInputStream())
        while (true) {
            val request = try {
                read(input)
            } catch (_: IOException) {
                null
            } ?: return
            arrived.add(request)
            val path = request.path.substringBefore('?')
            fun answer(status: Int, vararg headers: String) {
                val text = "$status"
                val head = (listOf("HTTP/1.1 $status Status", "Content-Length: ${text.length}") + headers).joinToString("\r\n")
                socket.getOutputStream().apply {
                    write("$head\r\n\r\n$text".toByteArray())
                    flush()
                }
            }
            when {
                path == "/break-once" && first.getAndIncrement() == 0 -> return
                path == "/408-once" && first.getAndIncrement() == 0 -> answer(408)
                path == "/503-once" && first.getAndIncrement() == 0 -> answer(503, "Retry-After: 0")
                path.startsWith("/to/") -> {
                    val target = URLDecoder.decode(request.path.substringAfter("?"), "UTF-8")
                    answer(path.removePrefix("/to/").toInt(), "Location: $target")
                }
                path.startsWith("/chain/") && path != "/chain/0" ->
                    answer(307, "Location: /chain/${path.removePrefix("/chain/").toInt() - 1}")
                else -> answer(200)
            }
        }
    }

    override fun close() {
        listener.close()
        sockets.forEach { it.close() }
    }
}

private val failures = ArrayList<String>()

private fun case(name: String, run: (CountingServer) -> Unit) {
    try {
        CountingServer().use { server ->
            // The connection that the next request uses again. OkHttp repeats a request only on such a connection.
            check(send(server, PyreonHttpMethod.GET, "/").status == 200) { "the first GET failed" }
            run(server)
        }
        println("  ✓ $name")
    } catch (e: Throwable) {
        failures.add(name)
        println("  ✗ $name: ${e.message ?: e}")
    }
}

private fun send(
    server: CountingServer,
    method: PyreonHttpMethod,
    path: String,
    body: String? = null,
    headers: Map<String, String> = emptyMap(),
    upload: PyreonHttpUpload? = null,
    timeoutMs: Long? = null,
): PyreonHttpResponse =
    PyreonHttpOkHttp.send(PyreonHttpRequest(method, server.origin + path, headers, body, upload, timeoutMs))

private fun same(what: String, actual: Any?, expected: Any?) {
    check(actual == expected) { "$what: expected $expected, got $actual" }
}

/** The status, or "failed" when the call threw an `IOException`. */
private fun outcome(call: () -> PyreonHttpResponse): String = try {
    "${call().status}"
} catch (_: IOException) {
    "failed"
}

private val json = mapOf("Content-Type" to "application/json")

private fun textFile(length: Long?) =
    PyreonUploadFile("a.txt", "text/plain", length) { "file text".byteInputStream() }

private class Shape(
    val name: String,
    val method: PyreonHttpMethod,
    val body: String? = null,
    val upload: PyreonHttpUpload? = null,
    val timeoutMs: Long? = null,
)

/** Every kind of request that may change something, in every form the executor writes. */
private val writes = listOf(
    Shape("POST", PyreonHttpMethod.POST, "{}"),
    Shape("POST without a body", PyreonHttpMethod.POST),
    Shape("POST with a timeout", PyreonHttpMethod.POST, "{}", timeoutMs = 20_000),
    Shape("PUT", PyreonHttpMethod.PUT, "{}"),
    Shape("PATCH", PyreonHttpMethod.PATCH, "{}"),
    Shape("DELETE", PyreonHttpMethod.DELETE, "{}"),
    Shape("DELETE without a body", PyreonHttpMethod.DELETE),
    Shape("POST of a file", PyreonHttpMethod.POST, upload = PyreonHttpUpload.File(textFile(9))),
    Shape("POST of a file of unknown length", PyreonHttpMethod.POST, upload = PyreonHttpUpload.File(textFile(null))),
    Shape(
        "POST of a form with a file",
        PyreonHttpMethod.POST,
        upload = PyreonHttpUpload.Multipart(PyreonMultipartBody("note", "hi", "file", textFile(9))),
    ),
)

private fun CountingServer.send(shape: Shape, path: String) =
    send(this, shape.method, path, shape.body, upload = shape.upload, timeoutMs = shape.timeoutMs)

private fun arrivesOnce() {
    for (write in writes) {
        case("${write.name} arrives once when the connection breaks") { server ->
            val result = outcome { server.send(write, "/break-once") }
            same("requests", server.count("/break-once"), 1)
            same("result", result, "failed")
        }
        case("${write.name} arrives once when the answer is 408") { server ->
            val result = outcome { server.send(write, "/408-once") }
            same("requests", server.count("/408-once"), 1)
            same("result", result, "408")
        }
        case("${write.name} arrives once when the answer is 503 with Retry-After: 0") { server ->
            val result = outcome { server.send(write, "/503-once") }
            same("requests", server.count("/503-once"), 1)
            same("result", result, "503")
        }
    }
    case("GET is sent again when a used connection breaks") { server ->
        same("result", outcome { send(server, PyreonHttpMethod.GET, "/break-once") }, "200")
        same("requests", server.count("/break-once"), 2)
    }
}

private fun redirects() {
    for (status in listOf(307, 308)) {
        for (write in writes) {
            case("${write.name} follows a $status with its method and body") { server ->
                same("result", outcome { server.send(write, "/to/$status?/target") }, "200")
                same("requests to the first address", server.count("/to/$status"), 1)
                same("requests to the target", server.count("/target"), 1)
                val sent = server.last("/to/$status")
                val followed = server.last("/target")
                same("method", followed.method, write.method.verb)
                same("body", followed.body, sent.body)
                for (name in listOf("content-type", "content-length", "transfer-encoding")) {
                    same(name, followed.headers[name], sent.headers[name])
                }
            }
        }
    }
    case("a connection that breaks after a 307 does not repeat the POST") { server ->
        val result = outcome { send(server, PyreonHttpMethod.POST, "/to/307?/break-once", "{}", json) }
        same("requests to the first address", server.count("/to/307"), 1)
        same("requests to the target", server.count("/break-once"), 1)
        same("result", result, "failed")
    }
    case("a 503 with Retry-After: 0 after a 307 does not repeat the POST") { server ->
        val result = outcome { send(server, PyreonHttpMethod.POST, "/to/307?/503-once", "{}", json) }
        same("requests to the target", server.count("/503-once"), 1)
        same("result", result, "503")
    }
    case("a redirect to another origin does not carry the Authorization header") { server ->
        CountingServer().use { other ->
            val headers = json + ("Authorization" to "Bearer secret")
            send(server, PyreonHttpMethod.POST, "/to/307?${other.origin}/target", "{}", headers)
            same("sent to the first address", server.last("/to/307").headers["authorization"], "Bearer secret")
            same("sent to the other origin", other.last("/target").headers["authorization"], null)
            same("body", other.last("/target").body, "{}")
            send(server, PyreonHttpMethod.POST, "/to/307?/target", "{}", headers)
            same("sent to the same origin", server.last("/target").headers["authorization"], "Bearer secret")
        }
    }
    case("20 redirects are followed") { server ->
        same("result", outcome { send(server, PyreonHttpMethod.POST, "/chain/20", "{}", json) }, "200")
        same("body", server.last("/chain/0").body, "{}")
    }
    case("the 21st redirect ends the call") { server ->
        same("result", outcome { send(server, PyreonHttpMethod.POST, "/chain/21", "{}", json) }, "failed")
        same("requests to the last address", server.count("/chain/0"), 0)
    }
    case("303 after a POST is followed with a GET without a body") { server ->
        same("result", outcome { send(server, PyreonHttpMethod.POST, "/to/303?/target", "{}", json) }, "200")
        same("method", server.last("/target").method, "GET")
        same("body", server.last("/target").body, "")
    }
}

private fun bytes() {
    case("the body and the Content-Type arrive as written") { server ->
        send(server, PyreonHttpMethod.POST, "/target", "{\"a\":\"ž\"}", json)
        same("body", server.last("/target").body, "{\"a\":\"ž\"}")
        same("content-type", server.last("/target").headers["content-type"], "application/json")
    }
    case("DELETE without a body has no Content-Length, as with fetch") { server ->
        send(server, PyreonHttpMethod.DELETE, "/target")
        same("content-length", server.last("/target").headers["content-length"], null)
        same("transfer-encoding", server.last("/target").headers["transfer-encoding"], null)
        same("content-type", server.last("/target").headers["content-type"], null)
    }
    case("POST without a body has Content-Length: 0, as with fetch") { server ->
        send(server, PyreonHttpMethod.POST, "/target")
        same("content-length", server.last("/target").headers["content-length"], "0")
    }
    case("another address of the host is tried while nothing was sent") { server ->
        // The server listens on 127.0.0.1 only; the runner starts Java with IPv6 first, so ::1 refuses the connection.
        val url = "http://localhost:${server.port}/target"
        PyreonHttpOkHttp.send(PyreonHttpRequest(PyreonHttpMethod.POST, url, json, "{}"))
        same("requests", server.count("/target"), 1)
    }
}

fun main() {
    arrivesOnce()
    redirects()
    bytes()
    if (failures.isNotEmpty()) {
        println("PyreonHttpOkHttp: ${failures.size} case(s) FAILED")
        kotlin.system.exitProcess(1)
    }
    println("PyreonHttpOkHttp: every case passed")
    // OkHttp's own threads are daemons or end by themselves; nothing here may keep the JVM open for a minute.
    kotlin.system.exitProcess(0)
}
