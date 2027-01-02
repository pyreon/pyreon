// End-to-end checks for PyreonOidcAuth against an in-process provider — Kotlin twin of
// PyreonOidcFlowTests.swift. The real core, client, key cache and verifier run; only the
// network and the browser are faked. The fake provider enforces PKCE S256 on the code
// exchange, binds the nonce to the code, and signs real ES256 ID tokens.

package com.pyreon.runtime

import java.net.URI
import java.net.URLDecoder
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.Signature
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.util.concurrent.CountDownLatch
import java.util.concurrent.CyclicBarrier
import java.util.concurrent.Executor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

private const val ISS = "https://idp.example"

private fun query(s: String): Map<String, String> = s.split("&").filter { it.contains("=") }.associate {
    val i = it.indexOf('=')
    URLDecoder.decode(it.substring(0, i), "UTF-8") to URLDecoder.decode(it.substring(i + 1), "UTF-8")
}

private fun b64(b: ByteArray) = PyreonPKCE.base64url(b)

/** Fixed-width big-endian encoding of a coordinate / signature half. */
private fun fixed(v: java.math.BigInteger): ByteArray {
    val raw = v.toByteArray().dropWhile { it == 0.toByte() }.toByteArray()
    return ByteArray(32 - raw.size) + raw
}

/** JDK DER ECDSA signature → JOSE raw r||s. */
private fun derToRaw(der: ByteArray): ByteArray {
    var o = 2
    fun int(): java.math.BigInteger {
        val len = der[o + 1].toInt()
        val v = java.math.BigInteger(1, der.copyOfRange(o + 2, o + 2 + len))
        o += 2 + len
        return v
    }
    val r = int()
    val s = int()
    return fixed(r) + fixed(s)
}

class FakeProvider : PyreonAuthTransport {
    var keys: KeyPair = newKey()
    var kid = "k1"
    var subject = "user-1"
    var nonceOverride: String? = null
    /** Answer the code exchange WITHOUT an ID token (a client not registered for OpenID Connect). */
    var omitIdToken = false
    /** Answer refreshes WITHOUT an ID token (allowed: OIDC Core §12.2). */
    var omitRefreshIdToken = false
    /** Publish jwks_uri in discovery (OIDC Discovery §3 requires it). */
    var advertiseJwks = true
    var advertiseIss = false
    /** Issue fresh refresh AND access tokens per sign-in (`rt-cN` / `at-cN`), as a real provider does. */
    var uniqueTokens = false
    private var codeCount = 0
    var rotateRefresh = false
    var refreshStatus = 200
    @Volatile var refreshDelayMs = 0L
    var jwksStatus = 200
    var discoveryStatus = 200
    /** Runs while a discovery request is in flight; the request answers with the status from before. */
    var duringDiscovery: (() -> Unit)? = null
    /** Advertise an RFC 7009 revocation_endpoint answering with this status. */
    var revocationStatus: Int? = null
    val revoked = ArrayList<Map<String, String>>()
    /** Runs while a token request is in flight, with its grant type (a sign-out racing it). */
    var duringToken: ((String) -> Unit)? = null
    val presentedRefreshTokens = ArrayList<String>()
    var jwksFetches = 0
    val requests = ArrayList<String>()
    private val codes = HashMap<String, Pair<String, String>>()
    private var refreshCount = 0

    companion object {
        fun newKey(): KeyPair = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
    }

    private fun ok(o: Any?) = PyreonAuthResponse(200, PyreonAuthJson.stringify(o))

    override fun send(request: PyreonAuthRequest): PyreonAuthResponse {
        requests.add(request.url)
        val url = request.url
        if (url.endsWith("/.well-known/openid-configuration")) {
            val status = discoveryStatus
            duringDiscovery?.let { duringDiscovery = null; it() }
            if (status != 200) return PyreonAuthResponse(status)
            val m = linkedMapOf<String, Any?>("issuer" to ISS, "authorization_endpoint" to "$ISS/auth", "token_endpoint" to "$ISS/token",
                "end_session_endpoint" to "$ISS/logout")
            if (advertiseJwks) m["jwks_uri"] = "$ISS/jwks"
            if (advertiseIss) m["authorization_response_iss_parameter_supported"] = true
            if (revocationStatus != null) m["revocation_endpoint"] = "$ISS/revoke"
            return ok(m)
        }
        if (url.endsWith("/revoke")) {
            revoked.add(query(request.body ?: ""))
            return PyreonAuthResponse(revocationStatus ?: 404)
        }
        if (url.endsWith("/jwks")) {
            if (jwksStatus != 200) return PyreonAuthResponse(jwksStatus)
            jwksFetches++
            val w = (keys.public as ECPublicKey).w
            return ok(mapOf("keys" to listOf(mapOf("kty" to "EC", "crv" to "P-256", "kid" to kid, "alg" to "ES256", "use" to "sig",
                "x" to b64(fixed(w.affineX)), "y" to b64(fixed(w.affineY))))))
        }
        val form = query(request.body ?: "")
        form["grant_type"]?.let { g -> duringToken?.let { duringToken = null; it(g) } }
        if (form["grant_type"] == "authorization_code") {
            val grant = codes.remove(form["code"])
            if (grant == null || PyreonPKCE.challengeS256(form["code_verifier"] ?: "") != grant.first) {
                return PyreonAuthResponse(400, """{"error":"invalid_grant"}""")
            }
            val n = if (uniqueTokens) "c${++codeCount}" else "0"
            val t = linkedMapOf<String, Any?>("access_token" to "at-$n", "token_type" to "Bearer", "expires_in" to 3600.0, "refresh_token" to "rt-$n")
            if (!omitIdToken) t["id_token"] = idToken(nonceOverride ?: grant.second)
            return ok(t)
        }
        if (form["grant_type"] == "refresh_token") {
            presentedRefreshTokens.add(form["refresh_token"] ?: "")
            if (refreshStatus != 200) return PyreonAuthResponse(refreshStatus)
            if (refreshDelayMs > 0) Thread.sleep(refreshDelayMs)
            refreshCount++
            val t = linkedMapOf<String, Any?>("access_token" to "at-$refreshCount", "token_type" to "Bearer", "expires_in" to 3600.0)
            if (!omitRefreshIdToken) t["id_token"] = idToken(null)
            if (rotateRefresh) t["refresh_token"] = "rt-$refreshCount"
            return ok(t)
        }
        return PyreonAuthResponse(404)
    }

    /** The provider side of the redirect: record the PKCE challenge + nonce, issue a code. */
    fun authorize(url: String): String {
        val q = query(URI(url).rawQuery)
        val code = PyreonPKCE.randomToken(8)
        codes[code] = (q["code_challenge"] ?: "") to (q["nonce"] ?: "")
        return "${q["redirect_uri"]}?code=$code&state=${q["state"]}&iss=$ISS"
    }

    fun idToken(nonce: String?): String {
        val now = System.currentTimeMillis() / 1000
        val claims = linkedMapOf<String, Any?>("iss" to ISS, "aud" to "app", "sub" to subject, "email" to "a@example.com",
            "iat" to now.toDouble(), "exp" to (now + 300).toDouble())
        if (nonce != null) claims["nonce"] = nonce
        val h = b64(PyreonAuthJson.stringify(mapOf("alg" to "ES256", "kid" to kid)).toByteArray())
        val p = b64(PyreonAuthJson.stringify(claims).toByteArray())
        val der = Signature.getInstance("SHA256withECDSA").run {
            initSign(keys.private)
            update("$h.$p".toByteArray())
            sign()
        }
        return "$h.$p.${b64(derToRaw(der))}"
    }
}

class FakeBrowser(private val provider: FakeProvider) : PyreonAuthBrowser {
    val opened = ArrayList<String>()
    var cancel = false
    var beforeReturn: (() -> Unit)? = null
    /** Rewrite the callback (e.g. drop `iss`, as a provider that does not send it would). */
    var rewrite: ((String) -> String)? = null

    override fun authorize(url: String, redirectUri: String): String {
        opened.add(url)
        if (cancel) throw PyreonAuthCancelled()
        beforeReturn?.invoke()
        if (URI(url).path == "/logout") return redirectUri
        val back = provider.authorize(url)
        return rewrite?.invoke(back) ?: back
    }
}

/** A store with a [location]: two of these over one map are one persisted store, as two Keystore backends with one alias are. */
class LocatedStore(override val location: String, private val entries: HashMap<String, String>) : PyreonSecureBackend {
    override fun write(key: String, value: String): Boolean { entries[key] = value; return true }
    override fun read(key: String): String? = entries[key]
    override fun remove(key: String): Boolean = entries.remove(key) != null
}

private const val FLOWS_KEY = "pyreon.auth.flows"

/** The sign-ins still at the provider. */
private fun flows(s: MemStore) = s.entries[FLOWS_KEY]?.split(",")?.size ?: 0

class MemStore : PyreonSecureBackend {
    val entries = HashMap<String, String>()
    /** Refuse every SESSION write (as a Keystore that cannot encrypt would): what an instance holds then differs from the store. */
    var failSessionWrites = false
    /** Runs inside a write (before it lands), on the writing thread — to pause it. */
    @Volatile var duringWrite: ((String) -> Unit)? = null
    /** The same for a read: after the value was read, before it is returned. */
    @Volatile var afterRead: ((String) -> Unit)? = null
    override fun write(key: String, value: String): Boolean {
        duringWrite?.invoke(key)
        if (failSessionWrites && key.startsWith("pyreon.auth.session.")) return false
        synchronized(entries) { entries[key] = value }
        return true
    }
    override fun read(key: String): String? = synchronized(entries) { entries[key] }.also { afterRead?.invoke(key) }
    override fun remove(key: String): Boolean = synchronized(entries) { entries.remove(key) != null }
}

