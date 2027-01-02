// PyreonHttpOkHttp — the real Android edge for [PyreonHttp].
//
// `PyreonHttp.kt` shipped with request/response data classes, an executor
// INTERFACE, and a comment calling the real implementation "a Phase-2+
// Android-CI follow-up". Nothing ever implemented it, and — separately —
// nothing in the compiler lowered to it either, so the whole HTTP layer was
// unreachable on both targets: Swift had a live `URLSession` edge no emit
// called, Android had no edge at all. `useFetch` emitted a bare GET
// (`URL(url).readText()`), and an author writing `{ method: 'POST' }` got a
// silent GET with no diagnostic anywhere.
//
// ## Why a SEPARATE file (not an implementation inside PyreonHttp.kt)
//
// Same reason `PyreonWebSocketOkHttp` is separate from `PyreonWebSocket`: the
// core container is deliberately dependency-free ("Android-SDK-free +
// kotlinc-stub compatible") because every consumer compiles it via the srcDir
// include whether or not they make HTTP calls. This file is the only runtime
// source besides the websocket transport that imports okhttp3, so the
// dependency stays attributable to exactly one file per capability, and the
// per-service kotlinc verify compiles it against an okhttp3 stub set that
// mirrors the real surface EXACTLY (a superset stub masks — the 4x-documented
// stub-design rule), once per supported OkHttp shape.
//
// ## Supported OkHttp: 4.12 and 5.x
//
// This file ships as SOURCE and compiles against whatever OkHttp the app pins:
// create-multiplatform 0.52/0.53 scaffolded 4.12.0, 0.54+ pins 5.x. The one
// member that differs between them here is `Response.body` (nullable in 4.x,
// non-null in 5.x), read through `pyreonBodyText`, which compiles warning-free
// on both (verify-kotlin checks both shapes, #4946).
//
// ## Threading
//
// `send` BLOCKS (OkHttp's `Call.execute()`), which is why the emitted
// `useFetch` harness wraps it in `withContext(Dispatchers.IO)`. Unlike the
// websocket transport there is no main-thread hop here: nothing in this file
// touches Compose state — the caller resolves the container back on its own
// dispatcher once `send` returns.
//
// ## Client lifecycle
//
// One shared [OkHttpClient], lazily created, per OkHttp's own guidance
// (clients share a connection pool + dispatcher; per-call clients leak their
// executor). Deliberately NOT shared with the websocket file's client: that
// one is created lazily too, and coupling them would make an app that only
// makes HTTP calls allocate the websocket machinery and vice versa.
//
// ## Sent once
//
// A request that may change something (every method but GET) reaches the
// server ONCE. OkHttp alone would repeat it when a connection that was used
// before breaks, after a 408, and after a 503 with `Retry-After: 0`, and the
// server may have done the work already. An app that wants a repeat asks for it
// with `retry` of `@pyreon/http`. `PyreonBodySentOnce` holds the rule.
// `PyreonHttpOkHttpTest.kt` runs it against the real OkHttp 4.12 and 5.x.

package com.pyreon.runtime

import okhttp3.Interceptor
import okhttp3.MediaType
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.ResponseBody
import okio.BufferedSink

private val sharedHttpClient: OkHttpClient by lazy {
    OkHttpClient.Builder().addNetworkInterceptor(PyreonSendOnce).build()
}

/**
 * The body of a request that may change something. `isOneShot` is the question
 * OkHttp asks before it sends a request again, whatever the reason is: a broken
 * connection, a 408, a 503, a redirect. Trying another address while the
 * connection is being opened does not ask, because nothing was sent yet.
 *
 * The answer is "no, only once", except after the three statuses that say the
 * request was NOT handled here and where it belongs: 307 and 308 (the same
 * request to another URL, which `fetch` and `URLSession` follow with the body)
 * and 421 (the same request on a connection of its own). OkHttp's own rules
 * hold for these: 20 redirects at most, and no `Authorization` header to
 * another origin.
 *
 * [content] is null for a DELETE without a body: OkHttp only asks a request that
 * has one, so it gets this one, and [PyreonSendOnce] takes it off again.
 */
private class PyreonBodySentOnce(val content: RequestBody?) : RequestBody() {
    /** The status of the last answer; 0 from the moment the request goes out until one is there. */
    var answered: Int = 0

    override fun contentType(): MediaType? = content?.contentType()
    override fun contentLength(): Long = content?.contentLength() ?: 0L
    override fun isOneShot(): Boolean = answered != 307 && answered != 308 && answered != 421
    override fun writeTo(sink: BufferedSink) {
        content?.writeTo(sink)
    }
}

/**
 * Runs around each time a request goes over the network (a NETWORK interceptor),
 * after the connection is open and before the first byte is written, and keeps
 * [PyreonBodySentOnce.answered]. A DELETE without a body is written without one,
 * so it has no `Content-Length: 0`, as with `fetch`.
 */
