package com.pyreon.runtime

import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64

// Pyreon auth — native OIDC/PKCE core (Kotlin twin of PyreonOidc.swift and @pyreon/auth's web logic).
// JVM-only on purpose: no androidx, no org.json, so the same file compiles in the stub gate and on device.
// The pending flow is persisted through a PyreonSecureBackend (@pyreon/storage — Keystore on device) so it
// survives process death while the user is in the system browser.

public data class PyreonAuthFlow(
    val state: String,
    val nonce: String,
    val codeVerifier: String,
    val redirectUri: String,
    val issuer: String,
    val createdAtMs: Long,
)

/**
 * An auth failure. [code] is the stable cross-target string — the same codes the web `AuthError`
 * carries — and is what the reactive container exposes as `error`.
 */
public open class PyreonAuthError(public val code: String, message: String) : Exception("[Pyreon] auth: $message") {
    public companion object {
        /** Refresh failures that keep the session for a retry: the provider could not be reached or was unavailable. */
        public val TRANSIENT_REFRESH_CODES: Set<String> = setOf("network_error", "timeout", "provider_unavailable", "discovery_failed", "jwks_failed")
    }

    public object InsecureUrl : PyreonAuthError("insecure_url", "endpoint must be https")
    public object InvalidUrl : PyreonAuthError("invalid_url", "not a valid URL")
    public object FlowExpired : PyreonAuthError("flow_expired", "authorization attempt expired")
    public class ProviderError(public val error: String) : PyreonAuthError("provider_error", "provider returned \"$error\"")
    public object StateMismatch : PyreonAuthError("state_mismatch", "state mismatch")
    public object IssuerMismatch : PyreonAuthError("issuer_mismatch", "callback iss mismatch (mix-up)")
    public object IssuerMissing : PyreonAuthError("issuer_missing", "provider advertises iss but callback omitted it")
    public object MissingCode : PyreonAuthError("missing_code", "callback has no code")
    public object UnknownFlow : PyreonAuthError("unknown_flow", "no pending authorization for this state")
    public object InvalidRedirectUri : PyreonAuthError("invalid_redirect_uri", "the redirect URI cannot be matched safely — write the host in punycode, and use no percent-encoded dots, backslash, whitespace or other non-ASCII character before the query")
    public object RedirectShared : PyreonAuthError("redirect_shared", "another provider shares this redirect URI and this one does not send RFC 9207 iss — give each provider its own redirect URI")
    public object RedirectMismatch : PyreonAuthError("redirect_mismatch", "callback did not arrive at this sign-in's redirect URI (mix-up)")
}

/**
 * What a redirect URI is matched on — the same rule as the web `redirectTarget`, held to the shared
 * vectors in `native/tests/redirect-vectors.json`: `scheme host path`, scheme and host lowercased,
 * default ports (80 http, 443 https) dropped, the path as written (not percent-decoded), `/` for an
 * empty http(s) path, the scheme-specific part for an opaque URI; query and fragment ignored.
 */
public object PyreonRedirect {
    public fun target(url: String): String? {
        // Spellings the three parsers disagree on are refused everywhere (see the web rule).
        val head = url.substringBefore('?').substringBefore('#')
        if (head.contains('\\') || head.any { it.isWhitespace() } || head.contains("%2e", ignoreCase = true) ||
            head.any { it.code > 0x7f }
        ) {
            return null
        }
        val u = try {
            // Only the part that is matched: a query is free text (java.net.URI rejects a raw space there).
            java.net.URI(head)
        } catch (_: Exception) {
            return null
        }
        val scheme = u.scheme?.lowercase() ?: return null
        if (u.isOpaque) return "$scheme  ${u.rawSchemeSpecificPart.substringBefore('?')}"
        if ((u.rawAuthority ?: "").contains('%')) return null
        val h = u.host
        val host = if (h != null) {
            val p = u.port
            val defaultPort = (scheme == "http" && p == 80) || (scheme == "https" && p == 443)
            h.lowercase() + if (p >= 0 && !defaultPort) ":$p" else ""
        } else {
            (u.rawAuthority ?: "").lowercase()
        }
        val raw = (u.rawPath ?: "").let { if (it.startsWith("/")) removeDotSegments(it) else it }
        val path = if (raw.isEmpty() && (scheme == "http" || scheme == "https")) "/" else raw
        return "$scheme $host $path"
    }