private val INLINE = Executor { it.run() }

private fun make(p: FakeProvider, s: PyreonSecureBackend, b: FakeBrowser) = PyreonOidcAuth(
    issuer = ISS, clientId = "app", redirectUri = "com.example.app:/oauth", postLogoutRedirectUri = "com.example.app:/bye",
    store = s, browser = b, transport = p, executor = INLINE,
)

fun testSignInRehydrateRefresh() {
    val p = FakeProvider()
    val store = MemStore()
    val b = FakeBrowser(p)
    val auth = make(p, store, b)
    check(auth.status.value == PyreonOidcStatus.SIGNED_OUT) { "starts signed out" }
    auth.signIn()
    check(auth.error.value == null) { "sign-in error: ${auth.error.value}" }
    check(auth.status.value == PyreonOidcStatus.SIGNED_IN && auth.isAuthenticated) { "signed in" }
    check(auth.subject.value == "user-1" && auth.claim("email") == "a@example.com") { "verified claims" }
    check(auth.accessToken.value == "at-0") { "access token" }
    check((auth.expiresAt.value ?: 0.0) > System.currentTimeMillis()) { "expiresAt in ms" }
    check(auth.status.value.toString() == "signedIn") { "status renders camelCase" }
    check(store.entries["pyreon.auth.session.app|https://idp.example"] != null) { "session persisted" }
    check(flows(store) == 0) { "pending flow consumed" }

    // Rehydrate: a relaunch is signed in from the store, with no network at all.
    val before = p.requests.size
    val relaunched = make(p, store, b)
    check(relaunched.status.value == PyreonOidcStatus.SIGNED_IN && relaunched.subject.value == "user-1") { "rehydrated" }
    check(relaunched.claim("email") == "a@example.com" && relaunched.accessToken.value == "at-0") { "rehydrated tokens" }
    check(p.requests.size == before) { "rehydration makes no request" }

    auth.refresh()
    check(auth.status.value == PyreonOidcStatus.SIGNED_IN && auth.accessToken.value == "at-1") { "refreshed: ${auth.error.value}" }
    p.rotateRefresh = true
    auth.refresh()
    auth.refresh()
    check(auth.error.value == null && auth.accessToken.value == "at-3") { "rotated refresh used: ${auth.error.value}" }

    p.subject = "mallory"
    auth.refresh()
    check(auth.status.value == PyreonOidcStatus.ERROR && auth.error.value == "subject_changed") { "subject_changed: ${auth.error.value}" }
    check(auth.accessToken.value == null && auth.subject.value == null) { "session cleared" }
    check(store.entries["pyreon.auth.session.app|https://idp.example"] == null) { "persisted session removed" }
}

fun testFailures() {
    val fresh = make(FakeProvider(), MemStore(), FakeBrowser(FakeProvider()))
    fresh.refresh()
    check(fresh.error.value == "no_refresh_token") { "no_refresh_token" }

    val refused = FakeProvider()
    val r = make(refused, MemStore(), FakeBrowser(refused))
    r.signIn()
    refused.refreshStatus = 400
    r.refresh()
    check(r.error.value == "token_exchange_failed" && r.status.value == PyreonOidcStatus.ERROR) { "refused refresh" }

    val wrong = FakeProvider().apply { nonceOverride = "someone-else" }
    val ws = MemStore()
    val w = make(wrong, ws, FakeBrowser(wrong))
    w.signIn()
    check(w.status.value == PyreonOidcStatus.ERROR && w.error.value == "bad_nonce") { "bad_nonce: ${w.error.value}" }
    check(ws.entries["pyreon.auth.session.app|https://idp.example"] == null && w.accessToken.value == null) { "nothing stored on failure" }

    // A transport failure is network_error — the code the web and iOS report too.
    val down = PyreonOidcAuth(
        issuer = ISS, clientId = "app", redirectUri = "com.example.app:/oauth", store = MemStore(),
        browser = FakeBrowser(FakeProvider()), transport = { throw java.io.IOException("no route to host") }, executor = INLINE,
    )
    down.signIn()
    check(down.status.value == PyreonOidcStatus.ERROR && down.error.value == "network_error") { "network_error: ${down.error.value}" }

    // An openid sign-in whose token response carries no ID token never signs in (OIDC Core §3.1.3.3).
    val bare = FakeProvider().apply { omitIdToken = true }
    val bs = MemStore()
    val noId = make(bare, bs, FakeBrowser(bare))
    noId.signIn()
    check(noId.status.value == PyreonOidcStatus.ERROR && noId.error.value == "missing_id_token") { "missing_id_token: ${noId.error.value}" }
    check(bs.entries["pyreon.auth.session.app|https://idp.example"] == null && noId.accessToken.value == null) { "nothing stored without an ID token" }
    // Without openid in the scope it is plain OAuth 2.0: signed in with no identity, and a refresh cannot add one.
    val oauth = PyreonOidcAuth(
        issuer = ISS, clientId = "app", redirectUri = "com.example.app:/oauth", scope = "profile", store = MemStore(),
        browser = FakeBrowser(bare), transport = bare, executor = INLINE,
    )
    oauth.signIn()
    check(oauth.status.value == PyreonOidcStatus.SIGNED_IN && oauth.subject.value == null) { "plain OAuth 2.0 sign-in: ${oauth.error.value}" }
    oauth.refresh()
    check(oauth.error.value == "subject_changed" && oauth.accessToken.value == null) { "a refresh cannot introduce an identity: ${oauth.error.value}" }

    // A request past the transport's timeout is `timeout` — the code the web and iOS report too.
    val slow = PyreonOidcAuth(
        issuer = ISS, clientId = "app", redirectUri = "com.example.app:/oauth", store = MemStore(),
        browser = FakeBrowser(FakeProvider()), transport = { throw java.net.SocketTimeoutException("read timed out") }, executor = INLINE,
    )
    slow.signIn()
    check(slow.status.value == PyreonOidcStatus.ERROR && slow.error.value == "timeout") { "timeout: ${slow.error.value}" }

    val cp = FakeProvider()
    val cb = FakeBrowser(cp).apply { cancel = true }
    val c = make(cp, MemStore(), cb)
    c.signIn()
    check(c.status.value == PyreonOidcStatus.SIGNED_OUT && c.error.value == "cancelled") { "cancelled: ${c.status.value} ${c.error.value}" }
}

fun testLateResultAndLogout() {
    val lp = FakeProvider()
    val lb = FakeBrowser(lp)
    val ls = MemStore()
    val late = make(lp, ls, lb)
    lb.beforeReturn = { late.signOut() }
    late.signIn()
    check(late.status.value == PyreonOidcStatus.SIGNED_OUT && late.accessToken.value == null) { "late result discarded: ${late.status.value}" }
    check(ls.entries["pyreon.auth.session.app|https://idp.example"] == null) { "late result not persisted" }
    check(lp.requests.none { it.endsWith("/token") }) { "no token exchange after signOut" }

    val op = FakeProvider()
    val ob = FakeBrowser(op)
    val o = make(op, MemStore(), ob)
    o.signIn()
    o.signOut(endProviderSession = true)
    val logout = URI(ob.opened.last())
    check(logout.path == "/logout") { "provider logout opened" }
    val q = query(logout.rawQuery)
    check((q["id_token_hint"] ?: "").split(".").size == 3) { "id_token_hint sent" }
    check(q["post_logout_redirect_uri"] == "com.example.app:/bye" && q["client_id"] == "app") { "logout params" }
    check(o.status.value == PyreonOidcStatus.SIGNED_OUT && o.accessToken.value == null) { "signed out locally" }

    // After a relaunch the session is restored without discovery; provider logout still happens.
    val rp = FakeProvider()
    val rb = FakeBrowser(rp)
    val rs = MemStore()
    make(rp, rs, rb).signIn()
    val restored = make(rp, rs, rb)
    val openedBefore = rb.opened.size
    restored.signOut(endProviderSession = true)
    check(rb.opened.size == openedBefore + 1 && URI(rb.opened.last()).path == "/logout") { "provider logout opened after a relaunch" }
}

fun testRehydrationGuards() {
    val b = FakeBrowser(FakeProvider())
    val es = MemStore()
    es.entries["pyreon.auth.session.app|https://idp.example"] = """{"issuer":"https://idp.example","accessToken":"x","expiresAt":1,"claims":{"sub":"u"}}"""
    val expired = make(FakeProvider(), es, b)
    check(expired.status.value == PyreonOidcStatus.SIGNED_OUT && es.entries.isEmpty()) { "expired session dropped" }
    es.entries["pyreon.auth.session.app|https://idp.example"] = """{"issuer":"https://evil.example","accessToken":"x","claims":{"sub":"u"}}"""
    val foreign = make(FakeProvider(), es, b)
    check(foreign.status.value == PyreonOidcStatus.SIGNED_OUT && es.entries.isEmpty()) { "foreign-issuer session dropped" }
}

