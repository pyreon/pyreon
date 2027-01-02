// Smoke tests for the PyreonRuntime Swift package scaffold.
//
// These are NOT functional tests — they only verify the package's
// public symbols are reachable and the package builds + links + tests
// cleanly. Once the runtime grows real surface (effect bridging,
// token tables, ViewModifier types), per-file functional tests
// land alongside.

import XCTest
@testable import PyreonRuntime

final class PyreonRuntimeTests: XCTestCase {
    func testChartLocaleFormattersMatchWebDefaults() throws {
        XCTAssertEqual(pyreonLocaleNumberFormatter("en-US")(1234.5), "1,234.5")
        XCTAssertEqual(pyreonLocaleDateFormatter("en-US")(1_704_153_600_000), "Jan 2")
        XCTAssertEqual(pyreonLocaleNumberFormatter("not_a_locale")(.infinity), "")
        XCTAssertEqual(pyreonLocaleDateFormatter("not_a_locale")(.nan), "")
    }

    /// The `PyreonTokens` namespace is reachable + carries the
    /// placeholder version constant. PR 7a replaces the version
    /// with real token tables.
    func testPyreonTokensIsReachable() throws {
        XCTAssertEqual(PyreonTokens.version, "0.0.0-phase0-scaffold")
    }

    /// The `PyreonReactivity` namespace is reachable + carries the
    /// runtime-name constant. Real reactive helpers land in later PRs.
    func testPyreonReactivityIsReachable() throws {
        XCTAssertEqual(
            PyreonReactivity.runtimeName,
            "@pyreon/native-runtime-swift"
        )
    }

    /// The `PyreonStylable` protocol exists and has its default
    /// `pyreonSource` implementation. PR 7b will use this protocol
    /// for emitter-generated ViewModifier types.
    func testPyreonStylableDefaultImpl() throws {
        struct DummyStylable: PyreonStylable {}
        XCTAssertEqual(DummyStylable.pyreonSource, "(unspecified)")
    }

    /// A conforming type that overrides `pyreonSource` (the shape
    /// the styler emitter will produce). Locks the override pattern
    /// as part of the contract.
    func testPyreonStylableOverridden() throws {
        struct CustomStylable: PyreonStylable {
            static let pyreonSource = "Button.primary.medium"
        }
        XCTAssertEqual(CustomStylable.pyreonSource, "Button.primary.medium")
    }

    // MARK: - PyreonHttp (richer requests for the useFetch fetcher)
    //
    // These cover the PURE request builders + `buildURLRequest` + response
    // helpers. The real `URLSession` `send(_:)` compiles under `swift build`
    // but a live round-trip is integration/device territory, NOT asserted
    // here — the same "real edge constructed, not asserted" boundary the
    // other runtime services use.

    /// `.get` builds a GET with headers + no body.
    func testPyreonHttpGetBuilder() throws {
        let r = PyreonHttpRequest.get("https://api/x", headers: ["Accept": "application/json"])
        XCTAssertEqual(r.method, .get)
        XCTAssertEqual(r.url, "https://api/x")
        XCTAssertEqual(r.headers["Accept"], "application/json")
        XCTAssertNil(r.body)
        XCTAssertEqual(r.method.rawValue, "GET")
    }

    /// `.post(jsonBody:)` sets `Content-Type: application/json`.
    func testPyreonHttpPostJsonSetsContentType() throws {
        let body = Data("{\"a\":1}".utf8)
        let r = PyreonHttpRequest.post("https://api/x", jsonBody: body)
        XCTAssertEqual(r.method, .post)
        XCTAssertEqual(r.body, body)
        XCTAssertEqual(r.headers["Content-Type"], "application/json")
    }

    /// `.post(jsonBody:)` does NOT overwrite an existing content-type
    /// (case-insensitive).
    func testPyreonHttpPostJsonHonorsExistingContentType() throws {
        let r = PyreonHttpRequest.post(
            "https://api/x",
            jsonBody: Data(),
            headers: ["content-type": "application/vnd.api+json"]
        )
        XCTAssertEqual(r.headers["content-type"], "application/vnd.api+json")
        XCTAssertNil(r.headers["Content-Type"])
    }