private object PyreonSendOnce : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val body = request.body as? PyreonBodySentOnce ?: return chain.proceed(request)
        body.answered = 0
        val sent = if (body.content != null) {
            request
        } else {
            request.newBuilder().method(request.method, null).removeHeader("Content-Length").build()
        }
        val response = chain.proceed(sent)
        body.answered = response.code
        return response
    }
}

/**
 * OkHttp-backed [PyreonHttpExecutor].
 *
 * The generated `useFetch` / `useQuery` code passes it as
 * `PyreonHttp.send(request, fallback = PyreonHttpOkHttp)`, so requests work
 * with no setup; `PyreonHttp.install(...)` still overrides it.
 */
public object PyreonHttpOkHttp : PyreonHttpExecutor {
    /**
     * A STREAMED body. The bytes are copied from the file's source into OkHttp's
     * sink as the request is written, so a large upload is never held in
     * memory. The Content-Type is what `fetch` sends for the same body (the
     * file's type; `multipart/form-data` with the boundary) unless the caller
     * set one, which wins, as on the web. The length is exact when every part
     * knows its size, as a browser sends it; otherwise the body goes chunked.
     */
    private fun streamed(upload: PyreonHttpUpload, callerType: MediaType?): RequestBody = when (upload) {
        is PyreonHttpUpload.File -> {
            val file = upload.file
            object : RequestBody() {
                override fun contentType(): MediaType? = callerType ?: file.type.toMediaTypeOrNull()
                override fun contentLength(): Long = file.length ?: -1L
                override fun writeTo(sink: BufferedSink) {
                    file.open().use { it.copyTo(sink.outputStream(), 64 * 1024) }
                }
            }
        }
        is PyreonHttpUpload.Multipart -> {
            val boundary = PyreonMultipartBody.newBoundary()
            val form = upload.body
            object : RequestBody() {
                override fun contentType(): MediaType? =
                    callerType ?: "multipart/form-data; boundary=$boundary".toMediaTypeOrNull()
                override fun contentLength(): Long = form.contentLength(boundary) ?: -1L
                override fun writeTo(sink: BufferedSink) {
                    form.writeTo(sink.outputStream(), boundary)
                }
            }
        }
    }

    override fun send(request: PyreonHttpRequest): PyreonHttpResponse {
        val builder = Request.Builder().url(request.url)
        for ((key, value) in request.headers) builder.addHeader(key, value)

        // OkHttp REQUIRES a body for POST/PUT/PATCH and REJECTS one for GET —
        // passing the wrong shape throws `IllegalArgumentException` at build
        // time, not at the server, so the mapping has to be explicit. A verb
        // that must carry a body but was given none sends an empty one rather
        // than throwing: an empty POST is a legitimate request.
        val contentType = request.headers.entries
            .firstOrNull { it.key.equals("Content-Type", ignoreCase = true) }
            ?.value
            ?.toMediaTypeOrNull()
        // Bytes, not the String overload: `String.toRequestBody(type)` APPENDS
        // "; charset=utf-8" to a type that has none, so `application/json` went
        // out as `application/json; charset=utf-8` — not what the web sends, and
        // the fixture server reflected the difference. The caller's Content-Type
        // must reach the wire exactly as written.
        val upload = request.upload
        val body: RequestBody? = when {
            upload != null -> streamed(upload, contentType)
            request.method == PyreonHttpMethod.GET -> null
            request.method == PyreonHttpMethod.DELETE -> request.body?.toByteArray(Charsets.UTF_8)?.toRequestBody(contentType)
            else -> (request.body ?: "").toByteArray(Charsets.UTF_8).toRequestBody(contentType)
        }
        builder.method(
            request.method.verb,
            if (request.method == PyreonHttpMethod.GET) body else PyreonBodySentOnce(body),
        )

        val timeout = request.timeoutMs
        val client = if (timeout != null && timeout > 0) {
            // newBuilder() shares the pool and dispatcher; only this call gets the deadline. `timeoutMs` is the time
            // LEFT of the whole call's deadline (`PyreonHttpPipeline.run`), so this attempt ends at that deadline.
            sharedHttpClient.newBuilder().callTimeout(timeout, java.util.concurrent.TimeUnit.MILLISECONDS).build()
        } else {
            sharedHttpClient
        }
        client.newCall(builder.build()).execute().use { response ->
            val headers = LinkedHashMap<String, String>()
            for ((name, value) in response.headers) headers[name] = value
            return PyreonHttpResponse(
                status = response.code,
                headers = headers,
                body = pyreonBodyText(response),
            )
        }
    }
}

/**
 * The response body as text: `string()` consumes the stream exactly once
 * (reading it twice returns empty), which is why it is captured eagerly. The
 * explicitly nullable local is what compiles WITHOUT a warning on both OkHttp
 * majors: 4.x declares `body` nullable (a bare `.string()` does not compile),
 * 5.x non-null (a `?.` directly on it is an "unnecessary safe call" warning in
 * every app). Empty when there is no body.
 */
private fun pyreonBodyText(response: Response): String {
    val body: ResponseBody? = response.body
    return body?.string() ?: ""
}