fun testConcurrentRefreshSharesOneRequest() {
    val p = FakeProvider()
    p.rotateRefresh = true
    p.refreshDelayMs = 300
    val auth = make(p, MemStore(), FakeBrowser(p))
    auth.signIn()
    val before = p.requests.count { it.endsWith("/token") }
    val threads = List(3) { Thread { auth.refreshNow() } }
    threads.forEach { it.start() }
    threads.forEach { it.join() }
    check(p.requests.count { it.endsWith("/token") } == before + 1) { "concurrent refreshes share one request" }
    check(auth.status.value == PyreonOidcStatus.SIGNED_IN && auth.accessToken.value == "at-1") { "refreshed once: ${auth.error.value}" }
}

fun testSessionKeyedByIssuer() {
    val p = FakeProvider()
    val store = MemStore()
    val b = FakeBrowser(p)
    make(p, store, b).signIn()
    val other = PyreonOidcAuth(
        issuer = "https://other.example", clientId = "app", redirectUri = "com.example.app:/oauth",
        store = store, browser = b, transport = p, executor = INLINE,
    )
    check(other.status.value == PyreonOidcStatus.SIGNED_OUT) { "another issuer's instance does not restore this session" }
    other.signOut()
    other.dispose()
    check(store.entries["pyreon.auth.session.app|https://idp.example"] != null) { "another issuer's instance does not delete this session" }
}

fun testSharedRedirectUri() {
    // N1 (mix-up on a shared native redirect URI): another provider on the same nativeRedirectUri,
    // and this one does not send `iss` — its sign-in is refused before the browser opens.
    PyreonRedirectClaims.reset()
    val p = FakeProvider()
    val b = FakeBrowser(p)
    val other = PyreonOidcAuth(
        issuer = "https://honest.example", clientId = "app", redirectUri = "com.example.app:/oauth",
        store = MemStore(), browser = b, transport = p, executor = INLINE,
    )
    val sharer = make(p, MemStore(), b)
    sharer.signIn()
    check(sharer.error.value == "redirect_shared") { "a provider without iss on a shared native redirect URI is refused: ${sharer.error.value}" }
    check(b.opened.isEmpty() && p.requests.none { it.endsWith("/token") }) { "no browser, no token request" }
    other.dispose()
    sharer.signIn()
    check(sharer.status.value == PyreonOidcStatus.SIGNED_IN) { "after the other provider is disposed the URI is not shared: ${sharer.error.value}" }

    // Providers that send `iss` may share one; a callback without `iss` is then refused.
    PyreonRedirectClaims.reset()
    val tp = FakeProvider()
    tp.advertiseIss = true
    val tb = FakeBrowser(tp)
    val tenantTwo = PyreonOidcAuth(
        issuer = "https://other.example", clientId = "app", redirectUri = "com.example.app:/oauth",
        store = MemStore(), browser = tb, transport = tp, executor = INLINE,
    )
    val tenantOne = make(tp, MemStore(), tb)
    tenantOne.signIn()
    check(tenantOne.status.value == PyreonOidcStatus.SIGNED_IN) { "providers that send iss may share a redirect URI: ${tenantOne.error.value}" }
    tb.rewrite = { it.replace(Regex("&iss=[^&]*"), "") }
    tenantOne.signIn()
    check(tenantOne.error.value == "issuer_missing") { "on a shared redirect URI a callback without iss is refused: ${tenantOne.error.value}" }
    tenantTwo.dispose()
    PyreonRedirectClaims.reset()
}

fun testRefreshDoesNotDiscardSignIn() {
    val p = FakeProvider()
    val b = FakeBrowser(p)
    val auth = make(p, MemStore(), b)
    auth.signIn()
    b.beforeReturn = { auth.refresh() }
    auth.signIn()
    b.beforeReturn = null
    check(auth.status.value == PyreonOidcStatus.SIGNED_IN && auth.accessToken.value == "at-0") { "a refresh does not discard a sign-in in flight: ${auth.accessToken.value}" }
}

fun testOneRefreshPerStoredSession() {
    // Two instances over ONE stored, expired session (an Activity recreation): construction makes
    // no request, and refreshing both presents the refresh token once.
    val p = FakeProvider()
    p.rotateRefresh = true
    p.refreshDelayMs = 300
    val store = MemStore()
    store.entries["pyreon.auth.session.app|https://idp.example"] =
        """{"issuer":"https://idp.example","accessToken":"old","expiresAt":1,"refreshToken":"rt-0","claims":{"sub":"user-1"}}"""
    val b = FakeBrowser(p)
    val a1 = make(p, store, b)
    val a2 = make(p, store, b)
    check(p.requests.isEmpty()) { "restoring an expired session makes no request until start(): ${p.requests}" }
    val threads = listOf(Thread { a1.refreshNow() }, Thread { a2.refreshNow() })
    threads.forEach { it.start() }
    threads.forEach { it.join() }
    val posts = p.requests.count { it.endsWith("/token") }
    check(posts == 1) { "two instances over one stored session refresh once: $posts" }
    check(a1.accessToken.value == "at-1" && a2.accessToken.value == "at-1") { "both adopt the one refresh" }
}

fun testStaleRefreshNotReused() {
    // A refresh in flight for an old session is not handed to a caller of the new one.
    val p = FakeProvider()
    p.uniqueTokens = true
    p.refreshDelayMs = 300
    val auth = make(p, MemStore(), FakeBrowser(p))
    auth.signIn()
    val stale = Thread { auth.refreshNow() }
    stale.start()
    Thread.sleep(50)
    auth.signOut()
    auth.signIn()
    auth.refreshNow()
    stale.join()
    val refreshGrants = p.requests.count { it.endsWith("/token") } - 2
    check(refreshGrants == 2) { "the new session is refreshed itself: $refreshGrants refresh requests" }
}

fun testDisposedInstanceReclaims() {
    PyreonRedirectClaims.reset()
    val p = FakeProvider()
    val b = FakeBrowser(p)
    val auth = make(p, MemStore(), b)
    auth.dispose()
    auth.signIn()
    val other = PyreonOidcAuth(
        issuer = "https://honest.example", clientId = "app", redirectUri = "com.example.app:/oauth",
        store = MemStore(), browser = b, transport = p, executor = INLINE,
    )
    auth.signIn()
    check(auth.error.value == "redirect_shared") { "a disposed instance that signs in again is registered again: ${auth.error.value}" }
    other.dispose()
    PyreonRedirectClaims.reset()
}

fun testTransientRefreshKeepsSession() {
    val p = FakeProvider()
    val store = MemStore()
    val auth = make(p, store, FakeBrowser(p))
    auth.signIn()
    p.refreshStatus = 503
    auth.refresh()
    check(auth.status.value == PyreonOidcStatus.ERROR && auth.error.value == "provider_unavailable") { "transient failure is an explicit error: ${auth.error.value}" }
    check(store.entries["pyreon.auth.session.app|https://idp.example"] != null) { "a transient failure keeps the stored session" }
    p.refreshStatus = 200
    auth.refresh()
    check(auth.status.value == PyreonOidcStatus.SIGNED_IN && auth.accessToken.value == "at-1") { "the kept refresh token retries: ${auth.error.value}" }
    p.refreshStatus = 400
    auth.refresh()
    check(auth.error.value == "token_exchange_failed" && store.entries["pyreon.auth.session.app|https://idp.example"] == null) { "a refusal deletes the stored session" }
}

fun testExpiredSessionAndFreshToken() {
    val p = FakeProvider()
    val store = MemStore()
    store.entries["pyreon.auth.session.app|https://idp.example"] =
        """{"issuer":"https://idp.example","accessToken":"expired-token","expiresAt":1,"refreshToken":"rt-0","claims":{"sub":"user-1"}}"""
    val auth = make(p, store, FakeBrowser(p))
    check(auth.status.value == PyreonOidcStatus.SIGNING_IN) { "an expired restored session is signingIn: ${auth.status.value}" }
    check(auth.accessToken.value == null) { "the expired token is never exposed" }
    val fresh = auth.freshAccessToken()
    check(fresh == "at-1" && auth.status.value == PyreonOidcStatus.SIGNED_IN) { "freshAccessToken awaits the refresh: $fresh" }
}

fun testAdoptOnlySameUser() {
    val p = FakeProvider()
    val store = MemStore()
    val auth = make(p, store, FakeBrowser(p))
    auth.signIn()
    store.entries["pyreon.auth.session.app|https://idp.example"] =
        """{"issuer":"https://idp.example","accessToken":"other","refreshToken":"rt-other","claims":{"sub":"user-2"}}"""
    auth.refresh()
    check(auth.subject.value == "user-1") { "another user's stored session is not adopted: ${auth.subject.value}" }
    auth.signOut()
    store.entries["pyreon.auth.session.app|https://idp.example"] =
        """{"issuer":"https://idp.example","accessToken":"again","refreshToken":"rt-again","claims":{"sub":"user-1"}}"""
    auth.refresh()
    check(auth.status.value != PyreonOidcStatus.SIGNED_IN && auth.subject.value == null) { "a signed-out instance is not signed in by adoption" }
}

fun testInvalidRedirectUriRefusedAtConstruction() {
    val p = FakeProvider()
    val b = FakeBrowser(p)
    val bad = PyreonOidcAuth(
        issuer = ISS, clientId = "app", redirectUri = "https://bücher.example/cb",
        store = MemStore(), browser = b, transport = p, executor = INLINE,
    )
    check(bad.status.value == PyreonOidcStatus.ERROR && bad.error.value == "invalid_redirect_uri") { "refused at construction: ${bad.error.value}" }
    bad.signIn()
    check(b.opened.isEmpty() && bad.error.value == "invalid_redirect_uri") { "sign-in never starts" }
    bad.dispose()
}