    /// `buildURLRequest` wires method + headers + body onto a `URLRequest`.
    // `@pyreon/http`'s `timeout` lowers to `timeoutMs`; with none the platform default stays.
    func testTimeoutMsBecomesTheURLRequestDeadline() throws {
        let timed = try XCTUnwrap(PyreonHttp.buildURLRequest(PyreonHttpRequest(url: "https://e.x/a", timeoutMs: 500)))
        XCTAssertEqual(timed.timeoutInterval, 0.5, accuracy: 0.0001)
        let plain = try XCTUnwrap(PyreonHttp.buildURLRequest(PyreonHttpRequest(url: "https://e.x/a")))
        XCTAssertEqual(plain.timeoutInterval, URLRequest(url: URL(string: "https://e.x/a")!).timeoutInterval)
    }

    func testPyreonHttpBuildURLRequest() throws {
        let body = Data("payload".utf8)
        let req = PyreonHttpRequest(
            method: .put,
            url: "https://api/x",
            headers: ["Authorization": "Bearer t"],
            body: body
        )
        let urlRequest = try XCTUnwrap(PyreonHttp.buildURLRequest(req))
        XCTAssertEqual(urlRequest.httpMethod, "PUT")
        XCTAssertEqual(urlRequest.value(forHTTPHeaderField: "Authorization"), "Bearer t")
        XCTAssertEqual(urlRequest.httpBody, body)
        XCTAssertEqual(urlRequest.url?.absoluteString, "https://api/x")
    }

    // NOTE: there is intentionally no unit test for the `.invalidURL` error
    // path. Modern Foundation's `URL(string:)` percent-encodes nearly any
    // input (e.g. "not a valid url" → "not%20a%20valid%20url") rather than
    // returning nil, so the nil branch isn't reliably triggerable across
    // Foundation versions — a test for it would assert Foundation's leniency,
    // not Pyreon code. The `.invalidURL` guard stays in the API as a
    // defensive measure for platforms/inputs where `URL(string:)` does fail.

    /// Response helpers: `isOK` (2xx), `text` (UTF-8), `decode` (JSON).
    func testPyreonHttpResponseHelpers() throws {
        XCTAssertTrue(PyreonHttpResponse(status: 200).isOK)
        XCTAssertTrue(PyreonHttpResponse(status: 204).isOK)
        XCTAssertFalse(PyreonHttpResponse(status: 404).isOK)
        XCTAssertFalse(PyreonHttpResponse(status: 500).isOK)

        let textRes = PyreonHttpResponse(status: 200, body: Data("hello".utf8))
        XCTAssertEqual(textRes.text, "hello")

        struct User: Decodable, Equatable { let id: Int; let name: String }
        let jsonRes = PyreonHttpResponse(
            status: 200,
            body: Data("{\"id\":7,\"name\":\"x\"}".utf8)
        )
        XCTAssertEqual(try jsonRes.decode(User.self), User(id: 7, name: "x"))
    }

    // MARK: - PyreonHttp client middleware (the lowered `use: [...]` array)
    //
    // Mirrors the Kotlin PyreonHttpTest smokes; the cross-language parity
    // against the WEB middleware is native-http-middleware-parity.test.ts.

    /// One entry per attempt: a status, or -1 for a thrown network error.
    private final class Scripted {
        let script: [Int]
        let headers: [String: String]
        var seen: [PyreonHttpRequest] = []
        init(_ script: Int..., headers: [String: String] = [:]) {
            self.script = script
            self.headers = headers
        }
        func send(_ request: PyreonHttpRequest) throws -> PyreonHttpResponse {
            let step = script[min(seen.count, script.count - 1)]
            seen.append(request)
            if step < 0 { throw URLError(.notConnectedToInternet) }
            return PyreonHttpResponse(status: step, headers: headers)
        }
    }

    private final class Recorder {
        var sleeps: [Double] = []
        var lines: [String] = []
        func env(debug: Bool = true, now: Double = 0) -> PyreonHttpPipelineEnv {
            PyreonHttpPipelineEnv(
                sleep: { self.sleeps.append($0) },
                random: { 0.5 },
                now: { now },
                log: { line, _ in self.lines.append(line) },
                isDebug: debug
            )
        }
    }

    // MARK: - PyreonHttpMessageError (`@pyreon/feature`'s error contract; the Kotlin twin runs the same cases)