    /**
     * Whether [redirect] answers the browser request [requestUrl] that was sent to come back at
     * [redirectUri]: it arrived at the same target and, when the request carried a `state`, it
     * carries the same one (the first value, as everywhere). The Android redirect activity is
     * exported — any installed app can start it with any data — so it forwards only a redirect that
     * passes this; anything else is dropped without cancelling the sign-in in flight. A provider
     * error sent WITHOUT the state is dropped too: the user's return to the app then reports
     * `cancelled`.
     */
    public fun answers(redirect: String?, requestUrl: String, redirectUri: String): Boolean {
        if (redirect == null) return false
        val target = target(redirect) ?: return false
        if (target != target(redirectUri)) return false
        val want = PyreonCallbackQuery.parse(requestUrl)["state"] ?: return true
        val got = PyreonCallbackQuery.parse(redirect)["state"] ?: return false
        return PyreonPKCE.constantTimeEqual(got, want)
    }

    /** RFC 3986 §5.2.4 for an absolute path, as the web URL parser applies it. */
    internal fun removeDotSegments(path: String): String {
        val out = ArrayList<String>()
        val segs = path.substring(1).split("/")
        for ((i, seg) in segs.withIndex()) {
            val last = i == segs.size - 1
            when (seg) {
                "." -> if (last) out.add("")
                ".." -> {
                    if (out.isNotEmpty()) out.removeAt(out.size - 1)
                    if (last) out.add("")
                }
                else -> out.add(seg)
            }
        }
        return "/" + out.joinToString("/")
    }
}

/**
 * Which issuers have a live `PyreonOidcAuth` on which redirect target — process-wide, the same rule
 * as the web `claimRedirect` (RFC 9700 §4.4 mix-up). A target is SHARED while two or more issuers
 * hold it; on a shared target a provider must send RFC 9207 `iss` (sign-in refuses one that does not
 * advertise it, `redirect_shared`) and every callback must carry `iss` (`issuer_missing`). Native
 * apps nearly always share one scheme, so give each provider its own path: `com.example.app:/oauth/google`.
 */
public object PyreonRedirectClaims {
    private class Claim(var count: Int, var iss: Boolean?)
    private val claims = HashMap<String, HashMap<String, Claim>>()

    /** A token for this target that holds no claim yet: [PyreonRedirectToken.reclaimIfReleased] takes it. */
    public fun unclaimed(redirectUri: String, issuer: String): PyreonRedirectToken =
        PyreonRedirectToken(PyreonRedirect.target(redirectUri) ?: redirectUri, issuer.removeSuffix("/"), released = true)

    /** Register one instance; the returned token releases it (idempotent). */
    public fun claim(redirectUri: String, issuer: String): PyreonRedirectToken {
        val target = PyreonRedirect.target(redirectUri) ?: redirectUri
        val name = issuer.removeSuffix("/")
        add(target, name)
        return PyreonRedirectToken(target, name)
    }

    internal fun add(target: String, issuer: String): Unit = synchronized(this) {
        claims.getOrPut(target) { HashMap() }.getOrPut(issuer) { Claim(0, null) }.count++
    }

    internal fun release(target: String, issuer: String): Unit = synchronized(this) {
        val byIssuer = claims[target] ?: return
        val c = byIssuer[issuer] ?: return
        c.count--
        if (c.count <= 0) byIssuer.remove(issuer)
        if (byIssuer.isEmpty()) claims.remove(target)
    }

    internal fun isShared(target: String): Boolean = synchronized(this) { (claims[target]?.size ?: 0) > 1 }

    /** Record whether the provider sends `iss`; false when that is not allowed (shared target, no `iss`). */
    internal fun advertise(target: String, issuer: String, iss: Boolean): Boolean = synchronized(this) {
        claims[target]?.get(issuer)?.iss = iss
        iss || (claims[target]?.size ?: 0) < 2
    }

    /** Forget every claim (tests). */
    public fun reset(): Unit = synchronized(this) { claims.clear() }
}

/** One instance's claim on its redirect target. */
public class PyreonRedirectToken internal constructor(
    public val target: String,
    private val issuer: String,
    released: Boolean = false,
) {
    private val released = java.util.concurrent.atomic.AtomicBoolean(released)
    public val isShared: Boolean get() = PyreonRedirectClaims.isShared(target)
    public fun advertise(iss: Boolean): Boolean = PyreonRedirectClaims.advertise(target, issuer, iss)
    public fun release() {
        if (released.compareAndSet(false, true)) PyreonRedirectClaims.release(target, issuer)
    }

    /** Register again after [release] (a disposed instance that signs in again). */
    public fun reclaimIfReleased() {
        if (released.compareAndSet(true, false)) PyreonRedirectClaims.add(target, issuer)
    }
}