fun testClaimTakenOnActivate() {
    PyreonRedirectClaims.reset()
    val p = FakeProvider()
    val auth = PyreonOidcAuth(
        issuer = ISS, clientId = "app", redirectUri = "com.example.app:/oauth",
        store = MemStore(), browser = FakeBrowser(p), transport = p, executor = INLINE, claimOnCreate = false,
    )
    val observer = PyreonRedirectClaims.claim("com.example.app:/oauth", "https://observer.example")
    check(!observer.isShared) { "a container built with claimOnCreate = false holds no claim (an abandoned composition leaks none)" }
    auth.activate()
    check(observer.isShared) { "activate() takes the claim" }
    auth.dispose()
    check(!observer.isShared) { "dispose() releases it" }
    observer.release()
    PyreonRedirectClaims.reset()
}

fun testRotatedTokenKeptWhenKeysUnavailable() {
    val p = FakeProvider()
    p.rotateRefresh = true
    val store = MemStore()
    store.entries["pyreon.auth.session.app|https://idp.example"] =
        """{"issuer":"https://idp.example","accessToken":"a0","expiresAt":99999999999999,"refreshToken":"rt-0","claims":{"sub":"user-1"}}"""
    val auth = make(p, store, FakeBrowser(p))
    p.jwksStatus = 503
    auth.refresh()
    check(auth.error.value == "jwks_failed") { "the key set outage is reported: ${auth.error.value}" }
    p.jwksStatus = 200
    auth.refresh()
    check(p.presentedRefreshTokens == listOf("rt-0", "rt-1")) { "the retry presents the rotated token: ${p.presentedRefreshTokens}" }
}

private const val SESSION_KEY = "pyreon.auth.session.app|https://idp.example"

private fun storedIdToken(s: MemStore): String? = s.entries[SESSION_KEY]?.let { PyreonAuthJson.obj(it)?.get("idToken") as? String }

/**
 * Discovered metadata is always OpenID Connect: a document without jwks_uri is refused (OIDC
 * Discovery §3) before the browser opens, so a provider cannot waive the ID token by leaving its
 * keys out. Plain OAuth 2.0 is explicit metadata only (mirrors the web).
 */
fun testDiscoveryRequiresJwksUri() {
    val p = FakeProvider().apply { advertiseJwks = false; omitIdToken = true }
    val b = FakeBrowser(p)
    val auth = make(p, MemStore(), b)
    auth.signIn()
    check(auth.status.value == PyreonOidcStatus.ERROR && auth.error.value == "no_jwks") { "discovery without jwks_uri is refused: ${auth.error.value}" }
    check(b.opened.isEmpty() && auth.accessToken.value == null) { "the browser never opens without jwks_uri" }
    val code = try {
        PyreonOidcClient.discover(ISS, p)
        null
    } catch (e: PyreonAuthError) {
        e.code
    }
    check(code == "no_jwks") { "discover() throws no_jwks: $code" }
}

/**
 * A refresh that brings an ID token to a session signed in without one is refused BEFORE the token
 * is verified: with the key set down it must not take the transient branch (session kept, new
 * tokens stored) — the same refusal as with the keys reachable.
 */
fun testIdentityRefusalBeforeVerification() {
    val p = FakeProvider().apply { omitIdToken = true }
    val store = MemStore()
    val auth = PyreonOidcAuth(
        issuer = ISS, clientId = "app", redirectUri = "com.example.app:/oauth", scope = "profile", store = store,
        browser = FakeBrowser(p), transport = p, executor = INLINE,
    )
    auth.signIn()
    check(auth.status.value == PyreonOidcStatus.SIGNED_IN && auth.subject.value == null) { "plain OAuth 2.0 session: ${auth.error.value}" }
    p.jwksStatus = 503
    auth.refresh()
    check(auth.error.value == "subject_changed" && auth.accessToken.value == null) { "identity refusal does not depend on the key set: ${auth.error.value}" }
    check(store.entries[SESSION_KEY] == null) { "the refused session is not stored" }
}

/** A refresh without an ID token keeps the last one as the logout hint whatever the status was. */
fun testLogoutHintKeptAcrossRefresh() {
    // After a relaunch with an expired access token.
    val rp = FakeProvider().apply { omitRefreshIdToken = true }
    val rs = MemStore()
    rs.entries[SESSION_KEY] =
        """{"issuer":"https://idp.example","accessToken":"expired","expiresAt":1,"refreshToken":"rt-0","idToken":"h.i.nt","claims":{"sub":"user-1"}}"""
    val relaunched = make(rp, rs, FakeBrowser(rp))
    relaunched.refresh()
    check(relaunched.status.value == PyreonOidcStatus.SIGNED_IN && storedIdToken(rs) == "h.i.nt") { "logout hint kept across a refresh after a relaunch: ${storedIdToken(rs)}" }
    // After a transient refresh error.
    val p = FakeProvider()
    val store = MemStore()
    val auth = make(p, store, FakeBrowser(p))
    auth.signIn()
    val hint = storedIdToken(store)
    check(hint != null) { "signed in with an ID token" }
    p.refreshStatus = 503
    auth.refresh()
    check(auth.status.value == PyreonOidcStatus.ERROR) { "a transient refresh failure: ${auth.error.value}" }
    p.refreshStatus = 200
    p.omitRefreshIdToken = true
    auth.refresh()
    check(auth.status.value == PyreonOidcStatus.SIGNED_IN && storedIdToken(store) == hint) { "logout hint kept across a refresh after an error: ${storedIdToken(store)}" }
}

/**
 * A stored session WITHOUT a subject under an openid scope was written under #4930 (a token response
 * without id_token signed in). Discovery requires jwks_uri, so openid always means an identity here
 * and a refresh can never add one: the record is dropped on relaunch. Plain OAuth 2.0 is restored.
 */
fun testOpenidSessionWithoutSubjectNotRestored() {
    for ((label, exp) in listOf("live" to "99999999999999", "expired" to "1")) {
        val store = MemStore()
        store.entries[SESSION_KEY] =
            """{"issuer":"https://idp.example","accessToken":"a0","expiresAt":$exp,"refreshToken":"rt-0","claims":{}}"""
        val p = FakeProvider()
        val auth = make(p, store, FakeBrowser(p))
        check(auth.status.value == PyreonOidcStatus.SIGNED_OUT && auth.accessToken.value == null && auth.subject.value == null) {
            "a $label openid session without a subject is not restored: ${auth.status.value}"
        }
        check(store.entries.isEmpty()) { "its stored record is removed ($label)" }
        check(p.requests.isEmpty()) { "dropping it makes no request ($label)" }
    }
    val store = MemStore()
    store.entries[SESSION_KEY] =
        """{"issuer":"https://idp.example","accessToken":"a0","expiresAt":99999999999999,"refreshToken":"rt-0","claims":{}}"""
    val p = FakeProvider()
    val oauth = PyreonOidcAuth(
        issuer = ISS, clientId = "app", redirectUri = "com.example.app:/oauth", scope = "profile", store = store,
        browser = FakeBrowser(p), transport = p, executor = INLINE,
    )
    check(oauth.status.value == PyreonOidcStatus.SIGNED_IN && oauth.accessToken.value == "a0") { "a plain OAuth 2.0 session is restored: ${oauth.status.value}" }
}

/** Plain OAuth 2.0 sessions (under openid such a record is not restored at all). */
fun testNoAdoptionWithoutSubject() {
    val p = FakeProvider().apply { omitRefreshIdToken = true }
    val store = MemStore()
    store.entries["pyreon.auth.session.app|https://idp.example"] =
        """{"issuer":"https://idp.example","accessToken":"a0","expiresAt":99999999999999,"refreshToken":"rt-mine","claims":{}}"""
    val auth = PyreonOidcAuth(
        issuer = ISS, clientId = "app", redirectUri = "com.example.app:/oauth", scope = "profile", store = store,
        browser = FakeBrowser(p), transport = p, executor = INLINE,
    )
    store.entries["pyreon.auth.session.app|https://idp.example"] =
        """{"issuer":"https://idp.example","accessToken":"a1","expiresAt":99999999999999,"refreshToken":"rt-theirs","claims":{}}"""
    auth.refresh()
    check(p.presentedRefreshTokens == listOf("rt-mine")) { "no adoption without a known subject: ${p.presentedRefreshTokens}" }
}

fun testExpiredTokenNeverExposed() {
    var now = System.currentTimeMillis()
    val p = FakeProvider()
    val auth = PyreonOidcAuth(
        issuer = ISS, clientId = "app", redirectUri = "com.example.app:/oauth",
        store = MemStore(), browser = FakeBrowser(p), transport = p, executor = INLINE, clock = { now },
    )
    auth.signIn()
    check(auth.accessToken.value == "at-0") { "a live token is returned" }
    now += 3_700_000
    check(auth.accessToken.value == null) { "an expired token is never returned" }
    auth.dispose()
}

fun testFreshAccessTokenRefusesMainThread() {
    val p = FakeProvider()
    val auth = make(p, MemStore(), FakeBrowser(p))
    val before = PyreonOidcAuth.isMainThread
    PyreonOidcAuth.isMainThread = { true }
    try {
        val e = runCatching { auth.freshAccessToken() }.exceptionOrNull()
        check(e is IllegalStateException && e.message!!.startsWith("[Pyreon] auth:")) { "freshAccessToken refuses the main thread: $e" }
    } finally {
        PyreonOidcAuth.isMainThread = before
    }
}