    func testMessageErrorReadsTheBody() {
        func err(_ status: Int, _ body: String) -> PyreonHttpMessageError {
            PyreonHttpResponse(status: status, body: Data(body.utf8)).messageError(method: "PUT", url: "https://a.dev/todos/a b")
        }
        let plain = err(500, "")
        XCTAssertEqual(plain, PyreonHttpMessageError(message: "PUT https://a.dev/todos/a b failed: 500", status: 500))
        XCTAssertEqual(err(422, #"{"message":"Title is required"}"#).message, "Title is required")
        XCTAssertEqual(err(400, #"{"message":""}"#).message, "PUT https://a.dev/todos/a b failed: 400", "an empty message is falsy")
        XCTAssertEqual(err(400, #"{"message":7}"#).message, "PUT https://a.dev/todos/a b failed: 400", "a non-string message is not read")
        XCTAssertEqual(err(400, "<html>oops</html>").message, "PUT https://a.dev/todos/a b failed: 400")
        XCTAssertEqual(err(400, #"{"message":"x",}"#).message, "PUT https://a.dev/todos/a b failed: 400", "invalid JSON keeps the default")
        XCTAssertEqual(err(400, #"{"message":"a","message":"b"}"#).message, "b", "a duplicate key keeps its LAST value")
        XCTAssertEqual(err(400, #"{"message":"caf\u00e9 \"q\" \ud83d\ude42"}"#).message, "café \"q\" 🙂")
        XCTAssertEqual(err(422, #"{"message":"Invalid","errors": {"title" : ["required"]} }"#).errors, #"{"title" : ["required"]}"#)
        XCTAssertNil(err(422, #"{"errors":0}"#).errors)
        XCTAssertNil(err(422, #"{"errors":false}"#).errors)
        XCTAssertEqual(err(422, #"[{"message":"x"}]"#).message, "PUT https://a.dev/todos/a b failed: 422")
        XCTAssertEqual(String(describing: plain), "Error: PUT https://a.dev/todos/a b failed: 500")
        XCTAssertEqual((plain as Error as? LocalizedError)?.errorDescription, plain.message, "error.message reads the message")
        // The plain status error reads as the Kotlin twin's message does.
        XCTAssertEqual((PyreonHttpError.badStatus(404) as Error as? LocalizedError)?.errorDescription, "HTTP 404")
        XCTAssertEqual((PyreonHttpError.invalidURL("x") as Error as? LocalizedError)?.errorDescription, "invalid url: x")
    }

    func testMiddlewareRejectThrowsTheBuiltError() async throws {
        let ok = try await PyreonHttpPipeline.run(
            PyreonHttpRequest.get("https://a.dev/x"),
            middleware: [.reject { $0.messageError(method: "GET", url: "https://a.dev/x") }],
            env: Recorder().env()
        ) { _ in PyreonHttpResponse(status: 204) }
        XCTAssertEqual(ok.status, 204, "a 2xx passes through")
        do {
            _ = try await PyreonHttpPipeline.run(
                PyreonHttpRequest.get("https://a.dev/x"),
                middleware: [.reject { $0.messageError(method: "GET", url: "https://a.dev/x") }],
                env: Recorder().env()
            ) { _ in PyreonHttpResponse(status: 404, body: Data(#"{"message":"Not here"}"#.utf8)) }
            XCTFail("a non-2xx must throw")
        } catch let e as PyreonHttpMessageError {
            XCTAssertEqual(e, PyreonHttpMessageError(message: "Not here", status: 404))
        }
    }

    // MARK: - `@pyreon/http`'s HttpError and `useFetch`'s error (the web corpus runs in native-query-web-parity.test.ts)

    func testHttpErrorIsTheWebHttpError() {
        let e = PyreonHttpResponse(status: 404, body: Data(#"{"message":"ignored"}"#.utf8))
            .httpError(method: "GET", url: "https://u:p@a.dev/users/1?token=s#f")
        XCTAssertEqual(e.message, "[Pyreon] GET https://a.dev/users/1 \u{2014} HTTP 404", "redacted, the body not read")
        XCTAssertEqual(e.name, "ClientError")
        XCTAssertEqual(e.status, 404)
        XCTAssertEqual(String(describing: e), "ClientError: [Pyreon] GET https://a.dev/users/1 \u{2014} HTTP 404")
        XCTAssertEqual(PyreonHttpResponse(status: 503).httpError(method: "POST", url: "/x").name, "ServerError")
        XCTAssertEqual(PyreonHttpResponse(status: 302).httpError(method: "POST", url: "/x").name, "HttpError")
        let f = PyreonHttpResponse(status: 500).fetchError(url: "https://a.dev/x?q=1")
        XCTAssertEqual(f.message, "[Pyreon] useFetch https://a.dev/x?q=1: HTTP 500", "useFetch names the url as written")
        XCTAssertEqual((f as Error as? LocalizedError)?.errorDescription, f.message)
    }

    func testIsNoContentIsTheHttpJsonRule() {
        for status in [204, 205, 304] {
            XCTAssertTrue(PyreonHttpResponse(status: status, body: Data("{}".utf8)).isNoContent, "\(status) carries no body")
        }
        XCTAssertTrue(PyreonHttpResponse(status: 200).isNoContent, "an empty body")
        XCTAssertFalse(PyreonHttpResponse(status: 200, body: Data("null".utf8)).isNoContent)
    }

    func testMiddlewareThrowHttpErrorsNamesTheSentRequest() async throws {
        let ok = try await PyreonHttpPipeline.run(
            PyreonHttpRequest.get("https://a.dev/x"),
            middleware: [.throwHttpErrors],
            env: Recorder().env()
        ) { _ in PyreonHttpResponse(status: 204) }
        XCTAssertEqual(ok.status, 204, "a 2xx passes through")
        do {
            // Outermost, as the lowered requests place it: the bearer layer inside has run, and the URL is the sent one.
            _ = try await PyreonHttpPipeline.run(
                PyreonHttpRequest(method: .delete, url: "https://a.dev/api/u/1?x=1"),
                middleware: [.throwHttpErrors, .bearer(baseUrl: "https://a.dev/api", crossOrigin: false, token: { "t" })],
                env: Recorder().env()
            ) { _ in PyreonHttpResponse(status: 500) }
            XCTFail("a non-2xx must throw")
        } catch let e as PyreonHttpMessageError {
            XCTAssertEqual(e, PyreonHttpMessageError(message: "[Pyreon] DELETE https://a.dev/api/u/1 \u{2014} HTTP 500", status: 500, name: "ServerError"))
        }
    }

    func testMiddlewareBearerReplacesAuthorizationOnce() async throws {
        let t = Scripted(200)
        var reads = 0
        let res = try await PyreonHttpPipeline.run(
            PyreonHttpRequest.get("https://a.dev/api/u", headers: ["Authorization": "old"]),
            middleware: [.bearer(baseUrl: "https://a.dev/api", crossOrigin: false, token: { reads += 1; return "tok" })],
            env: Recorder().env()
        ) { try t.send($0) }
        XCTAssertEqual(res.status, 200)
        XCTAssertEqual(t.seen.first?.headers, ["authorization": "Bearer tok"])
        XCTAssertEqual(reads, 1)
    }

    func testMiddlewareBearerNilOrEmptyTokenSendsNoHeader() async throws {
        for token in [nil, ""] as [String?] {
            let t = Scripted(200)
            _ = try await PyreonHttpPipeline.run(
                PyreonHttpRequest.get("/api/u"),
                middleware: [.bearer(baseUrl: "/api", crossOrigin: false, token: { token })],
                env: Recorder().env()
            ) { try t.send($0) }
            XCTAssertEqual(t.seen.first?.headers, [:])
        }
    }

    func testMiddlewareBearerStaysOnBaseOrigin() async throws {
        let t = Scripted(200)
        _ = try await PyreonHttpPipeline.run(
            PyreonHttpRequest.get("https://evil.dev/x"),
            middleware: [.bearer(baseUrl: "https://a.dev/api", crossOrigin: false, token: { "tok" })],
            env: Recorder().env()
        ) { try t.send($0) }
        XCTAssertEqual(t.seen.first?.headers, [:])
    }

    func testMiddlewareRetryReplaysWithBackoff() async throws {
        let t = Scripted(503, 503, 200)
        let r = Recorder()
        let res = try await PyreonHttpPipeline.run(
            PyreonHttpRequest.get("/api/u"), middleware: [.retry(PyreonRetryPolicy())], env: r.env()
        ) { try t.send($0) }
        XCTAssertEqual(res.status, 200)
        XCTAssertEqual(t.seen.count, 3)
        XCTAssertEqual(r.sleeps, [750, 1500])
    }

    func testMiddlewareRetryLimitPostAndRetryAfter() async throws {
        let t = Scripted(500)
        let res = try await PyreonHttpPipeline.run(
            PyreonHttpRequest.get("/x"), middleware: [.retry(PyreonRetryPolicy(limit: 1))], env: Recorder().env()
        ) { try t.send($0) }
        XCTAssertEqual(res.status, 500)
        XCTAssertEqual(t.seen.count, 2)

        let post = Scripted(503)
        _ = try await PyreonHttpPipeline.run(
            PyreonHttpRequest.post("/x", body: Data()), middleware: [.retry(PyreonRetryPolicy())], env: Recorder().env()
        ) { try post.send($0) }
        XCTAssertEqual(post.seen.count, 1, "POST is never replayed")

        let r = Recorder()
        let after = Scripted(429, 200, headers: ["Retry-After": "2"])
        _ = try await PyreonHttpPipeline.run(
            PyreonHttpRequest.get("/x"),
            middleware: [.retry(PyreonRetryPolicy(limit: 1, maxDelay: 1500))],
            env: r.env()
        ) { try after.send($0) }
        XCTAssertEqual(r.sleeps, [1500])
        XCTAssertEqual(PyreonHttpPipeline.parseRetryAfter("Thu, 01 Jan 1970 00:00:10 GMT", now: 4000), 6000)
        XCTAssertNil(PyreonHttpPipeline.parseRetryAfter("soon", now: 0))
    }

    func testMiddlewareRetryNetworkErrorsAndCancellation() async throws {
        let t = Scripted(-1, 200)
        let res = try await PyreonHttpPipeline.run(
            PyreonHttpRequest.get("/x"), middleware: [.retry(PyreonRetryPolicy())], env: Recorder().env()
        ) { try t.send($0) }
        XCTAssertEqual(res.status, 200)

        var attempts = 0
        do {
            _ = try await PyreonHttpPipeline.run(
                PyreonHttpRequest.get("/x"), middleware: [.retry(PyreonRetryPolicy())], env: Recorder().env()
            ) { _ in attempts += 1; throw CancellationError() }
            XCTFail("cancellation must propagate")
        } catch is CancellationError {
            XCTAssertEqual(attempts, 1, "a cancelled request is never retried")
        }
    }

    func testMiddlewareRetryNeverReplaysATimeout() async throws {
        // The platform's own timeout (no `timeoutMs`, so no call deadline: that one is PyreonHttpDeadlineTests').
        var attempts = 0
        do {
            _ = try await PyreonHttpPipeline.run(
                PyreonHttpRequest(url: "/x"), middleware: [.retry(PyreonRetryPolicy())], env: Recorder().env()
            ) { _ in attempts += 1; throw URLError(.timedOut) }
            XCTFail("a timeout must propagate")
        } catch let error as URLError {
            XCTAssertEqual(error.code, .timedOut)
            XCTAssertEqual(attempts, 1, "a timed-out request is never retried, as on the web")
        }
    }

    func testMiddlewareOrderIsAnOnionAndLoggerRedacts() async throws {
        var reads = 0
        let t = Scripted(503, 200)
        _ = try await PyreonHttpPipeline.run(
            PyreonHttpRequest.get("/api/x"),
            middleware: [.retry(PyreonRetryPolicy()), .bearer(baseUrl: "/api", crossOrigin: false, token: { reads += 1; return "t\(reads)" })],
            env: Recorder().env()
        ) { try t.send($0) }
        XCTAssertEqual(t.seen.map { $0.headers["authorization"] }, ["Bearer t1", "Bearer t2"])

        let r = Recorder()
        _ = try await PyreonHttpPipeline.run(
            PyreonHttpRequest.get("https://u:p@a.dev/x?token=s#f"), middleware: [.logger(production: false)], env: r.env()
        ) { _ in PyreonHttpResponse(status: 204) }
        XCTAssertEqual(r.lines, ["[Pyreon] http GET https://a.dev/x → 204"])

        let quiet = Recorder()
        _ = try await PyreonHttpPipeline.run(
            PyreonHttpRequest.get("/x"), middleware: [.logger(production: false)], env: quiet.env(debug: false)
        ) { _ in PyreonHttpResponse(status: 200) }
        XCTAssertEqual(quiet.lines, [])
    }


    /// The shared schema types every emitted schema struct throws / returns.
    /// Declared once in the runtime so two schema-bearing modules in one
    /// target cannot both declare them.
    func testPyreonSchemaTypes() throws {
        let e: Error = PyreonSchemaError.constraintViolation(field: "name", rule: "min length 2")
        guard case let PyreonSchemaError.constraintViolation(field, rule)? = e as? PyreonSchemaError else {
            return XCTFail("expected constraintViolation")
        }
        XCTAssertEqual(field, "name")
        XCTAssertEqual(rule, "min length 2")
        let ok = PyreonParseResult(success: true, data: 3)
        XCTAssertTrue(ok.success)
        XCTAssertEqual(ok.data, 3)
        let bad = PyreonParseResult<Int>(success: false, data: nil)
        XCTAssertFalse(bad.success)
        XCTAssertNil(bad.data)
    }

    /// A typed value becomes the `[String: Any]` an emitted schema reads —
    /// through its own Codable encoding, with booleans as Swift `Bool` and
    /// numbers keeping NSNumber's JS-like bridging.
    func testPyreonSchemaInputFromTypedValue() throws {
        struct Owner: Codable { var email: String }
        struct Pet: Codable {
            var name: String
            var age: Int
            var weight: Double
            var ok: Bool
            var tags: [String]
            var owner: Owner
            var nick: String?
        }
        let input = pyreonSchemaInput(Pet(
            name: "Rex", age: 3, weight: 3.5, ok: true, tags: ["a"], owner: Owner(email: "a@b.co"), nick: nil
        ))
        XCTAssertEqual(input["name"] as? String, "Rex")
        XCTAssertEqual(input["age"] as? Int, 3)
        XCTAssertNil(input["weight"] as? Int, "3.5 is not an Int, as in JS")
        XCTAssertEqual(input["weight"] as? Double, 3.5)
        XCTAssertEqual(input["ok"] as? Bool, true)
        XCTAssertNil(input["ok"] as? Int, "a Bool must not pass as a number")
        XCTAssertEqual(input["tags"] as? [String], ["a"])
        XCTAssertEqual((input["owner"] as? [String: Any])?["email"] as? String, "a@b.co")
        XCTAssertNil(input["nick"], "a nil property no rule names is an absent key: its kind is not proven")
        let literal: [String: Any] = ["a": 1]
        XCTAssertEqual(pyreonSchemaInput(literal)["a"] as? Int, 1)
    }

    /// The encoder marks every nil MEMBER (a struct's `T?` property, a map's nil value) as `PyreonTypedNil`, at every
    /// depth, for the emit's rules to settle; with no rule each is an absent key, never a marker a reader sees. A nil
    /// array element, or a nil on its own, is a JSON `null`.
    func testPyreonSchemaInputSettlesTypedNils() throws {
        struct Inner: Codable { var tag: String? }
        struct Outer: Codable {
            var inner: Inner
            var list: [Inner]
            var values: [String: String?]
            var maybe: [String?]
            var small: Int8
            var ratio: Float
            var link: URL
        }
        let input = pyreonSchemaInput(Outer(
            inner: Inner(tag: nil),
            list: [Inner(tag: nil), Inner(tag: "x")],
            values: ["a": nil, "b": "c"],
            maybe: [nil, "y"],
            small: 7,
            ratio: 0.5,
            link: URL(string: "https://a.dev/x")!
        ))
        XCTAssertNotNil(input["inner"] as? [String: Any])
        XCTAssertNil((input["inner"] as? [String: Any])?["tag"])
        let list = input["list"] as? [[String: Any]]
        XCTAssertNil(list?[0]["tag"])
        XCTAssertEqual(list?[1]["tag"] as? String, "x")
        let values = input["values"] as? [String: Any]
        XCTAssertNil(values?["a"], "a nil map value no rule names is absent, as Kotlin's reader makes it")
        let marked = pyreonSchemaEncoded(Outer(inner: Inner(tag: nil), list: [], values: ["a": nil], maybe: [], small: 1, ratio: 1, link: URL(string: "https://a.dev")!)) as? [String: Any]
        XCTAssertTrue((marked?["inner"] as? [String: Any])?["tag"] is PyreonTypedNil, "encoded, a nil property is marked for the rules")
        XCTAssertTrue((marked?["values"] as? [String: Any])?["a"] is PyreonTypedNil, "and so is a nil map value")
        XCTAssertEqual(values?["b"] as? String, "c")
        let maybe = input["maybe"] as? [Any]
        XCTAssertTrue(maybe?[0] is NSNull, "a nil array element is a JSON null")
        XCTAssertEqual(maybe?[1] as? String, "y")
        XCTAssertEqual(input["small"] as? Int, 7, "every number type is a leaf (no recursion through encode(to:))")
        XCTAssertEqual(input["ratio"] as? Double, 0.5)
        XCTAssertEqual(input["link"] as? String, "https://a.dev/x", "a URL is its string, as JSONEncoder writes it")
        XCTAssertTrue(pyreonSchemaValue(Optional<String>.none) is NSNull, "a nil on its own is a JSON null")
    }

    /// What a typed value's nil property is, as the emit read it from the TypeScript type: an absent key (`f?: T`), a
    /// JSON `null` (`f: T | null`), or, with no rule (typed both), an absent key, through nested structs and lists of
    /// them; and a literal's `T | undefined` entries left out when nil.
    func testPyreonSchemaNilRules() throws {
        struct Inner: Codable { var a: String?; var b: String?; var c: String? }
        struct Outer: Codable { var x: String?; var inner: Inner; var list: [Inner] }
        let value = Outer(x: nil, inner: Inner(a: nil, b: nil, c: nil), list: [Inner(a: nil, b: "q", c: nil)])
        let innerRules = PyreonSchemaNils(absent: ["a"], nulls: ["b"])
        let input = pyreonSchemaInput(value, nils: PyreonSchemaNils(nulls: ["x"], nested: ["inner": innerRules, "list": innerRules]))
        XCTAssertTrue(input["x"] is NSNull)
        let inner = input["inner"] as? [String: Any]
        XCTAssertNil(inner?["a"], "an `a?: T` property left out is an absent key")
        XCTAssertTrue(inner?["b"] is NSNull, "a `b: T | null` property holding null is a JSON null")
        XCTAssertNil(inner?["c"], "a property typed both is not proven null: an absent key")
        XCTAssertFalse(inner?.keys.contains("c") ?? true)
        let first = (input["list"] as? [[String: Any]])?.first
        XCTAssertNil(first?["a"])
        XCTAssertEqual(first?["b"] as? String, "q")
        let none: String? = nil
        // Only the keys named `undefined` hold the marker when nil; any other nil entry is a JSON null (as in Kotlin).
        let literal = pyreonSchemaWithUndefined(["id": "i", "gone": none.map { $0 as Any }, "kept": NSNull(), "nulled": none.map { $0 as Any }], ["gone"])
        XCTAssertEqual(Set(literal.keys), ["id", "gone", "kept", "nulled"])
        XCTAssertTrue(literal["gone"] is PyreonUndefined)
        XCTAssertTrue(literal["nulled"] is NSNull)
        // An object field reads `undefined` as an absent key; a record reader finds no value in it.
        XCTAssertTrue(pyreonSchemaAbsent(literal, "gone"))
        XCTAssertTrue(pyreonSchemaAbsent(literal, "missing"))
        XCTAssertFalse(pyreonSchemaAbsent(literal, "nulled"))
        XCTAssertNil(pyreonSchemaPresent(literal, "gone", acceptsNull: false))
        XCTAssertFalse(pyreonSchemaIsNull(PyreonUndefined()))
        if case .missing = PyreonSchemaError.failedRead(literal, "gone", expected: "String") {} else { XCTFail("undefined reads as missing") }
        // A Record's values: `each` applies the rules to every value (here a record of structs inside a struct).
        struct Holder: Codable { var byId: [String: Inner] }
        let record = pyreonSchemaInput(Holder(byId: ["k": Inner(a: nil, b: nil, c: nil)]), nils: PyreonSchemaNils(nested: ["byId": PyreonSchemaNils(each: innerRules)]))
        let k = (record["byId"] as? [String: Any])?["k"] as? [String: Any]
        XCTAssertNil(k?["a"], "a record value's `a?: T` left out is an absent key")
        XCTAssertTrue(k?["b"] is NSNull, "a record value's `b: T | null` holding null is a JSON null")
        XCTAssertNil(k?["c"])
        // A Record's nil VALUE: `null` → a JSON null, anything else → `undefined`.
        let nulled = PyreonSchemaNils(nilValues: "null").apply(["a": NSNull(), "b": PyreonTypedNil(), "c": "x"]) as? [String: Any]
        XCTAssertTrue(nulled?["a"] is NSNull && nulled?["b"] is NSNull)
        let undefined = PyreonSchemaNils(nilValues: "absent").apply(["a": NSNull(), "c": "x"]) as? [String: Any]
        XCTAssertTrue(undefined?["a"] is PyreonUndefined)
        XCTAssertEqual(undefined?["c"] as? String, "x")
        let either = PyreonSchemaNils(nilValues: "either").apply(["a": NSNull()]) as? [String: Any]
        XCTAssertTrue(either?["a"] is PyreonUndefined, "an unproven nil value is `undefined`")
        // An untyped value: a boxed nil optional is `undefined` (not proven null), a boxed value unwraps, a JSON null stays.
        let boxedNil: Any = Optional<String>.none as Any
        XCTAssertTrue(pyreonSchemaUntyped(boxedNil) is PyreonUndefined)
        XCTAssertTrue(pyreonSchemaUntyped(nil) is PyreonUndefined)
        XCTAssertTrue(pyreonSchemaUntyped(NSNull()) is NSNull)
        XCTAssertEqual(pyreonSchemaUntyped(Optional("v") as Any) as? String, "v")
        XCTAssertNil(pyreonSchemaOptional(boxedNil))
        XCTAssertNil(pyreonSchemaOptional(nil))
        XCTAssertEqual(pyreonSchemaOptional(Optional(Optional("v")) as Any) as? String, "v")
    }

    /// An object literal with spreads, merged in source order: a later key replaces an earlier one, a part that is not a
    /// dictionary (a nil spread, a value) adds nothing, every nil marker passes through as it is, and a nested
    /// dictionary is replaced whole, never merged.
    func testPyreonSchemaSpread() throws {
        let merged = pyreonSchemaSpread([
            ["id": "a", "tag": "x", "box": ["k": "1", "j": "2"] as [String: Any]] as [String: Any],
            NSNull(),
            PyreonUndefined(),
            "not a map",
            ["id": "b", "u": PyreonUndefined(), "n": NSNull(), "t": PyreonTypedNil(), "box": ["k": "3"] as [String: Any]] as [String: Any],
        ])
        XCTAssertEqual(merged["id"] as? String, "b", "a later key wins")
        XCTAssertEqual(merged["tag"] as? String, "x", "a key only an earlier part writes stays")
        XCTAssertTrue(merged["u"] is PyreonUndefined)
        XCTAssertTrue(merged["n"] is NSNull)
        XCTAssertTrue(merged["t"] is PyreonTypedNil)
        let box = merged["box"] as? [String: Any]
        XCTAssertEqual(box?["k"] as? String, "3")
        XCTAssertNil(box?["j"], "a nested dictionary is replaced, not merged")
        XCTAssertEqual(Set(merged.keys), ["id", "tag", "u", "n", "t", "box"])
        XCTAssertTrue(pyreonSchemaSpread([NSNull(), PyreonUndefined()]).isEmpty, "spreading nils adds nothing")
        // An explicit `undefined` replaces an earlier value, as on the web.
        XCTAssertTrue(pyreonSchemaSpread([["tag": "x"] as [String: Any], ["tag": PyreonUndefined()] as [String: Any]])["tag"] is PyreonUndefined)
    }

    /// Reading a field: what an optional field holds, and the error a failed read reports.
    func testPyreonSchemaFieldReads() throws {
        let input: [String: Any] = ["n": NSNull(), "v": "x"]
        XCTAssertNil(pyreonSchemaPresent(input, "absent", acceptsNull: false))
        XCTAssertNil(pyreonSchemaPresent(input, "n", acceptsNull: true))
        XCTAssertTrue(pyreonSchemaPresent(input, "n", acceptsNull: false) is NSNull, "a null the field rejects is returned, to fail its type check")
        XCTAssertEqual(pyreonSchemaPresent(input, "v", acceptsNull: true) as? String, "x")
        XCTAssertTrue(pyreonSchemaIsNull(NSNull()) && !pyreonSchemaIsNull("x"))
        // A nil whole input is not an object: it fails with no field, as the web's does.
        XCTAssertEqual(try pyreonSchemaObject(input)["v"] as? String, "x")
        XCTAssertThrowsError(try pyreonSchemaObject(nil)) { e in
            if case let .wrongType(field, expected)? = e as? PyreonSchemaError { XCTAssertEqual(field, ""); XCTAssertEqual(expected, "object") } else { XCTFail("\(e)") }
        }

        XCTAssertEqual(PyreonSchemaError.failedRead(input, "absent", expected: "String").localizedDescription, "Field 'absent' is missing (expected String)")
        XCTAssertEqual(PyreonSchemaError.failedRead(input, "n", expected: "String").localizedDescription, "Field 'n' has the wrong type (expected String)")
        XCTAssertEqual(
            PyreonSchemaError.missing(field: "tag", expected: "String", nullable: true).localizedDescription,
            "Field 'tag' is missing (expected String or null): .nullable() accepts null but still requires the key; use .nullish() to also accept it absent"
        )
    }
}

/// Tiny mutable-reference-type flag so a `@Sendable` `onChange` closure
/// (Swift 6 mode) can mutate it. Reference-type mutation through a
/// closure-captured `let` binding is Sendable-clean. Used only by the
/// `IsMonitoringIsNotObservable` / `IsOnlineIsObservable` test pair
/// where var-capture would trip `#SendableClosureCaptures` warnings.
/// Marked `@unchecked Sendable` because `Bool` IS Sendable; the class
/// wrapper is the only thing that needs the brand. Tests run
/// single-threaded so atomicity is not a concern.
final class ObservationFlag: @unchecked Sendable {
    var fired: Bool = false
}