/**
 * The query of a callback URL, read by the web rule (`new URL(url).searchParams.get(name)`), held to
 * the shared vectors in `native/tests/callback-vectors.json`: the part between the first `?` and the
 * first `#`, split on `&`, `+` read as a space, percent-decoded, and the FIRST value of a repeated
 * name wins — on every target, so a callback that repeats `code` or `state` means the same thing
 * on the web, iOS and Android. Decoding is URLSearchParams': a `%` not followed by two hex digits
 * stays literal, and bytes that are not UTF-8 become U+FFFD — a stray bad escape in one parameter
 * never empties the whole query.
 */
public object PyreonCallbackQuery {
    public fun parse(url: String): Map<String, String> {
        val head = url.substringBefore('#')
        val q = head.indexOf('?')
        if (q < 0) return emptyMap()
        val out = LinkedHashMap<String, String>()
        for (part in head.substring(q + 1).split('&')) {
            if (part.isEmpty()) continue
            val i = part.indexOf('=')
            val k = decode(if (i < 0) part else part.substring(0, i))
            val v = if (i < 0) "" else decode(part.substring(i + 1))
            out.putIfAbsent(k, v)
        }
        return out
    }

    /** application/x-www-form-urlencoded percent-decoding, as the WHATWG URL standard defines it. */
    internal fun decode(s: String): String {
        val bytes = s.replace('+', ' ').toByteArray(Charsets.UTF_8)
        val out = java.io.ByteArrayOutputStream(bytes.size)
        var i = 0
        while (i < bytes.size) {
            val b = bytes[i]
            if (b == '%'.code.toByte() && i + 2 < bytes.size && hex(bytes[i + 1]) >= 0 && hex(bytes[i + 2]) >= 0) {
                out.write(hex(bytes[i + 1]) * 16 + hex(bytes[i + 2]))
                i += 3
            } else {
                out.write(b.toInt())
                i++
            }
        }
        // The JVM decoder replaces malformed input with U+FFFD, as the web does.
        return String(out.toByteArray(), Charsets.UTF_8)
    }

    private fun hex(b: Byte): Int = when (val c = b.toInt().toChar()) {
        in '0'..'9' -> c - '0'
        in 'a'..'f' -> c - 'a' + 10
        in 'A'..'F' -> c - 'A' + 10
        else -> -1
    }
}

/** The https rule every endpoint follows, shared with the web `assertHttps`. */
public object PyreonAuthUrl {
    private val LOOPBACK = setOf("localhost", "127.0.0.1", "[::1]", "::1")

    /** https, or http on a loopback host (local development). Returns the parsed URI. */
    public fun assertHttps(url: String): java.net.URI {
        val u = try { java.net.URI(url) } catch (_: java.net.URISyntaxException) { throw PyreonAuthError.InvalidUrl }
        val scheme = u.scheme?.lowercase() ?: throw PyreonAuthError.InvalidUrl
        if (u.host.isNullOrEmpty()) throw PyreonAuthError.InvalidUrl
        if (scheme == "https" || (scheme == "http" && u.host.lowercase() in LOOPBACK)) return u
        throw PyreonAuthError.InsecureUrl
    }

    /** Authorization-request parameters the flow owns; `authorizationParams` may not set them. */
    public val RESERVED_PARAMS: Set<String> = setOf(
        "response_type", "response_mode", "client_id", "redirect_uri", "scope", "state", "nonce", "code_challenge", "code_challenge_method",
    )
}

public object PyreonPKCE {
    private val rng = SecureRandom()

    /** base64url without padding (RFC 4648 section 5). */
    public fun base64url(bytes: ByteArray): String =
        Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)

    public fun randomToken(bytes: Int = 32): String {
        val b = ByteArray(bytes)
        rng.nextBytes(b)
        return base64url(b)
    }

    public fun challengeS256(verifier: String): String =
        base64url(MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray(Charsets.UTF_8)))

    /** Length-leaking-only comparison of two tokens we generated. */
    public fun constantTimeEqual(a: String, b: String): Boolean =
        MessageDigest.isEqual(a.toByteArray(Charsets.UTF_8), b.toByteArray(Charsets.UTF_8))
}