fun testKeyRotation() {
    val kp = FakeProvider()
    var t = 1_000_000L
    val meta = PyreonOidcClient.discover(ISS, kp)
    val cache = PyreonJwksCache(meta, kp, minRefreshMs = 60_000, clock = { t })
    cache.keys("k1")
    kp.kid = "k2"
    cache.keys("k2")
    check(kp.jwksFetches == 1) { "unknown kid inside the throttle does not re-fetch" }
    t += 60_000
    val rotated = cache.keys("k2")
    check(kp.jwksFetches == 2 && rotated.first()["kid"] == "k2") { "rotation re-fetch" }
    cache.keys(null)
    check(kp.jwksFetches == 2) { "cached set served" }
}

/** The default transport against a real HTTP server: a round trip, and a redirect REFUSED. */
fun testUrlConnectionTransport() {
    val server = com.sun.net.httpserver.HttpServer.create(java.net.InetSocketAddress("127.0.0.1", 0), 0)
    server.createContext("/token") { ex ->
        val got = ex.requestBody.readBytes().toString(Charsets.UTF_8)
        val reply = "${ex.requestMethod} $got".toByteArray()
        ex.sendResponseHeaders(200, reply.size.toLong())
        ex.responseBody.use { it.write(reply) }
    }
    server.createContext("/moved") { ex ->
        ex.responseHeaders.add("Location", "/token")
        ex.sendResponseHeaders(302, -1)
        ex.close()
    }
    server.start()
    try {
        val base = "http://127.0.0.1:${server.address.port}"
        val r = PyreonUrlConnectionAuthTransport.send(PyreonAuthRequest.post("$base/token", "a=1"))
        check(r.status == 200 && r.body == "POST a=1") { "round trip: ${r.status} ${r.body}" }
        val moved = PyreonUrlConnectionAuthTransport.send(PyreonAuthRequest.post("$base/moved", "a=1"))
        check(moved.status == 302) { "redirect refused, not followed (got ${moved.status})" }
    } finally {
        server.stop(0)
    }
}

/**
 * An explicitly built metadata (no discovery) with an http token endpoint is refused at
 * USE — before any request is sent — exactly like the web `postToken`.
 */
fun testTokenEndpointHttpsAtUse() {
    var sent = 0
    val transport = PyreonAuthTransport { sent++; PyreonAuthResponse(500) }
    val meta = PyreonOidcMetadata(issuer = "http://evil.example", authorizationEndpoint = "https://idp.example/auth", tokenEndpoint = "http://evil.example/token")
    for (call in listOf<() -> Unit>(
        { PyreonOidcClient.refresh(meta, "app", "rt", transport) },
        { PyreonOidcClient.exchangeCode(meta, "app", PyreonAuthFlow("s", "n", "v", "r", meta.issuer, 0, "app"), "code", transport) },
    )) {
        val e = runCatching(call).exceptionOrNull()
        check(e is PyreonAuthError && e.code == "insecure_url") { "http token endpoint must be refused, got $e" }
    }
    check(sent == 0) { "no request may reach an http token endpoint (sent $sent)" }
    // Loopback http stays allowed for local development.
    val local = meta.copy(tokenEndpoint = "http://127.0.0.1:8080/token")
    val e = runCatching { PyreonOidcClient.refresh(local, "app", "rt", transport) }.exceptionOrNull()
    check(sent == 1 && (e as? PyreonAuthError)?.code == "provider_unavailable") { "loopback reaches the transport (its 500 is provider_unavailable): $e" }
}

fun testSignOutRevokesTokens() {
    val p = FakeProvider()
    p.revocationStatus = 200
    val auth = make(p, MemStore(), FakeBrowser(p))
    auth.signIn()
    var ended = 0
    PyreonUser.untilSignOut { ended += 1 }
    auth.signOut()
    check(auth.status.value == PyreonOidcStatus.SIGNED_OUT && auth.accessToken.value == null) { "signed out locally" }
    check(ended == 1 && PyreonUser.runningCount == 0) { "what was started for the user ends with them: $ended" }
    check(p.revoked == listOf(
        mapOf("token" to "rt-0", "client_id" to "app", "token_type_hint" to "refresh_token"),
        mapOf("token" to "at-0", "client_id" to "app", "token_type_hint" to "access_token"),
    )) { "refresh then access token revoked (RFC 7009): ${p.revoked}" }

    // A refused revocation still signs out; nothing is revoked when the provider advertises no endpoint.
    val refused = FakeProvider()
    refused.revocationStatus = 400
    val r = make(refused, MemStore(), FakeBrowser(refused))
    r.signIn()
    PyreonUser.untilSignOut { ended += 1 }
    r.signOutNow()
    check(ended == 2) { "`signOutNow()` ends it as well: $ended" }
    check(r.status.value == PyreonOidcStatus.SIGNED_OUT && refused.revoked.size == 2) { "a refused revocation still signs out" }
    val plain = FakeProvider()
    val n = make(plain, MemStore(), FakeBrowser(plain))
    n.signIn()
    n.signOutNow()
    check(plain.requests.none { it.endsWith("/revoke") }) { "no revocation without an advertised endpoint" }
}

fun testSignOutRevokesEveryInstancesTokens() {
    // A sibling refreshed (and rotated) the session: the instance signing out holds only the spent
    // tokens; the live ones are in the sibling — and ONLY there: the store refused the sibling's
    // write, so the stored record still holds the spent ones. They must be revoked from the sibling.
    val p = FakeProvider()
    p.revocationStatus = 200
    p.rotateRefresh = true
    val store = MemStore()
    val b = FakeBrowser(p)
    val a = make(p, store, b)
    a.signIn()
    val sibling = make(p, store, b)
    store.failSessionWrites = true
    sibling.refreshNow()
    check(sibling.accessToken.value == "at-1") { "the sibling refreshed: ${sibling.error.value}" }
    check(store.entries.values.none { "rt-1" in it }) { "the sibling's rotated tokens are not in the store" }
    a.signOutNow()
    val revoked = p.revoked.map { it["token"] }.toSet()
    check(revoked == setOf("rt-0", "at-0", "rt-1", "at-1")) { "every instance's and the store's tokens revoked: $revoked" }
    check(sibling.status.value == PyreonOidcStatus.SIGNED_OUT) { "the sibling signed out" }

    // The instance signing out holds nothing, a sibling does — and the store nothing either: still
    // revoked (no early return), from the sibling.
    val p2 = FakeProvider()
    p2.revocationStatus = 200
    val s2 = MemStore()
    s2.failSessionWrites = true
    val empty = make(p2, s2, FakeBrowser(p2))
    val holder = make(p2, s2, FakeBrowser(p2))
    holder.signIn()
    check(holder.accessToken.value == "at-0" && s2.entries.isEmpty()) { "the holder alone holds the session" }
    empty.signOut()
    check(p2.revoked.map { it["token"] }.toSet() == setOf("rt-0", "at-0")) { "revoked from the sibling: ${p2.revoked}" }
    check(holder.status.value == PyreonOidcStatus.SIGNED_OUT) { "the holder signed out" }
}

fun testTokensLandingAfterSignOutAreRevoked() {
    // A code exchange still in flight when the user signs out: its tokens are revoked, not dropped.
    val p = FakeProvider()
    p.revocationStatus = 200
    val auth = make(p, MemStore(), FakeBrowser(p))
    p.duringToken = { auth.signOut() }
    auth.signIn()
    check(auth.status.value == PyreonOidcStatus.SIGNED_OUT && auth.accessToken.value == null) { "the late sign-in is discarded" }
    check(p.revoked.map { it["token"] }.toSet() == setOf("rt-0", "at-0")) { "its tokens revoked: ${p.revoked}" }

    // A refresh in flight: sign-out revokes what the session held, the refresh's new tokens when they land.
    val r = FakeProvider()
    r.revocationStatus = 200
    r.rotateRefresh = true
    val ra = make(r, MemStore(), FakeBrowser(r))
    ra.signIn()
    r.duringToken = { ra.signOut() }
    ra.refreshNow()
    check(ra.status.value == PyreonOidcStatus.SIGNED_OUT && ra.accessToken.value == null) { "the late refresh is discarded" }
    check(r.revoked.map { it["token"] }.toSet() == setOf("rt-0", "at-0", "rt-1", "at-1")) { "held and late tokens revoked: ${r.revoked}" }
}

fun testSignOutStaysInItsStore() {
    // A session is defined by where it is persisted: the same client and issuer over two different
    // stores are two sessions, and a sign-out in one neither signs out nor revokes the other.
    val p = FakeProvider()
    p.revocationStatus = 200
    p.uniqueTokens = true
    val b = FakeBrowser(p)
    val mine = make(p, MemStore(), b)
    val theirs = make(p, MemStore(), b)
    mine.signIn() // rt-c1
    theirs.signIn() // rt-c2
    mine.signOutNow()
    check(theirs.status.value == PyreonOidcStatus.SIGNED_IN && theirs.accessToken.value != null) {
        "the other store's session stays signed in: ${theirs.status.value}"
    }
    val revoked = p.revoked.mapNotNull { it["token"] }
    check("rt-c1" in revoked && "at-c1" in revoked) { "this store's tokens are revoked: $revoked" }
    check("rt-c2" !in revoked && "at-c2" !in revoked) { "the other store's tokens are not revoked: $revoked" }
    theirs.signOutNow()

    // Two backend OBJECTS over one location are one store: a sibling there still signs out.
    val shared = HashMap<String, String>()
    val q = FakeProvider()
    q.revocationStatus = 200
    val qb = FakeBrowser(q)
    val one = make(q, LocatedStore("test:shared", shared), qb)
    one.signIn()
    val two = make(q, LocatedStore("test:shared", shared), qb)
    check(two.status.value == PyreonOidcStatus.SIGNED_IN) { "restored through the second backend object" }
    one.signOutNow()
    check(two.status.value == PyreonOidcStatus.SIGNED_OUT && two.accessToken.value == null) { "the sibling over the same location signed out" }

    // An EMPTY location names no place: two such backends are two stores, not one.
    val e = FakeProvider()
    e.revocationStatus = 200
    e.uniqueTokens = true
    val eb = FakeBrowser(e)
    val left = make(e, LocatedStore("", HashMap()), eb)
    val right = make(e, LocatedStore("", HashMap()), eb)
    left.signIn() // c1
    right.signIn() // c2
    left.signOutNow()
    check(right.status.value == PyreonOidcStatus.SIGNED_IN) { "an empty-location sibling stays signed in: ${right.status.value}" }
    val eRevoked = e.revoked.mapNotNull { it["token"] }
    check("rt-c2" !in eRevoked && "at-c2" !in eRevoked) { "its tokens are not revoked: $eRevoked" }
    right.signOutNow()
}

fun testCommitAndSignOutAreOneStep() {
    // A refresh that passed its staleness check is committing (its record half-written) when the
    // user signs out on another thread. The sign-out must wait for the commit and then revoke and
    // remove what it committed — not clear first and let the commit persist a revoked session that
    // the next launch restores as signed in.
    val p = FakeProvider()
    p.revocationStatus = 200
    p.rotateRefresh = true
    val store = MemStore()
    val auth = make(p, store, FakeBrowser(p))
    auth.signIn()
    val inWrite = java.util.concurrent.CountDownLatch(1)
    val proceed = java.util.concurrent.CountDownLatch(1)
    store.duringWrite = { _ ->
        store.duringWrite = null
        inWrite.countDown()
        proceed.await()
    }
    val refresher = Thread { auth.refreshNow() }
    refresher.start()
    check(inWrite.await(5, java.util.concurrent.TimeUnit.SECONDS)) { "the refresh reached its commit" }
    val signer = Thread { auth.signOutNow() }
    signer.start()
    // Let the sign-out run as far as it can: to its end (no lock), or until it waits for the commit.
    val deadline = System.currentTimeMillis() + 5000
    while (signer.state != Thread.State.BLOCKED && signer.state != Thread.State.WAITING && signer.isAlive && System.currentTimeMillis() < deadline) Thread.sleep(1)
    proceed.countDown()
    refresher.join(5000)
    signer.join(5000)
    check(!refresher.isAlive && !signer.isAlive) { "both finished" }
    check(auth.status.value == PyreonOidcStatus.SIGNED_OUT && auth.accessToken.value == null) { "signed out: ${auth.status.value}" }
    check(store.read("pyreon.auth.session.app|https://idp.example") == null) { "no session is left in the store: ${store.entries}" }
    val relaunched = make(p, store, FakeBrowser(p))
    check(relaunched.status.value == PyreonOidcStatus.SIGNED_OUT) { "a relaunch is signed out: ${relaunched.status.value}" }
    val revoked = p.revoked.map { it["token"] }.toSet()
    check(revoked.containsAll(setOf("rt-1", "at-1"))) { "the committed (rotated) tokens are revoked: $revoked" }
}

fun testSignOutReachesOtherInstances() {
    // Two containers over one stored session (an Activity recreated, two useOidc calls): a sign-out
    // in one removes the record both read, so the other signs out too — it must not keep serving
    // a token the user signed out of, nor refresh it back.
    val p = FakeProvider()
    val store = MemStore()
    val b = FakeBrowser(p)
    val a = make(p, store, b)
    a.signIn()
    val other = make(p, store, b)
    check(other.status.value == PyreonOidcStatus.SIGNED_IN) { "the second instance restored the session" }
    a.signOut()
    check(other.status.value == PyreonOidcStatus.SIGNED_OUT && other.accessToken.value == null && other.subject.value == null) {
        "the other instance signed out: ${other.status.value}"
    }
    val tokenCalls = p.requests.count { it.endsWith("/token") }
    other.refreshNow()
    check(other.status.value != PyreonOidcStatus.SIGNED_IN && p.requests.count { it.endsWith("/token") } == tokenCalls) { "and cannot refresh back" }
    // Another provider's instance (another stored session) is untouched.
    val elsewhere = PyreonOidcAuth(
        issuer = ISS, clientId = "other-app", redirectUri = "com.example.app:/oauth2",
        store = store, browser = b, transport = p, executor = INLINE,
    )
    val otherProvider = FakeProvider()
    val c = make(otherProvider, MemStore(), FakeBrowser(otherProvider))
    c.signIn()
    elsewhere.signOut()
    check(c.status.value == PyreonOidcStatus.SIGNED_IN) { "an instance of another stored session stays signed in" }
    c.signOut()
    elsewhere.dispose()
}

/** A callback URL that answers no pending sign-in changes nothing while there is a session or a request in flight. */
fun testUnansweredCallbackChangesNothing() {
    val p = FakeProvider()
    val s = MemStore()
    val b = FakeBrowser(p)
    val auth = make(p, s, b)
    var used = ""
    b.rewrite = { used = it; it }
    auth.signIn()
    b.rewrite = null
    val record = s.entries[SESSION_KEY]
    val sent = p.requests.size
    check(record != null && used.isNotEmpty()) { "signed in through a callback we kept" }
    val urls = listOf(
        used, "com.example.app:/oauth?code=c&state=junk", "com.example.app:/oauth?error=access_denied&state=junk",
        "com.example.app:/oauth", "com.other.app:/oauth?code=c&state=junk", "not a url",
    )
    for (u in urls) {
        auth.handleCallback(u)
        check(auth.status.value == PyreonOidcStatus.SIGNED_IN && auth.error.value == null && auth.accessToken.value == "at-0") {
            "the session stays: ${auth.error.value} ($u)"
        }
        check(s.entries[SESSION_KEY] == record && p.requests.size == sent) { "the stored session and the provider are untouched ($u)" }
    }
    auth.refresh()
    check(auth.status.value == PyreonOidcStatus.SIGNED_IN && auth.accessToken.value == "at-1") { "the refresh token still works: ${auth.error.value}" }

    // A sign-in in flight is not ended either.
    val ip = FakeProvider()
    val ib = FakeBrowser(ip)
    val inFlight = make(ip, MemStore(), ib)
    ib.beforeReturn = { inFlight.handleCallback(used) }
    inFlight.signIn()
    check(inFlight.status.value == PyreonOidcStatus.SIGNED_IN && inFlight.accessToken.value == "at-0") { "a sign-in in flight lands: ${inFlight.error.value}" }

    // Signed out, the same URL reports why nobody is signed in, and leaves the store to its other instances.
    val os = MemStore()
    val out = make(FakeProvider(), os, FakeBrowser(FakeProvider()))
    os.entries[SESSION_KEY] = record!!
    out.handleCallback(used)
    check(out.status.value == PyreonOidcStatus.ERROR && out.error.value == "unknown_flow") { "unknown_flow: ${out.error.value}" }
    check(os.entries[SESSION_KEY] == record) { "a refused callback does not remove a stored session" }
}

/** A sign-in started before a relaunch completes from its callback URL: once, and only at its own address. */
fun testPendingCallbackCompletes() {
    val p = FakeProvider()
    val s = MemStore()
    val back = p.authorize(PyreonAuthCore(s).begin("$ISS/auth", ISS, "app", "com.example.app:/oauth"))
    val auth = make(p, s, FakeBrowser(p))
    auth.handleCallback(back.replace("com.example.app:/oauth", "com.other.app:/oauth"))
    check(auth.error.value == "redirect_mismatch") { "another address is refused: ${auth.error.value}" }
    val other = PyreonOidcAuth(
        issuer = "https://other.example", clientId = "app", redirectUri = "com.example.app:/other",
        store = s, browser = FakeBrowser(p), transport = p, executor = INLINE,
    )
    other.handleCallback(back)
    check(other.error.value == "issuer_mismatch") { "another provider's instance leaves the sign-in pending: ${other.error.value}" }
    other.dispose()
    auth.handleCallback(back)
    check(auth.status.value == PyreonOidcStatus.SIGNED_IN && auth.accessToken.value == "at-0") { "a pending sign-in completes: ${auth.error.value}" }
    auth.handleCallback(back)
    check(auth.status.value == PyreonOidcStatus.SIGNED_IN && auth.accessToken.value == "at-0") { "its callback a second time changes nothing: ${auth.error.value}" }
}