public class PyreonAuthCore(private val backend: PyreonSecureBackend) {
    public companion object {
        public const val FLOW_TTL_MS: Long = 10 * 60 * 1000
        /** Upper bound on pending flows kept in the backend at once. */
        public const val MAX_PENDING_FLOWS: Int = 16
        private const val INDEX_KEY = "pyreon.auth.flows"
        /**
         * Held around every read and write of the flows and their index: containers over one store run on
         * several threads. Taken inside a session lock, never around one: only the store is called under it.
         */
        private val FLOWS = Any()
        private fun key(state: String) = "pyreon.auth.flow.$state"
        private fun enc(s: String) = PyreonPKCE.base64url(s.toByteArray(Charsets.UTF_8))
        private fun dec(s: String) = String(Base64.getUrlDecoder().decode(s), Charsets.UTF_8)
    }

    private fun serialize(f: PyreonAuthFlow): String =
        listOf(f.state, f.nonce, f.codeVerifier, f.redirectUri, f.issuer, f.createdAtMs.toString())
            .joinToString(".") { enc(it) }

    private fun deserialize(s: String): PyreonAuthFlow? = try {
        val p = s.split(".").map { dec(it) }
        if (p.size != 6) null else PyreonAuthFlow(p[0], p[1], p[2], p[3], p[4], p[5].toLong())
    } catch (e: IllegalArgumentException) {
        null
    }

    // The backend is persistent (Keystore), and a sign-in the user abandons in the
    // system browser is never completed — without an index its flow would stay
    // stored forever. The index (state -> createdAtMs) lets `begin` sweep expired
    // flows and cap how many are kept. States are base64url, so ':' and ',' are safe
    // separators.
    private fun readIndex(): MutableMap<String, Long> {
        val raw = backend.read(INDEX_KEY) ?: return mutableMapOf()
        val m = mutableMapOf<String, Long>()
        for (e in raw.split(",")) {
            val i = e.indexOf(':')
            if (i <= 0) continue
            e.substring(i + 1).toLongOrNull()?.let { m[e.substring(0, i)] = it }
        }
        return m
    }

    private fun writeIndex(m: Map<String, Long>) {
        if (m.isEmpty()) backend.remove(INDEX_KEY)
        else backend.write(INDEX_KEY, m.entries.joinToString(",") { "${it.key}:${it.value}" })
    }

    private fun save(flow: PyreonAuthFlow) {
        backend.write(key(flow.state), serialize(flow))
        val index = readIndex()
        index[flow.state] = flow.createdAtMs
        writeIndex(index)
    }

    private fun remove(state: String) {
        backend.remove(key(state))
        val index = readIndex()
        if (index.remove(state) != null) writeIndex(index)
    }

    /** Remove expired flows, and the oldest ones while there is no room for another. */
    private fun sweep(nowMs: Long) {
        val index = readIndex()
        index.entries.removeAll { (s, t) ->
            val expired = nowMs - t > FLOW_TTL_MS
            if (expired) backend.remove(key(s))
            expired
        }
        while (index.size >= MAX_PENDING_FLOWS) {
            val oldest = index.minByOrNull { it.value }!!.key
            backend.remove(key(oldest))
            index.remove(oldest)
        }
        writeIndex(index)
    }

    /** Build the authorization URL and persist the pending flow. */
    public fun begin(
        authorizationEndpoint: String,
        issuer: String,
        clientId: String,
        redirectUri: String,
        scope: String = "openid profile email",
        nowMs: Long = System.currentTimeMillis(),
        authorizationParams: Map<String, String> = emptyMap(),
    ): String {
        PyreonAuthUrl.assertHttps(authorizationEndpoint)
        for (k in authorizationParams.keys) {
            if (k in PyreonAuthUrl.RESERVED_PARAMS) {
                throw PyreonAuthError("reserved_param", "authorizationParams cannot set \"$k\" — it is managed by the flow")
            }
        }
        val flow = PyreonAuthFlow(
            PyreonPKCE.randomToken(), PyreonPKCE.randomToken(), PyreonPKCE.randomToken(),
            redirectUri, issuer, nowMs,
        )
        synchronized(FLOWS) {
            sweep(nowMs)
            save(flow)
        }
        fun e(s: String) = URLEncoder.encode(s, "UTF-8")
        val params = listOf(
            "response_type" to "code", "client_id" to clientId, "redirect_uri" to redirectUri,
            "scope" to scope, "state" to flow.state, "nonce" to flow.nonce,
            "code_challenge" to PyreonPKCE.challengeS256(flow.codeVerifier), "code_challenge_method" to "S256",
        ).plus(authorizationParams.toList()).joinToString("&") { "${e(it.first)}=${e(it.second)}" }
        val sep = if (authorizationEndpoint.contains("?")) "&" else "?"
        return "$authorizationEndpoint$sep$params"
    }