/** One callback URL delivered twice before the first delivery is worked off completes one sign-in. */
fun testCallbackDeliveredTwice() {
    val p = FakeProvider()
    val s = MemStore()
    val back = p.authorize(PyreonAuthCore(s).begin("$ISS/auth", ISS, "app", "com.example.app:/oauth"))
    val queue = ArrayDeque<Runnable>()
    val auth = PyreonOidcAuth(
        issuer = ISS, clientId = "app", redirectUri = "com.example.app:/oauth",
        store = s, browser = FakeBrowser(p), transport = p, executor = Executor { queue.add(it) },
    )
    auth.handleCallback(back)
    auth.handleCallback(back)
    while (queue.isNotEmpty()) queue.removeFirst().run()
    check(auth.status.value == PyreonOidcStatus.SIGNED_IN && auth.accessToken.value == "at-0" && auth.error.value == null) {
        "one of two deliveries signs in: ${auth.error.value}"
    }
    check(s.entries[SESSION_KEY] != null && p.requests.count { it.endsWith("/token") } == 1) { "the session is stored, the code used once" }

    // Two threads ask for one flow at the same time: the store waits for the second read, which comes only when nothing orders them.
    val url = p.authorize(PyreonAuthCore(s).begin("$ISS/auth", ISS, "app", "com.example.app:/oauth"))
    val both = CountDownLatch(2)
    s.afterRead = { key ->
        if (key == FLOWS_KEY) {
            both.countDown()
            both.await(300, TimeUnit.MILLISECONDS)
        }
    }
    val taken = AtomicInteger()
    val threads = List(2) { Thread { runCatching { PyreonAuthCore(s).take(url, ISS, "app") }.onSuccess { taken.incrementAndGet() } } }
    threads.forEach { it.start() }
    threads.forEach { it.join() }
    s.afterRead = null
    check(taken.get() == 1) { "one caller gets the flow: ${taken.get()}" }
}

/** The provider unreachable at the callback, before the code is used: the sign-in stays pending for another delivery. */
fun testCallbackCanBeRetried() {
    val p = FakeProvider()
    val s = MemStore()
    val back = p.authorize(PyreonAuthCore(s).begin("$ISS/auth", ISS, "app", "com.example.app:/oauth"))
    val auth = make(p, s, FakeBrowser(p))
    p.discoveryStatus = 503
    auth.handleCallback(back)
    val code = auth.error.value
    check(auth.status.value == PyreonOidcStatus.ERROR && code != null && code != "unknown_flow") { "the provider's error: $code" }
    p.discoveryStatus = 200
    auth.handleCallback(back)
    check(auth.status.value == PyreonOidcStatus.SIGNED_IN && auth.accessToken.value == "at-0") { "the second delivery signs in: ${auth.error.value}" }

    // The provider's error is the one to report, also when the store fails now.
    val again = p.authorize(PyreonAuthCore(s).begin("$ISS/auth", ISS, "app", "com.example.app:/oauth"))
    val fresh = make(p, s, FakeBrowser(p))
    p.discoveryStatus = 503
    s.duringWrite = { if (it == FLOWS_KEY) throw IllegalStateException("store is full") }
    fresh.handleCallback(again)
    s.duringWrite = null
    check(fresh.error.value == code) { "not the store's error: ${fresh.error.value}" }
}

/** What else happens while discovery runs for a callback, and then fails: the URL again, a sign-out, a new sign-in. */
fun testCallbackOvertakenDuringDiscovery() {
    fun begin(p: FakeProvider, s: MemStore) = p.authorize(PyreonAuthCore(s).begin("$ISS/auth", ISS, "app", "com.example.app:/oauth"))

    // The URL again changes nothing, and the sign-in is pending afterwards.
    val p = FakeProvider().apply { discoveryStatus = 503 }
    val s = MemStore()
    val back = begin(p, s)
    val auth = make(p, s, FakeBrowser(p))
    p.duringDiscovery = {
        auth.handleCallback(back)
        check(auth.status.value == PyreonOidcStatus.SIGNING_IN && auth.error.value == null) { "still signing in: ${auth.error.value}" }
    }
    auth.handleCallback(back)
    check(auth.status.value == PyreonOidcStatus.ERROR && auth.error.value != "unknown_flow" && flows(s) == 1) { "the provider's error, still pending: ${auth.error.value}" }
    p.discoveryStatus = 200
    auth.handleCallback(back)
    check(auth.status.value == PyreonOidcStatus.SIGNED_IN) { "the next delivery signs in: ${auth.error.value}" }

    // A sign-out ends the sign-in: its callback does not sign the user in afterwards.
    val op = FakeProvider().apply { discoveryStatus = 503 }
    val os = MemStore()
    val oBack = begin(op, os)
    val out = make(op, os, FakeBrowser(op))
    op.duringDiscovery = { out.signOut() }
    out.handleCallback(oBack)
    check(out.status.value == PyreonOidcStatus.SIGNED_OUT && out.error.value == null && flows(os) == 0) { "signed out, nothing pending: ${out.error.value}" }
    op.discoveryStatus = 200
    out.handleCallback(oBack)
    check(out.error.value == "unknown_flow" && out.accessToken.value == null) { "the callback is refused: ${out.error.value}" }

    // A new sign-in stays, and the one it replaced is not pending again.
    val np = FakeProvider().apply { discoveryStatus = 503 }
    val ns = MemStore()
    val nBack = begin(np, ns)
    val renewed = make(np, ns, FakeBrowser(np))
    np.duringDiscovery = {
        np.discoveryStatus = 200
        renewed.signIn()
    }
    renewed.handleCallback(nBack)
    check(renewed.status.value == PyreonOidcStatus.SIGNED_IN && renewed.error.value == null && flows(ns) == 0) { "the new sign-in stays: ${renewed.error.value}" }
    renewed.handleCallback(nBack)
    check(renewed.status.value == PyreonOidcStatus.SIGNED_IN && renewed.error.value == null) { "the replaced callback changes nothing: ${renewed.error.value}" }
}

/** A sign-out also ends the sign-ins still at the provider, for every instance over the store, so after a relaunch too. */
fun testSignOutEndsSignInsAtTheProvider() {
    fun begin(p: FakeProvider, s: MemStore) = p.authorize(PyreonAuthCore(s).begin("$ISS/auth", ISS, "app", "com.example.app:/oauth"))
    val p = FakeProvider()
    val s = MemStore()
    val backs = listOf(begin(p, s), begin(p, s))
    // Also one at another redirect URI. Those of another client stay: another client id, or another provider.
    PyreonAuthCore(s).begin("$ISS/auth", ISS, "app", "com.example.app:/other")
    PyreonAuthCore(s).begin("$ISS/auth", ISS, "other", "com.example.app:/oauth")
    PyreonAuthCore(s).begin("https://other.example/auth", "https://other.example", "app", "com.example.app:/oauth")
    make(p, s, FakeBrowser(p)).signOutNow()
    check(flows(s) == 2) { "the sign-ins of the other clients stay: ${flows(s)}" }
    for (back in backs) {
        val later = make(p, s, FakeBrowser(p))
        later.handleCallback(back)
        check(later.error.value == "unknown_flow" && later.accessToken.value == null) { "an answer after the sign-out is refused: ${later.error.value}" }
    }
    check(p.requests.none { it.endsWith("/token") }) { "its code is not used" }
    val next = make(p, s, FakeBrowser(p))
    next.signIn()
    check(next.status.value == PyreonOidcStatus.SIGNED_IN && flows(s) == 2) { "the next sign-in works: ${next.error.value}" }

    // An issuer the app wrote with a final slash is the same provider, as for a callback.
    val slash = MemStore()
    begin(p, slash)
    PyreonOidcAuth(issuer = "$ISS/", clientId = "app", redirectUri = "com.example.app:/oauth", store = slash, browser = FakeBrowser(p), transport = p, executor = INLINE).signOutNow()
    check(flows(slash) == 0) { "the issuer with a final slash" }
}

/** A sign-out before the sign-in reached the provider: no browser opens, and no code is used. */
fun testSignOutBeforeTheProviderIsAsked() {
    val p = FakeProvider()
    val s = MemStore()
    val b = FakeBrowser(p)
    val auth = make(p, s, b)
    p.duringDiscovery = { auth.signOut() }
    auth.signIn()
    check(b.opened.isEmpty() && flows(s) == 0 && auth.status.value == PyreonOidcStatus.SIGNED_OUT) { "no browser after a sign-out: ${auth.status.value}" }

    val cp = FakeProvider()
    val cs = MemStore()
    val back = cp.authorize(PyreonAuthCore(cs).begin("$ISS/auth", ISS, "app", "com.example.app:/oauth"))
    val answered = make(cp, cs, FakeBrowser(cp))
    cp.duringDiscovery = { answered.signOut() }
    answered.handleCallback(back)
    check(cp.requests.none { it.endsWith("/token") } && answered.status.value == PyreonOidcStatus.SIGNED_OUT) { "no code after a sign-out: ${answered.status.value}" }

    // Of a sign-in and a sign-out before the executor gets to them, the later call counts.
    val waiting = ArrayDeque<Runnable>()
    val qb = FakeBrowser(p)
    val queued = PyreonOidcAuth(issuer = ISS, clientId = "app", redirectUri = "com.example.app:/oauth", store = MemStore(), browser = qb, transport = p, executor = Executor { waiting.add(it) })
    fun work() { while (waiting.isNotEmpty()) waiting.removeFirst().run() }
    queued.signIn()
    queued.signOut()
    work()
    check(qb.opened.isEmpty() && queued.status.value == PyreonOidcStatus.SIGNED_OUT) { "signIn(), signOut(): ${queued.status.value}" }
    queued.signOut()
    queued.signIn()
    work()
    check(queued.status.value == PyreonOidcStatus.SIGNED_IN) { "signOut(), signIn(): ${queued.status.value}" }
    // The same for an answer and a sign-out.
    val hp = FakeProvider()
    val hs = MemStore()
    val answer = hp.authorize(PyreonAuthCore(hs).begin("$ISS/auth", ISS, "app", "com.example.app:/oauth"))
    val handled = PyreonOidcAuth(issuer = ISS, clientId = "app", redirectUri = "com.example.app:/oauth", store = hs, browser = FakeBrowser(hp), transport = hp, executor = Executor { waiting.add(it) })
    handled.handleCallback(answer)
    handled.signOut()
    work()
    check(handled.status.value == PyreonOidcStatus.SIGNED_OUT && handled.error.value == null && hp.requests.none { it.endsWith("/token") }) {
        "handleCallback(), signOut(): ${handled.status.value} ${handled.error.value}"
    }
}