    /**
     * Take the pending flow that [callbackUrl] answers, in one step: one delivery of the URL gets it and
     * the next finds none. A URL that answers no pending sign-in of [issuer] throws and leaves the store
     * as it is.
     */
    internal fun take(callbackUrl: String, issuer: String, nowMs: Long = System.currentTimeMillis()): PyreonAuthFlow = synchronized(FLOWS) {
        val state = PyreonCallbackQuery.parse(callbackUrl)["state"] ?: ""
        val flow = backend.read(key(state))?.let { deserialize(it) } ?: throw PyreonAuthError.UnknownFlow
        requireAnswer(flow, callbackUrl, isSameIssuer(flow.issuer, issuer), nowMs)
        remove(state)
        flow
    }

    /** Discovery may name the issuer without the final slash the app configured. */
    private fun isSameIssuer(a: String, b: String) = a.removeSuffix("/") == b.removeSuffix("/")

    /**
     * Remove the pending flows [take] would give an instance of [issuer] at [redirectUri]. A sign-out ends
     * them: whatever the provider still answers then finds none, in this launch of the app and in the next.
     */
    internal fun drop(issuer: String, redirectUri: String): Unit = synchronized(FLOWS) {
        val target = PyreonRedirect.target(redirectUri)
        for (state in readIndex().keys) {
            val flow = backend.read(key(state))?.let { deserialize(it) } ?: continue
            if (isSameIssuer(flow.issuer, issuer) && PyreonRedirect.target(flow.redirectUri) == target) remove(state)
        }
    }

    /** Put a taken flow back: its code was not used, so the callback can be delivered again. */
    internal fun restore(flow: PyreonAuthFlow): Unit = synchronized(FLOWS) { save(flow) }

    /** Validate the redirect. The flow is read-and-deleted: a callback URL can never be replayed. */
    public fun complete(
        callbackUrl: String,
        issuer: String,
        issuerParamSupported: Boolean = false,
        nowMs: Long = System.currentTimeMillis(),
    ): Pair<String, PyreonAuthFlow> {
        val state = PyreonCallbackQuery.parse(callbackUrl)["state"] ?: ""
        // Read-and-delete, including an entry that fails to decode.
        val raw = synchronized(FLOWS) { backend.read(key(state))?.also { remove(state) } }
        val flow = raw?.let { deserialize(it) } ?: throw PyreonAuthError.UnknownFlow
        return code(callbackUrl, flow, issuer, issuerParamSupported, nowMs) to flow
    }

    private fun requireAnswer(flow: PyreonAuthFlow, callbackUrl: String, sameIssuer: Boolean, nowMs: Long) {
        if (nowMs - flow.createdAtMs > FLOW_TTL_MS) throw PyreonAuthError.FlowExpired
        // A flow started for another provider must never reach this provider's token endpoint
        // (OAuth mix-up), whether or not the callback carries RFC 9207 `iss`.
        if (!sameIssuer) throw PyreonAuthError.IssuerMismatch
        // RFC 9700 §4.4: without `iss`, the redirect URI is what says which provider answered.
        val target = PyreonRedirect.target(callbackUrl)
        if (target == null || target != PyreonRedirect.target(flow.redirectUri)) throw PyreonAuthError.RedirectMismatch
    }

    /** The authorization code in [callbackUrl], which answers [flow] of the discovered [issuer]. */
    internal fun code(
        callbackUrl: String,
        flow: PyreonAuthFlow,
        issuer: String,
        issuerParamSupported: Boolean,
        nowMs: Long = System.currentTimeMillis(),
    ): String {
        requireAnswer(flow, callbackUrl, flow.issuer == issuer, nowMs)
        val q = PyreonCallbackQuery.parse(callbackUrl)
        q["error"]?.let { throw PyreonAuthError.ProviderError(it) }
        if (!PyreonPKCE.constantTimeEqual(q["state"] ?: "", flow.state)) throw PyreonAuthError.StateMismatch
        val iss = q["iss"]
        if (iss != null) {
            if (iss != issuer) throw PyreonAuthError.IssuerMismatch
        } else if (issuerParamSupported) {
            throw PyreonAuthError.IssuerMissing
        }
        val code = q["code"]
        if (code.isNullOrEmpty()) throw PyreonAuthError.MissingCode
        return code
    }
}