/** A sign-out reaches the sign-ins under way in every instance over the store, also in one that is not signed in. */
fun testSignOutEndsSignInsOfOtherInstances() {
    val p = FakeProvider()
    p.revocationStatus = 200
    val s = MemStore()
    val b = FakeBrowser(p)
    val out = make(p, s, FakeBrowser(p))
    val auth = make(p, s, b)
    fun ended(a: PyreonOidcAuth) = a.status.value == PyreonOidcStatus.SIGNED_OUT && a.error.value == null && a.accessToken.value == null && s.entries.isEmpty()
    fun back() = p.authorize(PyreonAuthCore(s).begin("$ISS/auth", ISS, "app", "com.example.app:/oauth"))
    p.duringDiscovery = { out.signOut() }
    auth.signIn()
    check(b.opened.isEmpty() && ended(auth)) { "no browser after the sign-out of another instance: ${auth.status.value}" }
    val asking = make(p, s, b)
    val answer = back()
    p.duringDiscovery = { out.signOut() }
    asking.handleCallback(answer)
    check(p.requests.none { it.endsWith("/token") } && ended(asking)) { "no code after the sign-out of another instance: ${asking.status.value}" }
    p.duringToken = { out.signOut() }
    auth.handleCallback(back())
    check(ended(auth) && p.revoked.size == 2) { "a token response after the sign-out of another instance is revoked: ${auth.status.value}, ${p.revoked.size}" }
    // It asks the provider nothing for an instance that has no session, and one over another store goes on.
    val sent = p.requests.size
    out.signOut()
    check(p.requests.size == sent) { "no request for the others: ${p.requests.size - sent}" }
    val ep = FakeProvider()
    val elsewhere = make(ep, MemStore(), FakeBrowser(ep))
    ep.duringDiscovery = { out.signOut() }
    elsewhere.signIn()
    check(elsewhere.status.value == PyreonOidcStatus.SIGNED_IN) { "a sign-in over another store goes on: ${elsewhere.status.value}" }
}

/** The start of a sign-in and a sign-out on two threads: the sign-out ends it, wherever it comes in between. */
fun testSignOutWhileASignInIsStored() {
    val p = FakeProvider()
    val s = MemStore()
    val outs = ArrayList<Thread>()
    lateinit var auth: PyreonOidcAuth
    // Read first after the check that the attempt still counts and before the flow is stored: a sign-out starts
    // there, and gets as far as the lock lets it. One only: a later one would find what this one left.
    val params = object : AbstractMap<String, String>() {
        override val entries: Set<Map.Entry<String, String>> get() {
            if (outs.isNotEmpty()) return emptySet()
            val out = Thread { auth.signOutNow() }.also { outs.add(it) }
            out.start()
            while (out.state != Thread.State.BLOCKED && out.state != Thread.State.TERMINATED) Thread.yield()
            return emptySet()
        }
    }
    auth = PyreonOidcAuth(
        issuer = ISS, clientId = "app", redirectUri = "com.example.app:/oauth", authorizationParams = params,
        store = s, browser = FakeBrowser(p).apply { cancel = true }, transport = p, executor = INLINE,
    )
    auth.signInNow()
    outs.forEach { it.join() }
    check(outs.isNotEmpty() && flows(s) == 0 && auth.status.value == PyreonOidcStatus.SIGNED_OUT) { "nothing pending: ${flows(s)} ${auth.status.value}" }
}

/** Two clients over one store that start at the same time: both sign-ins are pending. */
fun testTwoClientsStartAtOnce() {
    val p = FakeProvider()
    val s = MemStore()
    // Each read waits for the one of the other, which comes only when nothing orders them.
    val both = CyclicBarrier(2)
    s.afterRead = { key -> if (key == FLOWS_KEY) runCatching { both.await(300, TimeUnit.MILLISECONDS) } }
    val threads = listOf("app", "other").map { client ->
        val auth = PyreonOidcAuth(
            issuer = ISS, clientId = client, redirectUri = "com.example.app:/oauth",
            store = s, browser = FakeBrowser(p).apply { cancel = true }, transport = p, executor = INLINE,
        )
        Thread { auth.signInNow() }
    }
    threads.forEach { it.start() }
    threads.forEach { it.join() }
    s.afterRead = null
    check(flows(s) == 2) { "both are pending: ${flows(s)}" }
}

/** A restored session waits for its refresh until the first use: after a sign-out it asks for none. */
fun testSignOutBeforeTheLaunchRefresh() {
    val p = FakeProvider()
    val s = MemStore()
    s.entries[SESSION_KEY] = """{"issuer":"$ISS","accessToken":"old","expiresAt":1,"refreshToken":"rt-0","claims":{"sub":"user-1"}}"""
    val auth = make(p, s, FakeBrowser(p))
    val other = make(p, s, FakeBrowser(p))
    auth.signOut()
    for (a in listOf(auth, other)) {
        a.start()
        check(a.status.value == PyreonOidcStatus.SIGNED_OUT && a.error.value == null) { "signed out: ${a.status.value} ${a.error.value}" }
    }
}

/** A store that throws while the flow is looked up is a refused callback, not a crash of the caller. */
fun testCallbackWithThrowingStore() {
    val p = FakeProvider()
    val s = MemStore()
    val b = FakeBrowser(p)
    val auth = make(p, s, b)
    auth.signIn()
    val fail: (String) -> Unit = { if (it == FLOWS_KEY) throw IllegalStateException("keystore") }
    s.afterRead = fail
    auth.handleCallback("com.example.app:/oauth?code=c&state=s")
    check(auth.status.value == PyreonOidcStatus.SIGNED_IN && auth.error.value == null && auth.accessToken.value == "at-0") { "the session stays: ${auth.error.value}" }
    // Nor does it stop a sign-out with a sign-in still at the provider.
    p.revocationStatus = 200
    s.afterRead = null
    PyreonAuthCore(s).begin("$ISS/auth", ISS, "app", "com.example.app:/oauth")
    s.afterRead = fail
    make(p, s, b).signOutNow()
    check(s.entries[SESSION_KEY] == null && p.revoked.size == 2) { "signed out and revoked: ${p.revoked.size}" }
    val broken = MemStore().also { it.afterRead = fail }
    val signedOut = make(p, broken, b)
    signedOut.handleCallback("com.example.app:/oauth?code=c&state=s")
    check(signedOut.status.value == PyreonOidcStatus.ERROR && signedOut.error.value == "unknown") { "signed out, it reports an error: ${signedOut.error.value}" }
}

fun main() {
    testTokenEndpointHttpsAtUse()
    testUrlConnectionTransport()
    testSignInRehydrateRefresh()
    testFailures()
    testLateResultAndLogout()
    testRehydrationGuards()
    testKeyRotation()
    testConcurrentRefreshSharesOneRequest()
    testSessionKeyedByIssuer()
    testSharedRedirectUri()
    testRefreshDoesNotDiscardSignIn()
    testOneRefreshPerStoredSession()
    testStaleRefreshNotReused()
    testDisposedInstanceReclaims()
    testTransientRefreshKeepsSession()
    testExpiredSessionAndFreshToken()
    testAdoptOnlySameUser()
    testInvalidRedirectUriRefusedAtConstruction()
    testClaimTakenOnActivate()
    testRotatedTokenKeptWhenKeysUnavailable()
    testNoAdoptionWithoutSubject()
    testOpenidSessionWithoutSubjectNotRestored()
    testDiscoveryRequiresJwksUri()
    testIdentityRefusalBeforeVerification()
    testLogoutHintKeptAcrossRefresh()
    testExpiredTokenNeverExposed()
    testFreshAccessTokenRefusesMainThread()
    testSignOutRevokesTokens()
    testSignOutReachesOtherInstances()
    testSignOutRevokesEveryInstancesTokens()
    testTokensLandingAfterSignOutAreRevoked()
    testSignOutStaysInItsStore()
    testCommitAndSignOutAreOneStep()
    testUnansweredCallbackChangesNothing()
    testPendingCallbackCompletes()
    testCallbackDeliveredTwice()
    testCallbackCanBeRetried()
    testCallbackOvertakenDuringDiscovery()
    testSignOutEndsSignInsAtTheProvider()
    testSignOutBeforeTheProviderIsAsked()
    testSignOutEndsSignInsOfOtherInstances()
    testCallbackWithThrowingStore()
    testSignOutWhileASignInIsStored()
    testTwoClientsStartAtOnce()
    testSignOutBeforeTheLaunchRefresh()
    println("[PyreonOidcAuthTest] all smoke tests passed")
}
