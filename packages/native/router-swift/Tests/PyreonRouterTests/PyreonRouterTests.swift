// Smoke tests for the PyreonRouter Swift package scaffold.
//
// These exercise the imperative router surface (push / replace / back /
// reset / params) — pure-model tests, no SwiftUI rendering required.
// Per the @pyreon/native-runtime-swift convention, View-level rendering
// tests defer to per-feature PRs that introduce real route handling.

import SwiftUI  // A4: tests construct RouteRecord with `{ AnyView(EmptyView()) }` components
import XCTest
@testable import PyreonRouter

@available(iOS 17.0, macOS 14.0, *)
final class PyreonRouterTests: XCTestCase {
    /// Fresh router starts with an empty path stack — NavigationStack's
    /// root view is whatever the host passes as its content.
    func testInitialStackIsEmpty() throws {
        let router = PyreonRouter()
        XCTAssertEqual(router.path, [])
        XCTAssertEqual(router.currentPath, "/")
    }

    /// `push(_:)` appends to the stack and updates `currentPath`.
    func testPushAppendsToStack() throws {
        let router = PyreonRouter()
        router.push("/users")
        XCTAssertEqual(router.path, ["/users"])
        XCTAssertEqual(router.currentPath, "/users")

        router.push("/users/123")
        XCTAssertEqual(router.path, ["/users", "/users/123"])
        XCTAssertEqual(router.currentPath, "/users/123")
    }

    /// `replace(_:)` overwrites the top-of-stack. Used for redirects
    /// where the source page shouldn't be in the back history (login
    /// → dashboard transitions).
    func testReplaceOverwritesTopOfStack() throws {
        let router = PyreonRouter(initialPath: ["/login"])
        router.replace("/dashboard")
        XCTAssertEqual(router.path, ["/dashboard"])
        XCTAssertEqual(router.currentPath, "/dashboard")
    }

    /// `replace(_:)` on an empty stack acts like `push(_:)` — the
    /// host's root view is replaced by the new top-of-stack. Matches
    /// the web side's behaviour.
    func testReplaceOnEmptyStackPushes() throws {
        let router = PyreonRouter()
        router.replace("/home")
        XCTAssertEqual(router.path, ["/home"])
    }

    /// `back()` pops the top-of-stack. NavigationStack handles the
    /// animation; the model just shrinks.
    func testBackPopsTopOfStack() throws {
        let router = PyreonRouter(initialPath: ["/home", "/users", "/users/123"])
        router.back()
        XCTAssertEqual(router.path, ["/home", "/users"])
        XCTAssertEqual(router.currentPath, "/users")
    }

    /// `back()` on an empty stack is a no-op — there's nothing to
    /// pop back to (NavigationStack root view).
    func testBackOnEmptyStackIsNoOp() throws {
        let router = PyreonRouter()
        router.back()
        XCTAssertEqual(router.path, [])
    }

    /// `reset()` clears the entire stack — navigates back to the root
    /// view. Used for "logout / forget everything" flows.
    func testResetClearsStack() throws {
        let router = PyreonRouter(initialPath: ["/a", "/b", "/c"])
        router.reset()
        XCTAssertEqual(router.path, [])
        XCTAssertEqual(router.currentPath, "/")
    }

    /// Initial-path constructor accepts a pre-populated stack — useful
    /// for deep-link restoration where the app boots into a non-root path.
    func testInitialPathPopulatesStack() throws {
        let router = PyreonRouter(initialPath: ["/users/123/posts"])
        XCTAssertEqual(router.path, ["/users/123/posts"])
        XCTAssertEqual(router.currentPath, "/users/123/posts")
    }

    /// `params` is mutable so the route-matching layer (Phase C2+)
    /// can write to it as routes change. Phase C1 just verifies the
    /// dictionary is reachable + readable.
    func testParamsIsReadableAndWritable() throws {
        let router = PyreonRouter()
        XCTAssertEqual(router.params, [:])

        router.params["id"] = "123"
        XCTAssertEqual(router.params["id"], "123")
    }

    /// `useNavigate(router:)` returns a closure that wraps `push(_:)`.
    /// Equivalent to the web side's `const navigate = useNavigate()`.
    func testUseNavigateClosure() throws {
        let router = PyreonRouter()
        let navigate = useNavigate(router: router)
        navigate("/profile")
        XCTAssertEqual(router.currentPath, "/profile")
    }

    /// `useNavigate(router: nil)` returns a no-op closure (no router
    /// in scope). Matches the web side's safe-no-op behaviour when a
    /// `useNavigate()` call escapes its provider tree.
    func testUseNavigateWithoutRouterIsNoOp() throws {
        let navigate = useNavigate(router: nil)
        navigate("/anywhere") // Should not crash.
    }

    /// `useParams(router:)` reads the active router's `params` dict.
    /// Returns the live dictionary, not a snapshot — so updates to
    /// `router.params` are visible.
    func testUseParamsReadsRouter() throws {
        let router = PyreonRouter()
        router.params = ["id": "42", "filter": "active"]
        let params = useParams(router: router)
        XCTAssertEqual(params["id"], "42")
        XCTAssertEqual(params["filter"], "active")
    }

    /// `useParams(router: nil)` returns empty dict — defensive default
    /// for missing-provider case.
    func testUseParamsWithoutRouterIsEmpty() throws {
        let params = useParams(router: nil)
        XCTAssertEqual(params, [:])
    }

    // MARK: - matchPath (route pattern matching)

    /// A literal pattern matches only its exact path; params are empty.
    func testMatchPathLiteral() throws {
        XCTAssertEqual(PyreonRouter.matchPath("/about", "/about"), [:])
        XCTAssertNil(PyreonRouter.matchPath("/about", "/contact"))
    }

    /// `:name` captures a single segment.
    func testMatchPathSingleParam() throws {
        XCTAssertEqual(PyreonRouter.matchPath("/users/123", "/users/:id"), ["id": "123"])
        XCTAssertEqual(
            PyreonRouter.matchPath("/posts/abc/edit", "/posts/:slug/edit"),
            ["slug": "abc"]
        )
    }

    /// Wrong literal segment or wrong length → no match.
    func testMatchPathMismatch() throws {
        XCTAssertNil(PyreonRouter.matchPath("/users/123", "/posts/:id"))
        // Longer path must not match a shorter non-splat pattern.
        XCTAssertNil(PyreonRouter.matchPath("/users/123/extra", "/users/:id"))
        // Shorter path must not match a longer pattern.
        XCTAssertNil(PyreonRouter.matchPath("/users", "/users/:id"))
    }

    /// `:name*` (splat) captures the remaining tail joined by "/".
    func testMatchPathSplatCapturesTail() throws {
        XCTAssertEqual(
            PyreonRouter.matchPath("/blog/2026/may/post", "/blog/:rest*"),
            ["rest": "2026/may/post"]
        )
        // Single trailing segment still matches the splat.
        XCTAssertEqual(PyreonRouter.matchPath("/files/readme", "/files/:path*"), ["path": "readme"])
    }

    /// Splat is one-or-more: the splat position must have a segment.
    func testMatchPathSplatRequiresOneSegment() throws {
        XCTAssertNil(PyreonRouter.matchPath("/blog", "/blog/:rest*"))
    }

    /// Splat composes with leading literal + param segments.
    func testMatchPathSplatAfterParam() throws {
        XCTAssertEqual(
            PyreonRouter.matchPath("/u/42/files/a/b", "/u/:id/files/:rest*"),
            ["id": "42", "rest": "a/b"]
        )
    }

    /// `:name?` (trailing optional) may be present or omitted by the path.
    func testMatchPathOptionalSegment() throws {
        // Present → captured.
        XCTAssertEqual(PyreonRouter.matchPath("/users/7", "/users/:id?"), ["id": "7"])
        // Omitted → matches with the optional param absent.
        XCTAssertEqual(PyreonRouter.matchPath("/users", "/users/:id?"), [:])
        // A REQUIRED segment after the optional must still be present.
        XCTAssertNil(PyreonRouter.matchPath("/users", "/users/:id?/edit"))
        // Path longer than the full pattern never matches.
        XCTAssertNil(PyreonRouter.matchPath("/users/7/extra", "/users/:id?"))
    }

    /// Leading / trailing slashes are tolerated (empty segments filtered).
    func testMatchPathSlashTolerance() throws {
        XCTAssertEqual(PyreonRouter.matchPath("/about/", "/about"), [:])
        XCTAssertEqual(PyreonRouter.matchPath("/about", "/about/"), [:])
        XCTAssertEqual(PyreonRouter.matchPath("/users/7/", "/users/:id"), ["id": "7"])
        // Root matches root.
        XCTAssertEqual(PyreonRouter.matchPath("/", "/"), [:])
    }

    // MARK: - loaderData / useLoaderData (Phase 3 loaders runtime contract)

    private struct LoadedUser: Equatable {
        let name: String
    }

    /// `setLoaderData` stores by path; `useLoaderData` reads the current
    /// route's entry, typed via the generic cast.
    func testUseLoaderDataReadsCurrentRoute() throws {
        let router = PyreonRouter(initialPath: ["/users/7"])
        router.setLoaderData("/users/7", LoadedUser(name: "Ada"))
        let user: LoadedUser? = useLoaderData(router: router)
        XCTAssertEqual(user, LoadedUser(name: "Ada"))
    }

    /// No data for the current path → nil (defensive default).
    func testUseLoaderDataMissingReturnsNil() throws {
        let router = PyreonRouter(initialPath: ["/users/7"])
        let user: LoadedUser? = useLoaderData(router: router)
        XCTAssertNil(user)
    }

    /// A type mismatch casts to nil rather than crashing.
    func testUseLoaderDataTypeMismatchReturnsNil() throws {
        let router = PyreonRouter(initialPath: ["/x"])
        router.setLoaderData("/x", "a string, not a LoadedUser")
        let user: LoadedUser? = useLoaderData(router: router)
        XCTAssertNil(user)
    }

    /// A nil router → nil (no provider / hand-rolled call site).
    func testUseLoaderDataNilRouterReturnsNil() throws {
        let user: LoadedUser? = useLoaderData(router: nil)
        XCTAssertNil(user)
    }

    // MARK: - loaderData LRU bound (Round-1 audit fix — Class C unbounded cache)

    /// Normal usage under the cap leaves all entries in place — the LRU
    /// bound only fires when adding a NEW key would push the count past
    /// the limit. Confirms the happy path isn't broken.
    func testLoaderDataUnderCapKeepsAllEntries() throws {
        let router = PyreonRouter()
        for i in 0..<10 {
            router.setLoaderData("/path/\(i)", "value-\(i)")
        }
        XCTAssertEqual(router.loaderData.count, 10)
        // All 10 keys still present.
        for i in 0..<10 {
            XCTAssertNotNil(router.loaderData["/path/\(i)"])
        }
    }

    /// Past the cap, adding a NEW key evicts the OLDEST insertion. The
    /// count stays pinned at the cap; the new key is present; the very
    /// first key inserted is gone.
    func testLoaderDataAtCapEvictsOldestOnNewKey() throws {
        let router = PyreonRouter()
        // Fill to cap + 1 — one eviction triggered.
        for i in 0...PyreonRouter.MAX_LOADER_ENTRIES {
            router.setLoaderData("/path/\(i)", "value-\(i)")
        }
        XCTAssertEqual(router.loaderData.count, PyreonRouter.MAX_LOADER_ENTRIES)
        // The first key inserted (/path/0) was evicted; the last
        // (/path/<MAX>) is present.
        XCTAssertNil(router.loaderData["/path/0"])
        XCTAssertNotNil(router.loaderData["/path/\(PyreonRouter.MAX_LOADER_ENTRIES)"])
    }

    /// Repeated heavy use across hundreds of distinct paths stays pinned
    /// at the cap — the bug class this fix exists to close. Pre-fix the
    /// count would equal 500 (unbounded growth).
    func testLoaderDataStaysBoundedUnderHeavyNavigation() throws {
        let router = PyreonRouter()
        for i in 0..<500 {
            router.setLoaderData("/p/\(i)", i)
        }
        XCTAssertEqual(router.loaderData.count, PyreonRouter.MAX_LOADER_ENTRIES)
    }

    /// Re-storing the SAME path (a re-navigation to a previously-visited
    /// route after its loader re-ran) is an in-place value swap — it
    /// does NOT count as a new insertion, so it never evicts. The
    /// count stays at exactly 1 across many overwrites.
    func testLoaderDataOverwriteDoesNotEvict() throws {
        let router = PyreonRouter()
        for v in 0..<100 {
            router.setLoaderData("/same-path", v)
        }
        XCTAssertEqual(router.loaderData.count, 1)
        XCTAssertEqual(router.loaderData["/same-path"] as? Int, 99)
    }

    // MARK: - Global beforeEach / afterEach guards (Round-2 follow-up)

    /// Empty guard chain → push behaves as before (path appends; no
    /// observable side effects from guards).
    func testGuardsEmptyChainDoesNotInterfere() throws {
        let router = PyreonRouter()
        router.push("/a")
        XCTAssertEqual(router.path, ["/a"])
    }

    /// Single beforeEach guard returning true → navigation proceeds.
    func testBeforeEachAllowsWhenTrue() throws {
        let router = PyreonRouter()
        router.beforeEachGuards.append { _ in true }
        router.push("/allowed")
        XCTAssertEqual(router.path, ["/allowed"])
    }

    /// Single beforeEach guard returning false → push is BLOCKED;
    /// path stays untouched.
    func testBeforeEachBlocksWhenFalse() throws {
        let router = PyreonRouter()
        router.beforeEachGuards.append { _ in false }
        router.push("/blocked")
        XCTAssertEqual(router.path, [])
        XCTAssertEqual(router.currentPath, "/")
    }

    /// Replace is also gated by beforeEach.
    func testBeforeEachBlocksReplace() throws {
        let router = PyreonRouter(initialPath: ["/start"])
        router.beforeEachGuards.append { _ in false }
        router.replace("/blocked")
        XCTAssertEqual(router.path, ["/start"])
    }

    /// Multiple beforeEach: AND chain. Any one false → blocked.
    func testBeforeEachChainsAndBlocksOnAnyFalse() throws {
        let router = PyreonRouter()
        router.beforeEachGuards.append { _ in true }
        router.beforeEachGuards.append { _ in false }
        router.beforeEachGuards.append { _ in true }
        router.push("/blocked")
        XCTAssertEqual(router.path, [])
    }

    /// beforeEach receives the candidate path so guards can decide
    /// per-route — `path-based` auth gating is the canonical use.
    func testBeforeEachReceivesCandidatePath() throws {
        let router = PyreonRouter()
        var seen: [String] = []
        router.beforeEachGuards.append { p in seen.append(p); return true }
        router.push("/users")
        router.push("/users/42")
        XCTAssertEqual(seen, ["/users", "/users/42"])
    }

    /// afterEach runs AFTER the path commits — guards can read
    /// `router.currentPath` and see the new value.
    func testAfterEachRunsAfterPathCommit() throws {
        let router = PyreonRouter()
        var observed: [String] = []
        router.afterEachHooks.append { committed in observed.append(committed) }
        router.push("/a")
        router.push("/b")
        XCTAssertEqual(observed, ["/a", "/b"])
        XCTAssertEqual(router.currentPath, "/b")
    }

    /// afterEach is NOT called when beforeEach blocks (push aborted
    /// before commit).
    func testAfterEachSkippedWhenBlocked() throws {
        let router = PyreonRouter()
        router.beforeEachGuards.append { _ in false }
        var afterCount = 0
        router.afterEachHooks.append { _ in afterCount += 1 }
        router.push("/blocked")
        XCTAssertEqual(afterCount, 0)
    }

    // MARK: - Per-route beforeEnter (Phase 2 native-readiness gap fix, 2026-06-05)
    //
    // Per-route beforeEnter is the RuntimeApi-level analog of the web
    // router's `beforeEnter:` route config. Each RouteRecord carries an
    // optional guard; on push/replace, the matched record's guard runs
    // after the global beforeEach passes. Returning false BLOCKS
    // navigation entirely (URL unchanged) — matches web parity exactly.
    // Composed with global beforeEach: global first (short-circuits if
    // any deny), then per-route (same short-circuit semantic).

    /// A matched record's beforeEnter returning true → navigation proceeds.
    func testBeforeEnterAllowsWhenTrue() throws {
        let router = PyreonRouter()
        router.routes = [
            RouteRecord(
                path: "/admin",
                component: { AnyView(Text("admin")) },
                beforeEnter: { _ in true },
            ),
        ]
        router.push("/admin")
        XCTAssertEqual(router.path, ["/admin"])
        XCTAssertEqual(router.currentPath, "/admin")
    }

    /// A matched record's beforeEnter returning false → push BLOCKED;
    /// path stays untouched. Same semantic as web's `beforeEnter` blocking
    /// — the canonical auth-gate pattern.
    func testBeforeEnterBlocksWhenFalse() throws {
        let router = PyreonRouter()
        router.routes = [
            RouteRecord(
                path: "/admin",
                component: { AnyView(Text("admin")) },
                beforeEnter: { _ in false },
            ),
        ]
        router.push("/admin")
        XCTAssertEqual(router.path, [])
        XCTAssertEqual(router.currentPath, "/")
    }

    /// Replace is also gated by per-route beforeEnter.
    func testBeforeEnterBlocksReplace() throws {
        let router = PyreonRouter(initialPath: ["/home"])
        router.routes = [
            RouteRecord(
                path: "/admin",
                component: { AnyView(Text("admin")) },
                beforeEnter: { _ in false },
            ),
        ]
        router.replace("/admin")
        XCTAssertEqual(router.path, ["/home"])
    }

    /// beforeEnter receives the candidate path so guards can
    /// path-discriminate (e.g. allow same-route refresh, block cross-
    /// route nav).
    func testBeforeEnterReceivesCandidatePath() throws {
        let router = PyreonRouter()
        var seen: [String] = []
        router.routes = [
            RouteRecord(
                path: "/users/:id",
                component: { AnyView(Text("user")) },
                beforeEnter: { p in seen.append(p); return true },
            ),
        ]
        router.push("/users/42")
        XCTAssertEqual(seen, ["/users/42"])
    }

    /// Global beforeEach runs BEFORE per-route beforeEnter. When the
    /// global guard short-circuits false, the per-route guard MUST NOT
    /// fire — order matters for cost (per-route guards may do expensive
    /// auth lookups; global cheap guards should gate first).
    func testGlobalBeforeEachShortCircuitsBeforeRouteEnter() throws {
        let router = PyreonRouter()
        var perRouteCalled = false
        router.beforeEachGuards.append { _ in false }
        router.routes = [
            RouteRecord(
                path: "/admin",
                component: { AnyView(Text("admin")) },
                beforeEnter: { _ in perRouteCalled = true; return true },
            ),
        ]
        router.push("/admin")
        XCTAssertFalse(perRouteCalled, "Per-route guard should not run when global guard denies")
        XCTAssertEqual(router.path, [])
    }

    /// Routes WITHOUT a beforeEnter pass through unchanged.
    func testRouteWithoutBeforeEnterPasses() throws {
        let router = PyreonRouter()
        router.routes = [
            RouteRecord(
                path: "/home",
                component: { AnyView(Text("home")) },
            ),
        ]
        router.push("/home")
        XCTAssertEqual(router.path, ["/home"])
    }

    /// afterEach skipped when beforeEnter blocks (parity with the
    /// global-beforeEach short-circuit).
    func testAfterEachSkippedWhenBeforeEnterBlocks() throws {
        let router = PyreonRouter()
        var afterCount = 0
        router.afterEachHooks.append { _ in afterCount += 1 }
        router.routes = [
            RouteRecord(
                path: "/admin",
                component: { AnyView(Text("admin")) },
                beforeEnter: { _ in false },
            ),
        ]
        router.push("/admin")
        XCTAssertEqual(afterCount, 0)
    }

    /// Nested-route chain: parent's beforeEnter runs first, then child's.
    /// If parent denies, child is never checked.
    func testBeforeEnterRunsParentBeforeChild() throws {
        let router = PyreonRouter()
        var order: [String] = []
        router.routes = [
            RouteRecord(
                path: "/app",
                component: { AnyView(Text("layout")) },
                children: [
                    RouteRecord(
                        path: "/app/dashboard",
                        component: { AnyView(Text("dash")) },
                        beforeEnter: { _ in order.append("child"); return true },
                    ),
                ],
                beforeEnter: { _ in order.append("parent"); return true },
            ),
        ]
        router.push("/app/dashboard")
        XCTAssertEqual(order, ["parent", "child"])
        XCTAssertEqual(router.path, ["/app/dashboard"])
    }

    /// Nested chain: parent denies → child never runs → navigation blocked.
    func testBeforeEnterParentDenyBlocksChild() throws {
        let router = PyreonRouter()
        var childCalled = false
        router.routes = [
            RouteRecord(
                path: "/app",
                component: { AnyView(Text("layout")) },
                children: [
                    RouteRecord(
                        path: "/app/dashboard",
                        component: { AnyView(Text("dash")) },
                        beforeEnter: { _ in childCalled = true; return true },
                    ),
                ],
                beforeEnter: { _ in false },
            ),
        ]
        router.push("/app/dashboard")
        XCTAssertFalse(childCalled)
        XCTAssertEqual(router.path, [])
    }

    /// Redirect-from-beforeEnter pattern: per-route guard calls
    /// `router.redirect("/login")` then returns false. The `_inGuard`
    /// re-entry flag breaks recursion; final state lands at /login.
    func testBeforeEnterCanRedirect() throws {
        var router: PyreonRouter!
        router = PyreonRouter()
        router.routes = [
            RouteRecord(
                path: "/admin",
                component: { AnyView(Text("admin")) },
                beforeEnter: { _ in
                    router.redirect("/login")
                    return false
                },
            ),
            RouteRecord(
                path: "/login",
                component: { AnyView(Text("login")) },
            ),
        ]
        router.push("/admin")
        XCTAssertEqual(router.currentPath, "/login")
    }

    // MARK: - Throw-redirect pattern

    /// `router.redirect("/login")` from outside a guard behaves
    /// identically to `replace("/login")`.
    func testRedirectOutsideGuardActsLikeReplace() throws {
        let router = PyreonRouter(initialPath: ["/home"])
        router.redirect("/login")
        XCTAssertEqual(router.path, ["/login"])
    }

    /// Canonical "throw redirect" pattern: beforeEach detects auth-
    /// deny, calls `router.redirect("/login")`, returns false to
    /// block the original navigation. End state: path becomes /login.
    func testRedirectFromGuardSetsTargetAndBlocksOriginal() throws {
        var router: PyreonRouter!
        router = PyreonRouter()
        router.beforeEachGuards.append { path in
            if path != "/login" {
                router.redirect("/login")
                return false
            }
            return true
        }
        router.push("/profile")
        XCTAssertEqual(router.currentPath, "/login")
    }

    /// Re-entry protection: the redirect target is NOT itself blocked
    /// by the SAME guard (no infinite recursion).
    func testRedirectTargetItselfIsAllowedByGuard() throws {
        var router: PyreonRouter!
        router = PyreonRouter()
        var guarded: [String] = []
        router.beforeEachGuards.append { path in
            guarded.append(path)
            if path == "/admin" {
                router.redirect("/login")
                return false
            }
            return true
        }
        router.push("/admin")
        // The nested redirect skips re-checking: nobody asks about "/login". The
        // root page it replaced is asked about, because Back would lead there.
        XCTAssertEqual(guarded, ["/admin", "/"])
        XCTAssertEqual(router.currentPath, "/login")
    }

    /// `redirect` from a guard skips the OUTER afterEach (outer push
    /// blocked) AND the inner replace's afterEach (re-entry skip).
    /// Net: zero afterEach fires for the redirect case.
    func testRedirectFromGuardSkipsAfterEach() throws {
        var router: PyreonRouter!
        router = PyreonRouter()
        var afterCalls: [String] = []
        router.afterEachHooks.append { p in afterCalls.append(p) }
        router.beforeEachGuards.append { path in
            if path == "/admin" {
                router.redirect("/login")
                return false
            }
            return true
        }
        router.push("/admin")
        XCTAssertEqual(afterCalls, [])
    }

    // MARK: - Phase A4 — Route table dispatcher
    //
    // 2026-06 native readiness audit, closes CRIT-2 partial + CRIT-3
    // partial. Backwards-compat: apps that don't configure `routes`
    // keep pre-A4 behavior (params stays empty, RouterView is no-op).
    // Apps that DO configure `routes` get matchPath-driven dispatch
    // and useParams populates per navigation.

    /// Fresh router with NO routes configured keeps pre-A4 behavior:
    /// params stays empty regardless of push/replace.
    func testBackwardsCompatNoRoutesParamsStaysEmpty() throws {
        let router = PyreonRouter()
        router.push("/users/42")
        XCTAssertEqual(router.params, [:])
        router.replace("/users/99")
        XCTAssertEqual(router.params, [:])
    }

    /// `push` against a route table populates params from the
    /// matchPath result — the core CRIT-3 fix.
    func testPushPopulatesParamsFromMatchedRoute() throws {
        let router = PyreonRouter(routes: [
            RouteRecord(path: "/users/:id") { AnyView(EmptyView()) },
            RouteRecord(path: "/posts/:slug/edit") { AnyView(EmptyView()) },
        ])
        router.push("/users/42")
        XCTAssertEqual(router.params, ["id": "42"])
        router.push("/posts/hello-world/edit")
        XCTAssertEqual(router.params, ["slug": "hello-world"])
    }

    /// `replace` against a route table also populates params.
    func testReplacePopulatesParamsFromMatchedRoute() throws {
        let router = PyreonRouter(routes: [
            RouteRecord(path: "/users/:id") { AnyView(EmptyView()) },
        ])
        router.replace("/users/abc")
        XCTAssertEqual(router.params, ["id": "abc"])
    }

    /// Navigating to a path with NO matching route clears params —
    /// stale params from the previous match must not leak.
    func testNoMatchClearsParams() throws {
        let router = PyreonRouter(routes: [
            RouteRecord(path: "/users/:id") { AnyView(EmptyView()) },
        ])
        router.push("/users/42")
        XCTAssertEqual(router.params, ["id": "42"])
        router.push("/about")  // no match in routes
        XCTAssertEqual(router.params, [:])
    }

    /// `back()` recomputes params from the newly-exposed top-of-stack
    /// path. Pop reveals the previous route's params (not stale ones
    /// from the popped route).
    func testBackRecomputesParamsFromPreviousRoute() throws {
        let router = PyreonRouter(routes: [
            RouteRecord(path: "/users/:id") { AnyView(EmptyView()) },
            RouteRecord(path: "/posts/:slug") { AnyView(EmptyView()) },
        ])
        router.push("/users/1")
        router.push("/posts/hello")
        XCTAssertEqual(router.params, ["slug": "hello"])
        router.back()
        // After pop, top-of-stack is "/users/1" → params should
        // reflect THAT route, not the popped "/posts/hello".
        XCTAssertEqual(router.params, ["id": "1"])
    }

    /// `resolveCurrentRoute()` returns the matched (record, params)
    /// tuple for the current path. RouterView depends on this for
    /// rendering.
    func testResolveCurrentRouteReturnsMatchedRecord() throws {
        let router = PyreonRouter(routes: [
            RouteRecord(path: "/") { AnyView(EmptyView()) },
            RouteRecord(path: "/users/:id") { AnyView(EmptyView()) },
        ])
        router.push("/users/7")
        let resolved = router.resolveCurrentRoute()
        XCTAssertNotNil(resolved)
        XCTAssertEqual(resolved?.route.path, "/users/:id")
        XCTAssertEqual(resolved?.params, ["id": "7"])
    }

    /// `resolveCurrentRoute()` returns nil when no route matches.
    /// RouterView falls through to EmptyView in this case.
    func testResolveCurrentRouteReturnsNilOnNoMatch() throws {
        let router = PyreonRouter(routes: [
            RouteRecord(path: "/users/:id") { AnyView(EmptyView()) },
        ])
        router.push("/about")
        XCTAssertNil(router.resolveCurrentRoute())
    }

    /// Declaration order IS precedence — the FIRST matching record
    /// wins, even when a later record would also match.
    func testDeclarationOrderIsPrecedence() throws {
        let router = PyreonRouter(routes: [
            RouteRecord(path: "/:type/:id") { AnyView(EmptyView()) },  // matches everything first
            RouteRecord(path: "/users/:id") { AnyView(EmptyView()) },  // more specific, but declared 2nd
        ])
        router.push("/users/42")
        let resolved = router.resolveCurrentRoute()
        XCTAssertEqual(resolved?.route.path, "/:type/:id")
        // The user-controllable contract: declaration order is the
        // app's lever to express precedence. More specific routes
        // first; catch-alls last.
        XCTAssertEqual(resolved?.params, ["type": "users", "id": "42"])
    }

    /// Initializer-time path resolution: an app constructing a router
    /// with `initialPath: ["/users/42"]` should have `params["id"]`
    /// available immediately — no need to call push just to populate.
    func testInitialPathPopulatesParams() throws {
        let router = PyreonRouter(
            initialPath: ["/users/42"],
            routes: [RouteRecord(path: "/users/:id") { AnyView(EmptyView()) }],
        )
        XCTAssertEqual(router.params, ["id": "42"])
    }

    // MARK: - Phase B8 — forward() + canGoForward + history semantics
    //
    // 2026-06 native readiness audit. Closes scout-5's "no forward()"
    // finding. SwiftUI's NavigationStack doesn't natively support
    // browser-style forward, so we implement a forward-history stack
    // that captures paths popped via back() and re-pushes on forward().

    /// `canGoForward` is false by default and stays false until back()
    /// pops at least one entry.
    func testCanGoForwardStartsFalse() throws {
        let router = PyreonRouter(initialPath: ["/home"])
        XCTAssertFalse(router.canGoForward)
        router.push("/about")
        XCTAssertFalse(router.canGoForward)
    }

    /// `back()` makes the popped path available via `forward()`.
    func testBackEnablesForward() throws {
        let router = PyreonRouter(initialPath: ["/home"])
        router.push("/about")
        XCTAssertEqual(router.currentPath, "/about")
        router.back()
        XCTAssertEqual(router.currentPath, "/home")
        XCTAssertTrue(router.canGoForward)
        router.forward()
        XCTAssertEqual(router.currentPath, "/about")
        XCTAssertFalse(router.canGoForward)  // forward stack consumed
    }

    /// `forward()` is a no-op when forward stack is empty (no
    /// back() called yet, or stack already drained).
    func testForwardIsNoOpWhenEmpty() throws {
        let router = PyreonRouter(initialPath: ["/home"])
        router.forward()  // no-op
        XCTAssertEqual(router.currentPath, "/home")
    }

    /// `push()` clears forward history (browser convention — once you
    /// navigate somewhere new, the old redo branch is gone).
    func testPushClearsForwardHistory() throws {
        let router = PyreonRouter(initialPath: ["/home"])
        router.push("/a")
        router.push("/b")
        router.back()  // back to /a, forward stack = [/b]
        XCTAssertTrue(router.canGoForward)
        router.push("/c")  // NEW navigation — clears forward
        XCTAssertFalse(router.canGoForward)
    }

    /// `replace()` ALSO clears forward history (same convention).
    func testReplaceClearsForwardHistory() throws {
        let router = PyreonRouter(initialPath: ["/home"])
        router.push("/a")
        router.back()
        XCTAssertTrue(router.canGoForward)
        router.replace("/b")  // NEW navigation
        XCTAssertFalse(router.canGoForward)
    }

    /// `reset()` clears BOTH path AND forward stacks — "blow-away"
    /// shape (logout, forget everything).
    func testResetClearsForwardHistory() throws {
        let router = PyreonRouter(initialPath: ["/a", "/b", "/c"])
        router.back()  // forward stack = [/c]
        XCTAssertTrue(router.canGoForward)
        router.reset()
        XCTAssertFalse(router.canGoForward)
        XCTAssertEqual(router.path, [])
    }

    /// Multiple back()s accumulate forward stack; multiple forward()s
    /// drain it in reverse order.
    func testBackBackForwardForwardRestoresOrder() throws {
        let router = PyreonRouter(initialPath: ["/home"])
        router.push("/a")
        router.push("/b")
        router.push("/c")
        XCTAssertEqual(router.path, ["/home", "/a", "/b", "/c"])
        router.back()  // → ["/home", "/a", "/b"], forward = [/c]
        router.back()  // → ["/home", "/a"], forward = [/c, /b]
        XCTAssertEqual(router.currentPath, "/a")
        router.forward()  // → ["/home", "/a", "/b"], forward = [/c]
        XCTAssertEqual(router.currentPath, "/b")
        router.forward()  // → ["/home", "/a", "/b", "/c"], forward = []
        XCTAssertEqual(router.currentPath, "/c")
        XCTAssertFalse(router.canGoForward)
    }

    // MARK: - Phase A7 — Disposer-returning guard registration
    //
    // 2026-06 native readiness audit Class C anti-pattern: appending
    // to `beforeEachGuards` / `afterEachHooks` grows the arrays
    // monotonically with no removal API. `addBeforeEach` /
    // `addAfterEach` return a disposer; calling the disposer
    // removes ONLY that guard by ID-identity, robust to other
    // guards being added/removed in any order.

    /// `addBeforeEach` registers a guard that runs on push.
    func testAddBeforeEachRegistersGuard() throws {
        let router = PyreonRouter()
        var fired = false
        router.addBeforeEach { _ in fired = true; return true }
        router.push("/x")
        XCTAssertTrue(fired)
        XCTAssertEqual(router.currentPath, "/x")
    }

    /// Disposer removes the specific guard by ID — other guards
    /// stay attached.
    func testAddBeforeEachDisposerRemovesOnlyOne() throws {
        let router = PyreonRouter()
        var aFires = 0
        var bFires = 0
        let disposeA = router.addBeforeEach { _ in aFires += 1; return true }
        _ = router.addBeforeEach { _ in bFires += 1; return true }
        router.push("/1")
        XCTAssertEqual(aFires, 1)
        XCTAssertEqual(bFires, 1)
        disposeA()
        router.push("/2")
        // A removed, B still attached.
        XCTAssertEqual(aFires, 1)
        XCTAssertEqual(bFires, 2)
    }

    /// Calling the disposer twice is idempotent (second call no-op).
    func testAddBeforeEachDisposerIsIdempotent() throws {
        let router = PyreonRouter()
        var fires = 0
        let dispose = router.addBeforeEach { _ in fires += 1; return true }
        dispose()
        dispose()  // idempotent — no crash, no double-remove
        router.push("/x")
        XCTAssertEqual(fires, 0)
    }

    /// Returning false from the disposable guard blocks navigation —
    /// matches the legacy `beforeEachGuards` semantic.
    func testAddBeforeEachCanBlockNavigation() throws {
        let router = PyreonRouter()
        router.addBeforeEach { path in path != "/blocked" }
        router.push("/ok")
        XCTAssertEqual(router.currentPath, "/ok")
        router.push("/blocked")
        // Still /ok — the blocked nav was rejected.
        XCTAssertEqual(router.currentPath, "/ok")
    }

    /// Disposable + legacy guards both run; legacy walks FIRST.
    func testAddBeforeEachCoexistsWithLegacy() throws {
        let router = PyreonRouter()
        var order: [String] = []
        router.beforeEachGuards.append { _ in order.append("legacy"); return true }
        router.addBeforeEach { _ in order.append("disposable"); return true }
        router.push("/x")
        XCTAssertEqual(order, ["legacy", "disposable"])
    }

    /// `addAfterEach` mirrors `addBeforeEach` for fan-out hooks.
    func testAddAfterEachRegistersAndDisposes() throws {
        let router = PyreonRouter()
        var fires: [String] = []
        let dispose = router.addAfterEach { p in fires.append(p) }
        router.push("/a")
        router.push("/b")
        XCTAssertEqual(fires, ["/a", "/b"])
        dispose()
        router.push("/c")
        XCTAssertEqual(fires, ["/a", "/b"])
    }

    /// `clearDisposableBeforeEachGuards` removes all disposable
    /// guards in one call (test-teardown convenience). Legacy
    /// guards stay.
    func testClearDisposableBeforeEachGuardsKeepsLegacy() throws {
        let router = PyreonRouter()
        var legacyFires = 0
        var disposableFires = 0
        router.beforeEachGuards.append { _ in legacyFires += 1; return true }
        router.addBeforeEach { _ in disposableFires += 1; return true }
        router.addBeforeEach { _ in disposableFires += 1; return true }
        router.clearDisposableBeforeEachGuards()
        router.push("/x")
        XCTAssertEqual(legacyFires, 1)
        XCTAssertEqual(disposableFires, 0)  // all disposable cleared
    }

    /// Same shape for `clearDisposableAfterEachHooks`.
    func testClearDisposableAfterEachHooksKeepsLegacy() throws {
        let router = PyreonRouter()
        var legacyFires = 0
        var disposableFires = 0
        router.afterEachHooks.append { _ in legacyFires += 1 }
        _ = router.addAfterEach { _ in disposableFires += 1 }
        _ = router.addAfterEach { _ in disposableFires += 1 }
        router.clearDisposableAfterEachHooks()
        router.push("/x")
        XCTAssertEqual(legacyFires, 1)
        XCTAssertEqual(disposableFires, 0)
    }

    // MARK: - Phase A6 — Wildcard-404 catch-all
    //
    // 2026-06 native readiness audit. RouterView renders
    // `notFoundComponent` on no-match instead of falling through to
    // `EmptyView()`. Backward-compat: nil notFoundComponent keeps
    // pre-A6 behavior (empty fallback).

    /// Default `notFoundComponent` is nil — pre-A6 apps see no change.
    func testNotFoundComponentDefaultsToNil() throws {
        let router = PyreonRouter()
        XCTAssertNil(router.notFoundComponent)
    }

    /// Constructor accepts a notFoundComponent and stores it
    /// for later RouterView consumption.
    func testNotFoundComponentInitParam() throws {
        let router = PyreonRouter(
            routes: [RouteRecord(path: "/") { AnyView(EmptyView()) }],
            notFoundComponent: { AnyView(Text("404")) },
        )
        XCTAssertNotNil(router.notFoundComponent)
    }

    /// Setting `notFoundComponent` at runtime works (the field is var).
    /// Apps that want runtime-configurable 404 (rare) can mutate post-init.
    func testNotFoundComponentRuntimeAssign() throws {
        let router = PyreonRouter()
        XCTAssertNil(router.notFoundComponent)
        router.notFoundComponent = { AnyView(Text("404")) }
        XCTAssertNotNil(router.notFoundComponent)
    }

    /// notFoundComponent does NOT affect navigation or params logic —
    /// a matching route still wins; the 404 only fires on no-match.
    func testNotFoundComponentDoesNotInterceptMatchedRoutes() throws {
        let router = PyreonRouter(
            routes: [RouteRecord(path: "/users/:id") { AnyView(EmptyView()) }],
            notFoundComponent: { AnyView(Text("404")) },
        )
        router.push("/users/7")
        XCTAssertEqual(router.params, ["id": "7"])
        XCTAssertNotNil(router.resolveCurrentRoute())
    }

    /// notFoundComponent does NOT magically populate params — params
    /// stays empty on no-match (the route table didn't match, so
    /// there are no extracted segments).
    func testNotFoundComponentNoMatchKeepsParamsEmpty() throws {
        let router = PyreonRouter(
            routes: [RouteRecord(path: "/users/:id") { AnyView(EmptyView()) }],
            notFoundComponent: { AnyView(Text("404")) },
        )
        router.push("/about")  // no match
        XCTAssertEqual(router.params, [:])
        XCTAssertNil(router.resolveCurrentRoute())
        // The 404 is the RouterView's render-time fallback. The
        // router model itself doesn't pretend the no-match path was
        // matched by some catch-all route.
    }

    // MARK: - Phase A4.5 — Nested route depth indexing
    //
    // 2026-06 native readiness audit. RouteRecord gains `children` —
    // the router walks the tree recursively; the matched chain has one
    // entry per nesting level. RouterView reads
    // `@Environment(\.routerDepth)` to render the right level. Params
    // is the MERGED dict across the chain.

    /// Flat routes (no `children`) still resolve as single-entry chain.
    /// Backward-compat — A4 behavior unchanged.
    func testFlatRoutesYieldSingleEntryChain() throws {
        let router = PyreonRouter(routes: [
            RouteRecord(path: "/about", component: { AnyView(EmptyView()) }),
        ])
        router.push("/about")
        let chain = router.resolveCurrentChain()
        XCTAssertEqual(chain?.count, 1)
        XCTAssertEqual(chain?[0].route.path, "/about")
    }

    /// Parent layout + matching child → 2-entry chain.
    func testNestedRouteYieldsParentChildChain() throws {
        let router = PyreonRouter(routes: [
            RouteRecord(
                path: "/app",
                component: { AnyView(EmptyView()) },
                children: [
                    RouteRecord(path: "/app/dashboard", component: { AnyView(EmptyView()) }),
                    RouteRecord(path: "/app/profile", component: { AnyView(EmptyView()) }),
                ],
            ),
        ])
        router.push("/app/dashboard")
        let chain = router.resolveCurrentChain()
        XCTAssertEqual(chain?.count, 2)
        XCTAssertEqual(chain?[0].route.path, "/app")
        XCTAssertEqual(chain?[1].route.path, "/app/dashboard")
    }

    /// Parent itself matches (exact-match precedence over children) →
    /// single-entry chain. Apps that want the parent's component to
    /// render WITHOUT a child must hit the parent's exact path.
    func testParentExactMatchWinsOverChildren() throws {
        let router = PyreonRouter(routes: [
            RouteRecord(
                path: "/app",
                component: { AnyView(EmptyView()) },
                children: [
                    RouteRecord(path: "/app/dashboard", component: { AnyView(EmptyView()) }),
                ],
            ),
        ])
        router.push("/app")
        let chain = router.resolveCurrentChain()
        XCTAssertEqual(chain?.count, 1)
        XCTAssertEqual(chain?[0].route.path, "/app")
    }

    /// Nested params merge across the chain: parent's `:tenant` +
    /// child's `:id` both land in `router.params`.
    func testNestedParamsMergeAcrossChain() throws {
        let router = PyreonRouter(routes: [
            RouteRecord(
                path: "/t/:tenant",
                component: { AnyView(EmptyView()) },
                children: [
                    RouteRecord(path: "/t/:tenant/users/:id", component: { AnyView(EmptyView()) }),
                ],
            ),
        ])
        router.push("/t/acme/users/42")
        XCTAssertEqual(router.params, ["tenant": "acme", "id": "42"])
        let chain = router.resolveCurrentChain()
        XCTAssertEqual(chain?.count, 2)
        // Each chain entry has ONLY its level's params.
        XCTAssertEqual(chain?[0].params, [:])  // parent didn't match candidate
        XCTAssertEqual(chain?[1].params, ["tenant": "acme", "id": "42"])
    }

    /// No-match still returns nil chain → params cleared.
    func testNestedRoutesNoMatchClearsParams() throws {
        let router = PyreonRouter(routes: [
            RouteRecord(
                path: "/app",
                component: { AnyView(EmptyView()) },
                children: [
                    RouteRecord(path: "/app/dashboard", component: { AnyView(EmptyView()) }),
                ],
            ),
        ])
        router.push("/app/dashboard")  // matched
        XCTAssertNotNil(router.resolveCurrentChain())
        router.push("/unrelated")  // no match
        XCTAssertNil(router.resolveCurrentChain())
        XCTAssertEqual(router.params, [:])
    }

    /// Deep nesting: parent → middle → leaf → 3-entry chain.
    func testThreeLevelNestingYieldsThreeEntryChain() throws {
        let router = PyreonRouter(routes: [
            RouteRecord(
                path: "/a",
                component: { AnyView(EmptyView()) },
                children: [
                    RouteRecord(
                        path: "/a/b",
                        component: { AnyView(EmptyView()) },
                        children: [
                            RouteRecord(path: "/a/b/c", component: { AnyView(EmptyView()) }),
                        ],
                    ),
                ],
            ),
        ])
        router.push("/a/b/c")
        let chain = router.resolveCurrentChain()
        XCTAssertEqual(chain?.count, 3)
        XCTAssertEqual(chain?[0].route.path, "/a")
        XCTAssertEqual(chain?[1].route.path, "/a/b")
        XCTAssertEqual(chain?[2].route.path, "/a/b/c")
    }

    /// `resolveCurrentRoute()` (backward-compat) returns the TOP of
    /// the chain. For nested cases this is the parent layout (not the
    /// matched leaf).
    func testResolveCurrentRouteReturnsTopOfChain() throws {
        let router = PyreonRouter(routes: [
            RouteRecord(
                path: "/app",
                component: { AnyView(EmptyView()) },
                children: [
                    RouteRecord(path: "/app/dashboard", component: { AnyView(EmptyView()) }),
                ],
            ),
        ])
        router.push("/app/dashboard")
        XCTAssertEqual(router.resolveCurrentRoute()?.route.path, "/app")
    }
}

// Search parameters. The file header has advertised `query` since the C1
// scaffold and nothing implemented it — so a path carrying `?…` went into
// matchPath whole. `/users/42?tab=a` captured id == "42?tab=a" and a static
// route stopped matching, which is every deep link with a query string.
final class PyreonRouterQueryTests: XCTestCase {
    func testMatchPathIgnoresQueryAndFragment() {
        // The regression: the param must be the segment, not the segment plus
        // everything the user appended to the URL.
        XCTAssertEqual(PyreonRouter.matchPath("/users/42?tab=a", "/users/:id")?["id"], "42")
        XCTAssertEqual(PyreonRouter.matchPath("/users/42#top", "/users/:id")?["id"], "42")
        XCTAssertEqual(PyreonRouter.matchPath("/users/42?a=1#top", "/users/:id")?["id"], "42")
        // A static route must still match with a query attached.
        XCTAssertNotNil(PyreonRouter.matchPath("/settings?tab=profile", "/settings"))
    }

    func testParseQuery() {
        XCTAssertEqual(PyreonRouter.parseQuery("q=cat&page=2"), ["q": "cat", "page": "2"])
        // A bare key is present-with-empty-value, matching URLSearchParams.
        XCTAssertEqual(PyreonRouter.parseQuery("flag"), ["flag": ""])
        // The first value wins for a repeated key — what the web `get()` returns.
        XCTAssertEqual(PyreonRouter.parseQuery("a=1&a=2"), ["a": "1"])
        // A pair with an empty key is skipped, value and all.
        XCTAssertEqual(PyreonRouter.parseQuery("=x&b=1"), ["b": "1"])
        XCTAssertEqual(PyreonRouter.parseQuery(""), [:])
        // Encoding round-trips, including `+` as a space.
        XCTAssertEqual(PyreonRouter.parseQuery("q=two+words"), ["q": "two words"])
        XCTAssertEqual(PyreonRouter.parseQuery("q=a%26b"), ["q": "a&b"])
    }

    func testSerializeQueryIsStable() {
        // Sorted: an unstable order would rewrite the URL on every write and
        // churn history entries.
        XCTAssertEqual(PyreonRouter.serializeQuery(["b": "2", "a": "1"]), "a=1&b=2")
        XCTAssertEqual(PyreonRouter.serializeQuery(["q": "a&b"]), "q=a%26b")
        XCTAssertEqual(PyreonRouter.serializeQuery([:]), "")
    }

    /// The same rows are in the tests of the web router and of the Kotlin router.
    func testQueryIsReadAsUTF8() {
        let rows = [
            ("caf%C3%A9", "caf\u{E9}"),
            ("caf%c3%a9", "caf\u{E9}"),
            ("caf\u{E9}", "caf\u{E9}"),
            ("%E2%82%AC", "\u{20AC}"),
            ("%F0%9F%98%80", "\u{1F600}"),
            ("50%", "50%"),
            ("%4", "%4"),
            ("%ZZ", "%ZZ"),
            ("%-1", "%-1"),
            ("two+words", "two words"),
            ("a%2Bb", "a+b"),
            ("a+b%", "a b%"),
            ("%C3%A9+%ZZ", "\u{E9} %ZZ"),
            ("%E9t", "\u{FFFD}t"),
            ("%F0%9Fx", "\u{FFFD}x"),
        ]
        for (raw, text) in rows {
            XCTAssertEqual(PyreonRouter.parseQuery("q=\(raw)"), ["q": text], "the value \(raw)")
            XCTAssertEqual(PyreonRouter.parseQuery("\(raw)=1"), [text: "1"], "the key \(raw)")
        }
    }

    func testQueryIsWrittenAsUTF8() {
        let rows = [
            ("caf\u{E9}", "caf%C3%A9"),
            ("\u{20AC}", "%E2%82%AC"),
            ("\u{1F600}", "%F0%9F%98%80"),
            ("%", "%25"),
            ("%ZZ", "%25ZZ"),
            ("a+b", "a%2Bb"),
            ("two words", "two%20words"),
            ("A-z_0.9~", "A-z_0.9~"),
        ]
        for (text, raw) in rows {
            XCTAssertEqual(PyreonRouter.serializeQuery([text: text]), "\(raw)=\(raw)", "written: \(raw)")
            XCTAssertEqual(PyreonRouter.parseQuery("\(raw)=\(raw)"), [text: text], "read back: \(raw)")
        }
    }

    @MainActor
    func testQueryTracksNavigation() {
        let router = PyreonRouter()
        router.push("/search?q=cat&page=2")
        XCTAssertEqual(router.query["q"], "cat")
        XCTAssertEqual(router.query["page"], "2")
        // Navigating away clears it — a stale query is worse than none.
        router.push("/about")
        XCTAssertTrue(router.query.isEmpty)
    }

    @MainActor
    func testSetQueryParamRewritesTopOfStackInPlace() {
        let router = PyreonRouter()
        router.push("/search?q=cat")
        let depth = router.path.count
        router.setQueryParam("page", "2")
        XCTAssertEqual(router.query["page"], "2")
        XCTAssertEqual(router.currentPath, "/search?page=2&q=cat")
        // replace semantics — a filter change must not add a back entry.
        XCTAssertEqual(router.path.count, depth)
        router.setQueryParam("q", nil)
        XCTAssertNil(router.query["q"])
        XCTAssertEqual(router.currentPath, "/search?page=2")
    }

    @MainActor
    func testQuerySurvivesAnUnmatchedPath() {
        // A 404 page usually needs the very parameters it was called with.
        let router = PyreonRouter()
        router.routes = [RouteRecord(path: "/known", component: { AnyView(EmptyView()) })]
        router.push("/unknown?ref=email")
        XCTAssertEqual(router.query["ref"], "email")
        XCTAssertTrue(router.params.isEmpty)
    }

    // MARK: - A query-only navigation keeps the screen (native twin of #4814)
    //
    // Each `path` element is the pushed screen's identity in
    // `.navigationDestination(for: String.self)`. `setQueryParam` (every
    // url-state write) and a same-route `replace` rewrote that element to
    // `"/search?q=…"`, so SwiftUI saw a new destination, rebuilt the screen
    // and dropped its `@State`.

    @MainActor
    func testQueryWriteLeavesTheStackElementUnchanged() {
        let router = PyreonRouter()
        router.push("/search?q=cat")
        XCTAssertEqual(router.path, ["/search"])
        XCTAssertEqual(router.currentPath, "/search?q=cat")

        router.setQueryParam("q", "dog")
        XCTAssertEqual(router.path, ["/search"])
        XCTAssertEqual(router.query["q"], "dog")
        XCTAssertEqual(router.currentPath, "/search?q=dog")

        router.replace("/search?q=bird")
        XCTAssertEqual(router.path, ["/search"])
        XCTAssertEqual(router.query["q"], "bird")
        XCTAssertEqual(router.currentPath, "/search?q=bird")
    }

    @MainActor
    func testEachEntryKeepsItsOwnQueryAcrossBackAndForward() {
        let router = PyreonRouter()
        router.push("/search?q=cat")
        router.push("/item/1?tab=specs")
        XCTAssertEqual(router.path, ["/search", "/item/1"])
        router.back()
        XCTAssertEqual(router.currentPath, "/search?q=cat")
        XCTAssertEqual(router.query, ["q": "cat"])
        router.forward()
        XCTAssertEqual(router.currentPath, "/item/1?tab=specs")
        XCTAssertEqual(router.path, ["/search", "/item/1"])
        // A SwiftUI pop through the binding restores the entry below's query.
        router.stackBinding().wrappedValue = ["/search"]
        XCTAssertEqual(router.currentPath, "/search?q=cat")
        XCTAssertEqual(router.query, ["q": "cat"])
    }

    @MainActor
    func testRootQueryIsReflectedInCurrentPath() {
        let router = PyreonRouter()
        router.setQueryParam("filter", "open")
        XCTAssertEqual(router.path, [])
        XCTAssertEqual(router.currentPath, "/?filter=open")
        // A same-route replace on the root updates the root's query instead of
        // pushing a second copy of the root over it.
        router.replace("/?filter=done")
        XCTAssertEqual(router.path, [])
        XCTAssertEqual(router.currentPath, "/?filter=done")
        // Going back to the root restores the root's own query.
        router.push("/about")
        XCTAssertTrue(router.query.isEmpty)
        router.back()
        XCTAssertEqual(router.query, ["filter": "done"])
    }

    @MainActor
    func testTabSwitchKeepsEachEntrysQuery() {
        let router = PyreonRouter(
            initialPath: [],
            tabs: [
                PyreonRouterTab(name: "feed", root: "/feed"),
                PyreonRouterTab(name: "me", root: "/me"),
            ]
        )
        router.push("/feed/search?q=cat")
        router.setQueryParam("q", "dog")
        router.selectTab("me")
        XCTAssertTrue(router.query.isEmpty)
        XCTAssertEqual(router.tabPath("feed"), ["/feed/search"])
        router.selectTab("feed")
        XCTAssertEqual(router.path, ["/feed/search"])
        XCTAssertEqual(router.currentPath, "/feed/search?q=dog")
        XCTAssertEqual(router.query, ["q": "dog"])
    }

    /// A direct write to the public `path` (or `tabPaths`) with a query in an
    /// element is normalised: the element keeps only the route and the query
    /// becomes that entry's. Unnormalised, a later `setQueryParam` produced
    /// `/search?q=x?q=y`.
    @MainActor
    func testDirectPathWriteWithAQueryIsNormalised() {
        let router = PyreonRouter(initialPath: [])
        router.path = ["/search?q=x"]
        XCTAssertEqual(router.path, ["/search"])
        XCTAssertEqual(router.currentPath, "/search?q=x")
        router.setQueryParam("q", "y")
        XCTAssertEqual(router.path, ["/search"])
        XCTAssertEqual(router.currentPath, "/search?q=y")

        let tabbed = PyreonRouter(
            initialPath: [],
            tabs: [PyreonRouterTab(name: "a", root: "/a"), PyreonRouterTab(name: "b", root: "/b")]
        )
        tabbed.tabPaths["b"] = ["/b/y?z=2"]
        XCTAssertEqual(tabbed.tabPath("b"), ["/b/y"])
        tabbed.selectTab("b")
        XCTAssertEqual(tabbed.path, ["/b/y"])
        XCTAssertEqual(tabbed.currentPath, "/b/y?z=2")
    }

    /// The fragment belongs to the entry like the query: it survives the
    /// split, a query write, and never reaches the stack element.
    @MainActor
    func testFragmentIsKept() {
        let router = PyreonRouter(initialPath: [])
        router.push("/doc#intro")
        XCTAssertEqual(router.path, ["/doc"])
        XCTAssertEqual(router.currentPath, "/doc#intro")
        router.push("/doc?x=1#sec")
        XCTAssertEqual(router.path, ["/doc", "/doc"])
        XCTAssertEqual(router.currentPath, "/doc?x=1#sec")
        XCTAssertEqual(router.query, ["x": "1"])
        router.setQueryParam("x", "2")
        XCTAssertEqual(router.currentPath, "/doc?x=2#sec")
        router.setQueryParam("x", nil)
        XCTAssertEqual(router.currentPath, "/doc#sec")
    }

    /// Review probe scenarios: same-route pushes popped by SwiftUI, a query
    /// write between back and forward, a tab round-trip, a cold link with a
    /// query, reset, and the root query surviving a push + back.
    @MainActor
    func testQueryBookkeepingScenarios() {
        let r2 = PyreonRouter(initialPath: [])
        r2.push("/search?q=a")
        r2.push("/search?q=b")
        r2.stackBinding().wrappedValue = ["/search"]
        XCTAssertEqual(r2.path, ["/search"])
        XCTAssertEqual(r2.currentPath, "/search?q=a")
        XCTAssertEqual(r2.query, ["q": "a"])

        let r4 = PyreonRouter(initialPath: [])
        r4.push("/a?x=1")
        r4.push("/b?y=2")
        r4.back()
        r4.setQueryParam("x", "9")
        XCTAssertEqual(r4.currentPath, "/a?x=9")
        r4.forward()
        XCTAssertEqual(r4.currentPath, "/b?y=2")
        XCTAssertEqual(r4.path, ["/a", "/b"])
        r4.back()
        XCTAssertEqual(r4.currentPath, "/a?x=9")

        let r5 = PyreonRouter(initialPath: [])
        r5.push("/s?q=1")
        r5.replace("/s?q=2")
        XCTAssertEqual(r5.path, ["/s"])
        XCTAssertEqual(r5.currentPath, "/s?q=2")

        let r7 = PyreonRouter(
            initialPath: [],
            tabs: [PyreonRouterTab(name: "a", root: "/a"), PyreonRouterTab(name: "b", root: "/b")]
        )
        r7.push("/a/x?q=1")
        r7.push("/b/y?z=2")
        r7.selectTab("a")
        XCTAssertEqual(r7.currentPath, "/a/x?q=1")
        r7.selectTab("b")
        XCTAssertEqual(r7.currentPath, "/b/y?z=2")

        let r8 = PyreonRouter(initialPath: ["/list?page=2"])
        XCTAssertEqual(r8.path, ["/list"])
        XCTAssertEqual(r8.currentPath, "/list?page=2")
        XCTAssertEqual(r8.query, ["page": "2"])
        r8.reset()
        XCTAssertEqual(r8.currentPath, "/")
        XCTAssertTrue(r8.query.isEmpty)

        let r9 = PyreonRouter(initialPath: [])
        r9.setQueryParam("f", "open")
        r9.push("/x")
        r9.back()
        XCTAssertEqual(r9.currentPath, "/?f=open")
        XCTAssertEqual(r9.query, ["f": "open"])
    }

    @MainActor
    func testLoaderKeyExcludesTheQuery() throws {
        struct Loaded { let n: Int }
        let router = PyreonRouter()
        router.push("/search?q=cat")
        // The emitted loader host stores under the destination value.
        router.setLoaderData("/search?q=cat", Loaded(n: 1))
        XCTAssertEqual(Array(router.loaderData.keys), ["/search"])
        // A url-state write must not hide the route's data (content gate) or
        // make the loader run again (no data under the new key).
        router.setQueryParam("q", "dog")
        let loaded: Loaded? = useLoaderData(router: router)
        XCTAssertEqual(loaded?.n, 1)
        XCTAssertNotNil(router.loaderData(for: router.currentPath))
        XCTAssertEqual(PyreonRouter.loaderKey("/search?q=dog#top"), "/search")
    }

    // MARK: - A COLD deep link is gated (2026-08 security audit)
    //
    // `init` assigned `initialPath` straight to `path`, and `allowNavigation`
    // runs only from `push`/`replace` — so an app cold-launched by a deep link
    // arrived at that route with every guard skipped, while a WARM link to the
    // same route was gated. A web page doing
    // `location.href = "myapp://admin/billing"` opened the app at /admin/billing
    // with the auth guard never executed. The reference host in this repo is
    // exported + BROWSABLE, so the launch is one visited page away.
    //
    // The asymmetry is what let it survive: an app tested by driving links into
    // an ALREADY-RUNNING app looks correctly gated.

    /// A route-level `beforeEnter` gates the initial path, not just push.
    func testColdDeepLinkIsGatedByBeforeEnter() throws {
        let routes = [
            RouteRecord(
                path: "/admin",
                component: { AnyView(Text("admin")) },
                beforeEnter: { _ in false },
            ),
        ]
        let router = PyreonRouter(initialPath: ["/admin"], routes: routes)
        // Falls back to root — the same degradation the web router uses for a
        // cancelled navigation: land somewhere you are allowed to be.
        XCTAssertEqual(router.path, [])
    }

    /// A refused initial path contributes no params, and a tab router opens on
    /// its FIRST tab — selecting the target's tab would render its root, which
    /// can be the refused path itself.
    func testColdDeepLinkRefusalClearsParamsAndTabSelection() throws {
        let guarded = [
            RouteRecord(path: "/users/:id", component: { AnyView(Text("u")) }, beforeEnter: { _ in false }),
            RouteRecord(path: "/me", component: { AnyView(Text("me")) }, beforeEnter: { _ in false }),
        ]
        let router = PyreonRouter(initialPath: ["/users/42"], routes: guarded)
        XCTAssertEqual(router.params, [:])
        let tabbed = PyreonRouter(
            initialPath: ["/me"],
            routes: guarded,
            tabs: [PyreonRouterTab(name: "feed", root: "/feed"), PyreonRouterTab(name: "me", root: "/me")],
        )
        XCTAssertEqual(tabbed.activeTab, "feed")
        XCTAssertEqual(tabbed.currentPath, "/feed")
    }

    /// An ALLOWED initial path is untouched — the guard must not become
    /// "never honour a deep link".
    func testColdDeepLinkIsKeptWhenAllowed() throws {
        let routes = [
            RouteRecord(
                path: "/admin",
                component: { AnyView(Text("admin")) },
                beforeEnter: { _ in true },
            ),
        ]
        let router = PyreonRouter(initialPath: ["/admin"], routes: routes)
        XCTAssertEqual(router.path, ["/admin"])
    }

    /// A GLOBAL guard does NOT retroactively eject you from the standing path.
    ///
    /// Tried the opposite and reverted it: re-validating on registration makes
    /// adding a guard NAVIGATE, so `beforeEach { false }` — the ordinary
    /// "block navigation while saving" pattern — would throw the user off the
    /// page they are on. `testBeforeEachBlocksReplace` caught it. A guard that
    /// covers the initial path is passed to `init(beforeEach:)`.
    func testGlobalGuardDoesNotEjectFromTheStandingPath() throws {
        let routes = [RouteRecord(path: "/home", component: { AnyView(Text("home")) })]
        let router = PyreonRouter(initialPath: ["/home"], routes: routes)
        router.beforeEachGuards = [{ _ in false }]
        XCTAssertEqual(router.path, ["/home"])
        // …and it still blocks the next TRANSITION, which is its actual job.
        router.push("/other")
        XCTAssertEqual(router.path, ["/home"])
    }

    /// A path with no matching route is left alone — an unknown route is the
    /// 404 fallback's business, not the guard's.
    func testColdDeepLinkWithNoMatchingRouteIsKept() throws {
        let router = PyreonRouter(initialPath: ["/nope"], routes: [])
        XCTAssertEqual(router.path, ["/nope"])
    }

    // MARK: - The global guards and hooks cover the initial path

    /// The link that launches the app ends where the same link ends in a running
    /// app, for an allowed and a refused target, with and without tabs.
    func testLaunchLinkBehavesLikeTheSameLinkInARunningApp() throws {
        defer { PyreonDeepLink.reset() }
        let tabs = [PyreonRouterTab(name: "feed", root: "/feed"), PyreonRouterTab(name: "me", root: "/me")]
        for tabSet in [[], tabs] {
            for target in ["/admin", "/admin/billing?tab=1", "/me", "/me/settings", "/item/42", "/item/42?q=cat"] {
                var launchHooks: [String] = []
                var runningHooks: [String] = []
                let allow: (String) -> Bool = { !$0.hasPrefix("/admin") && $0 != "/me" }

                PyreonDeepLink.reset()
                PyreonDeepLink.receive(path: target)
                let launched = PyreonRouter(tabs: tabSet, beforeEach: [allow], afterEach: [{ launchHooks.append($0) }])

                PyreonDeepLink.reset()
                let running = PyreonRouter(tabs: tabSet, beforeEach: [allow], afterEach: [{ runningHooks.append($0) }])
                PyreonDeepLink.receive(path: target)

                XCTAssertEqual(launched.currentPath, running.currentPath, target)
                XCTAssertEqual(launched.path, running.path, target)
                XCTAssertEqual(launched.activeTab, running.activeTab, target)
                XCTAssertEqual(launched.query, running.query, target)
                XCTAssertEqual(launchHooks, [], "the page the app opens on is not a navigation")
                let path = PyreonRouter.canonicalPath(target)
                XCTAssertEqual(runningHooks, allow(path) ? [path] : [], target)
            }
        }
    }

    /// Guards and hooks receive the path the page is chosen by, however the URL
    /// is written and however it arrives.
    func testGuardsAndHooksReceiveThePathThePageIsChosenBy() throws {
        defer { PyreonDeepLink.reset() }
        let rows: [(url: String, path: String, matches: Bool)] = [
            ("/item/42", "/item/42", true),
            ("/item/42?q=cat", "/item/42", true),
            ("/item/42#top", "/item/42", true),
            ("/item/42#top?q=cat", "/item/42", true),
            ("/item/42/", "/item/42", true),
            ("//item//42", "/item/42", true),
            ("/%69tem/42", "/%69tem/42", false),
        ]
        for row in rows {
            for arrival in ["launch", "running", "push"] {
                var guarded: [String] = []
                var entered: [String] = []
                var hooked: [String] = []
                func build() -> PyreonRouter {
                    PyreonRouter(
                        routes: [RouteRecord(path: "/item/:id", component: { AnyView(Text("i")) }, beforeEnter: { entered.append($0); return true })],
                        beforeEach: [{ guarded.append($0); return true }],
                        afterEach: [{ hooked.append($0) }],
                    )
                }
                PyreonDeepLink.reset()
                if arrival == "launch" { PyreonDeepLink.receive(path: row.url) }
                let router = build()
                if arrival == "running" { PyreonDeepLink.receive(path: row.url) }
                if arrival == "push" { router.push(row.url) }

                let what = "\(arrival) \(row.url)"
                XCTAssertEqual(guarded.filter { $0 != "/" }, [row.path], what)
                XCTAssertEqual(entered, row.matches ? [row.path] : [], what)
                XCTAssertEqual(hooked, arrival == "launch" ? [] : [row.path], what)
                XCTAssertEqual(PyreonRouter.canonicalPath(router.currentPath), row.path, what)
                XCTAssertEqual(router.params["id"], row.matches ? "42" : nil, what)
            }
        }
    }

    /// A guard that names one path refuses every spelling of it.
    func testAGuardForOnePathCoversEverySpellingOfIt() throws {
        defer { PyreonDeepLink.reset() }
        for url in ["/admin", "/admin?x=1", "/admin#a", "/admin/", "//admin", "/admin/?x=1#a"] {
            PyreonDeepLink.reset()
            PyreonDeepLink.receive(path: url)
            let launched = PyreonRouter(beforeEach: [{ $0 != "/admin" }])
            XCTAssertEqual(launched.path, [], url)
            PyreonDeepLink.receive(path: url)
            XCTAssertEqual(launched.path, [], url)
            launched.push(url)
            XCTAssertEqual(launched.path, [], url)
        }
    }

    func testRefusedLaunchLinkOpensTheRoot() throws {
        defer { PyreonDeepLink.reset() }
        PyreonDeepLink.reset()
        PyreonDeepLink.receive(path: "/admin")
        var committed: [String] = []
        let router = PyreonRouter(beforeEach: [{ $0 != "/admin" }], afterEach: [{ committed.append($0) }])
        XCTAssertEqual(router.path, [])
        XCTAssertEqual(router.currentPath, "/")
        XCTAssertEqual(committed, [], "a path that is not committed runs no hook")
    }

    /// Global guards first, in order, then `beforeEnter`; the first refusal ends it.
    func testInitialPathGuardOrder() throws {
        var calls: [String] = []
        func router(_ first: Bool, _ second: Bool) -> PyreonRouter {
            calls = []
            return PyreonRouter(
                initialPath: ["/admin"],
                routes: [RouteRecord(path: "/admin", component: { AnyView(Text("a")) }, beforeEnter: { calls.append("route \($0)"); return true })],
                beforeEach: [{ calls.append("first \($0)"); return first }, { calls.append("second \($0)"); return second }],
                afterEach: [{ calls.append("after \($0)") }],
            )
        }
        XCTAssertEqual(router(true, true).path, ["/admin"])
        // The root page under the link is judged after it, each guard once.
        XCTAssertEqual(calls, ["first /admin", "second /admin", "route /admin", "first /", "second /"])
        XCTAssertEqual(router(true, false).path, [])
        XCTAssertEqual(calls, ["first /admin", "second /admin", "first /", "second /"])
        XCTAssertEqual(router(false, true).path, [])
        XCTAssertEqual(calls, ["first /admin", "first /"])
    }

    /// The order of the web router (#5372), on every way to a page: the global guards (of the config, appended, added), then
    /// the `beforeEnter` of each matched route, parent first. The first refusal ends it.
    func testEveryWayToAPageRunsTheGuardsInOneOrder() throws {
        defer { PyreonDeepLink.reset() }
        let page = "/admin/users"
        let atLaunch = ["config", "parent", "child"]
        let later = ["config", "appended", "added", "parent", "child"]
        let tabs = [PyreonRouterTab(name: "feed", root: "/feed"), PyreonRouterTab(name: "users", root: page)]
        // The guards that can be there when the page is asked for, the tabs, and how the app gets there.
        let ways: [(name: String, steps: [String], tabs: [PyreonRouterTab], link: String?, go: (PyreonRouter) -> Void)] = [
            ("push", later, [], nil, { $0.push(page) }),
            ("replace", later, [], nil, { $0.replace(page) }),
            ("a link to the running app", later, [], nil, { _ in PyreonDeepLink.receive(path: page) }),
            ("a tab", later, tabs, nil, { $0.selectTab("users") }),
            ("a link that launches the app", atLaunch, [], page, { _ in }),
            ("the root page", atLaunch, [tabs[1]], nil, { _ in }),
        ]
        for way in ways {
            for refusing in way.steps + [nil] {
                var calls: [String] = []
                func step(_ name: String) -> (String) -> Bool {
                    { path in
                        guard path == page else { return true }
                        calls.append(name)
                        return name != refusing
                    }
                }
                PyreonDeepLink.reset()
                if let link = way.link { PyreonDeepLink.receive(path: link) }
                let users = RouteRecord(path: page, component: { AnyView(Text("users")) }, beforeEnter: step("child"))
                let admin = RouteRecord(path: "/admin", component: { AnyView(Text("admin")) }, children: [users], beforeEnter: step("parent"))
                let router = PyreonRouter(routes: [admin], tabs: way.tabs, beforeEach: [step("config")])
                router.beforeEachGuards.append(step("appended"))
                _ = router.addBeforeEach(step("added"))
                way.go(router)

                let what = "\(way.name), refused by \(refusing ?? "nobody")"
                let last = refusing.flatMap { way.steps.firstIndex(of: $0) } ?? way.steps.count - 1
                XCTAssertEqual(calls, Array(way.steps[...last]), what)
                XCTAssertEqual(router.currentPath == page && !router.rootRefused(), refusing == nil, what)
            }
        }
    }

    /// No link: the guards judge the root page once, and no hook runs for it.
    func testTheRootPageIsJudgedOnceAndIsNotANavigation() throws {
        PyreonDeepLink.reset()
        var guarded: [String] = []
        var committed: [String] = []
        let router = PyreonRouter(beforeEach: [{ guarded.append($0); return true }], afterEach: [{ committed.append($0) }])
        XCTAssertEqual(guarded, ["/"])
        XCTAssertEqual(committed, [])
        XCTAssertFalse(router.rootRefused())
        router.push("/a")
        XCTAssertEqual(guarded, ["/", "/a"], "an admitted root is not asked about again")
        XCTAssertEqual(committed, ["/a"])
        XCTAssertTrue(router.canGoBack)

        // A link to the root page IS the root page: judged once.
        guarded = []
        _ = PyreonRouter(initialPath: ["/"], beforeEach: [{ guarded.append($0); return true }])
        XCTAssertEqual(guarded, ["/"])
    }

    func testARouterWithoutGuardsAdmitsItsRoot() throws {
        PyreonDeepLink.reset()
        let router = PyreonRouter()
        XCTAssertFalse(router.rootRefused())
        XCTAssertFalse(router.canGoBack)
        router.replace("/a")
        XCTAssertTrue(router.canGoBack)
        router.back()
        XCTAssertEqual(router.path, [])
        XCTAssertFalse(router.rootRefused())
    }

    // MARK: - The start page, behind the guards

    /// The documented sign-in start: the root is refused, the login page opens
    /// over it with nothing behind it, and signing in opens the root in place.
    func testSignInStart() throws {
        defer { PyreonDeepLink.reset() }
        PyreonDeepLink.reset()
        var signedIn = false
        var committed: [String] = []
        let router = PyreonRouter(beforeEach: [{ $0 == "/login" || signedIn }], afterEach: [{ committed.append($0) }])
        XCTAssertTrue(router.rootRefused())
        XCTAssertFalse(router.canGoBack)
        XCTAssertEqual(committed, [], "a refused start runs no hook")

        router.replace("/login")
        XCTAssertEqual(router.path, ["/login"])
        XCTAssertTrue(router.rootRefused())
        XCTAssertFalse(router.canGoBack)
        router.back()
        XCTAssertEqual(router.path, ["/login"], "nothing to go back to")

        signedIn = true
        router.replace("/?welcome=1")
        XCTAssertEqual(router.path, [])
        XCTAssertEqual(router.currentPath, "/?welcome=1")
        XCTAssertEqual(router.query, ["welcome": "1"])
        XCTAssertFalse(router.rootRefused())
        XCTAssertEqual(committed, ["/login", "/"])
    }

    /// Any allowed navigation asks about the refused root again, so Back opens
    /// it once the guards admit it.
    func testAnAllowedNavigationAsksAboutTheRootAgain() throws {
        PyreonDeepLink.reset()
        var signedIn = false
        let router = PyreonRouter(beforeEach: [{ $0 == "/login" || $0 == "/help" || signedIn }])
        router.push("/login")
        router.push("/help")
        XCTAssertTrue(router.canGoBack, "back to the login page")
        router.back()
        XCTAssertEqual(router.path, ["/login"])
        XCTAssertFalse(router.canGoBack)
        signedIn = true
        router.push("/a")
        XCTAssertFalse(router.rootRefused())
        router.back()
        router.back()
        XCTAssertEqual(router.path, [])
    }

    /// The root page under a launch link is judged too: Back leads there.
    func testTheRootUnderALaunchLinkIsJudged() throws {
        let router = PyreonRouter(initialPath: ["/shared"], beforeEach: [{ $0 == "/shared" }])
        XCTAssertEqual(router.path, ["/shared"])
        XCTAssertTrue(router.rootRefused())
        router.back()
        XCTAssertEqual(router.path, ["/shared"])
        // The system's own back gesture writes the stack.
        router.path = []
        XCTAssertTrue(router.rootRefused())
        router.reset()
        XCTAssertTrue(router.rootRefused())
    }

    /// Replacing the root page leaves it under the stack, so it is asked about
    /// again: signing out must not leave the old page one step back.
    func testReplacingTheRootAsksAboutItAgain() throws {
        PyreonDeepLink.reset()
        var signedIn = true
        let router = PyreonRouter(beforeEach: [{ $0 == "/login" || signedIn }])
        XCTAssertFalse(router.rootRefused())
        signedIn = false
        router.replace("/login")
        XCTAssertTrue(router.rootRefused())
        XCTAssertFalse(router.canGoBack)
    }

    /// So does replacing a page over the root: a sign-out from there leaves
    /// nothing behind the login page.
    func testReplacingAPageOverTheRootAsksAboutTheRootAgain() throws {
        PyreonDeepLink.reset()
        var signedIn = true
        let router = PyreonRouter(beforeEach: [{ $0 == "/login" || signedIn }])
        router.push("/notes")
        router.replace("/drafts")
        XCTAssertTrue(router.canGoBack, "a root the guards still admit stays")
        signedIn = false
        router.replace("/login")
        XCTAssertEqual(router.path, ["/login"])
        XCTAssertTrue(router.rootRefused())
        XCTAssertFalse(router.canGoBack)
        router.back()
        XCTAssertEqual(router.path, ["/login"])
    }

    /// The root of a tab is asked about again each time the tab is shown.
    func testShowingATabAsksAboutItsRootAgain() throws {
        PyreonDeepLink.reset()
        let tabs = [PyreonRouterTab(name: "feed", root: "/feed"), PyreonRouterTab(name: "me", root: "/me")]
        var signedIn = true
        let router = PyreonRouter(tabs: tabs, beforeEach: [{ $0 == "/me/login" || signedIn }])
        router.selectTab("me")
        router.selectTab("feed")
        signedIn = false
        router.replace("/me/login")
        XCTAssertEqual(router.activeTab, "me")
        XCTAssertEqual(router.path, ["/me/login"])
        XCTAssertTrue(router.rootRefused())
        XCTAssertFalse(router.canGoBack)
    }

    /// A tab whose guard redirects: the page it opens has the allowed root of
    /// its own tab behind it.
    func testATabThatRedirectsKeepsTheRootBehindThePage() throws {
        PyreonDeepLink.reset()
        let tabs = [PyreonRouterTab(name: "home", root: "/home"), PyreonRouterTab(name: "me", root: "/me")]
        var welcomed = true
        var router: PyreonRouter!
        router = PyreonRouter(tabs: tabs, beforeEach: [{ to in
            if to == "/me" || !welcomed {
                welcomed = true
                router?.redirect("/login")
                return false
            }
            return true
        }])
        router.selectTab("me")
        XCTAssertEqual(router.activeTab, "home")
        XCTAssertEqual(router.path, ["/login"])
        XCTAssertTrue(router.canGoBack)

        // The tab on screen, whose root redirects once.
        welcomed = false
        router.selectTab("home")
        XCTAssertEqual(router.path, ["/login"])
        XCTAssertTrue(router.canGoBack)
    }

    /// Each tab's first page is a root of its own.
    func testEachTabRootIsJudged() throws {
        defer { PyreonDeepLink.reset() }
        PyreonDeepLink.reset()
        let tabs = [PyreonRouterTab(name: "feed", root: "/feed"), PyreonRouterTab(name: "me", root: "/me")]
        var signedIn = false
        let router = PyreonRouter(tabs: tabs, beforeEach: [{ $0 == "/me/login" || signedIn }])
        XCTAssertTrue(router.rootRefused("feed"))
        XCTAssertTrue(router.rootRefused("me"), "not asked about until it is shown")

        // A page under another tab's refused root opens there, with nothing behind it.
        router.push("/me/login")
        XCTAssertEqual(router.activeTab, "me")
        XCTAssertTrue(router.rootRefused("me"))
        XCTAssertFalse(router.canGoBack)

        router.selectTab("feed")
        XCTAssertEqual(router.activeTab, "me", "a refused tab does not open")
        signedIn = true
        router.selectTab("feed")
        XCTAssertEqual(router.activeTab, "feed")
        XCTAssertFalse(router.rootRefused("feed"))
        router.selectTab("me")
        XCTAssertFalse(router.rootRefused("me"))
        XCTAssertTrue(router.canGoBack)
    }

    /// Selecting the tab whose refused root is on screen asks about it again.
    func testReselectingARefusedTabAsksAgain() throws {
        PyreonDeepLink.reset()
        var signedIn = false
        let router = PyreonRouter(tabs: [PyreonRouterTab(name: "feed", root: "/feed")], beforeEach: [{ _ in signedIn }])
        XCTAssertTrue(router.rootRefused())
        signedIn = true
        router.selectTab("feed")
        XCTAssertFalse(router.rootRefused())
    }

    /// A redirect inside a guard: the refused root stays closed behind it.
    func testAGuardThatRedirectsFromTheRoot() throws {
        PyreonDeepLink.reset()
        var signedIn = false
        var router: PyreonRouter!
        router = PyreonRouter(beforeEach: [{ to in
            if to == "/login" || to == "/help" || signedIn { return true }
            router?.redirect("/login")
            return false
        }])
        router.push("/admin")
        XCTAssertEqual(router.path, ["/login"])
        XCTAssertTrue(router.rootRefused())
        router.push("/help")
        XCTAssertEqual(router.path, ["/login", "/help"], "asking about the root underneath moves nothing")
        // On screen, the refused root redirects like any page.
        router.reset()
        XCTAssertEqual(router.path, ["/login"])
        signedIn = true
        router.replace("/")
        XCTAssertEqual(router.path, [])
        XCTAssertFalse(router.rootRefused())
    }

    /// SwiftUI may keep a second router it built from the same view. The router
    /// on screen receives the links all the same.
    func testTheRouterOnScreenReceivesLinksWhileANewerOneIsAlive() throws {
        defer { PyreonDeepLink.reset() }
        PyreonDeepLink.reset()
        let shown = PyreonRouter()
        shown.claimLinks()
        let newer = PyreonRouter()
        PyreonDeepLink.receive(path: "/item/42")
        XCTAssertEqual(shown.path, ["/item/42"])
        XCTAssertEqual(newer.path, [])
        // A second screen's router takes them when it appears.
        newer.claimLinks()
        PyreonDeepLink.receive(path: "/item/43")
        XCTAssertEqual(newer.path, ["/item/43"])
        XCTAssertEqual(shown.path, ["/item/42"])
    }

    /// SwiftUI may build a view's `@State` value again and discard it. The router
    /// on screen receives links after the discarded one is released.
    func testLinksReturnToTheRouterThatStaysWhenADiscardedOneIsReleased() throws {
        defer { PyreonDeepLink.reset() }
        PyreonDeepLink.reset()
        let shown = PyreonRouter()
        var discarded: PyreonRouter? = PyreonRouter()
        PyreonDeepLink.receive(path: "/newest")
        XCTAssertEqual(discarded?.path, ["/newest"], "the newest live router receives links")
        XCTAssertEqual(shown.path, [])
        discarded = nil
        PyreonDeepLink.receive(path: "/item/42")
        XCTAssertEqual(shown.path, ["/item/42"])
    }

    /// Released in the other order, the newer router keeps the links.
    func testReleasingAnOlderRouterLeavesTheLinksWithTheNewerOne() throws {
        defer { PyreonDeepLink.reset() }
        PyreonDeepLink.reset()
        var older: PyreonRouter? = PyreonRouter()
        let newer = PyreonRouter()
        XCTAssertNotNil(older)
        older = nil
        PyreonDeepLink.receive(path: "/item/42")
        XCTAssertEqual(newer.path, ["/item/42"])
    }
}

@available(iOS 17.0, macOS 14.0, *)
final class PyreonDeepLinkPathTests: XCTestCase {
    // MARK: - Inbound URL -> route path (#3984)
    //
    // `myapp://item/42` reached the router as `/42`: the host was folded in only
    // when the path was EMPTY, so the most common custom-scheme shape lost its
    // first segment. These pin both the pure rule and the real `URL` parse (a
    // `URL` splits host and path in ways a hand-written triple would not).

    func testCustomSchemeHostIsTheFirstRouteSegment() throws {
        XCTAssertEqual(PyreonDeepLink.pathFor(scheme: "myapp", host: "item", path: "/42"), "/item/42")
        XCTAssertEqual(PyreonDeepLink.pathFor(scheme: "myapp", host: "about", path: ""), "/about")
        XCTAssertEqual(PyreonDeepLink.pathFor(scheme: "myapp", host: "about", path: "/"), "/about")
        XCTAssertEqual(PyreonDeepLink.pathFor(scheme: "myapp", host: "a", path: "/b/c"), "/a/b/c")
        XCTAssertEqual(PyreonDeepLink.pathFor(scheme: "myapp", host: "", path: "/item/42"), "/item/42")
        XCTAssertEqual(PyreonDeepLink.pathFor(scheme: "myapp", host: nil, path: "item/42"), "/item/42")
    }

    func testWebLinkHostIsTheDomainAndNeverPartOfTheRoute() throws {
        XCTAssertEqual(PyreonDeepLink.pathFor(scheme: "https", host: "example.com", path: "/users/42"), "/users/42")
        XCTAssertEqual(PyreonDeepLink.pathFor(scheme: "HTTP", host: "example.com", path: "/users/42"), "/users/42")
        XCTAssertEqual(PyreonDeepLink.pathFor(scheme: "https", host: "example.com", path: ""), "/")
        XCTAssertEqual(PyreonDeepLink.pathFor(scheme: "https", host: "example.com", path: "/"), "/")
    }

    // A system pop (back button, swipe) writes through the stack binding. Bound to `path`
    // directly, it left `query` and `params` describing the page that was popped.
    func testASystemPopThroughTheStackBindingReResolvesQueryAndParams() throws {
        let router = PyreonRouter()
        router.push("/search?q=cats")
        router.push("/about")
        XCTAssertEqual(router.query, [:])
        router.stackBinding().wrappedValue = ["/search?q=cats"]
        XCTAssertEqual(router.currentPath, "/search?q=cats")
        XCTAssertEqual(router.query, ["q": "cats"])
        XCTAssertTrue(router.canGoForward, "a pop keeps the popped entry for forward(), as back() does")
    }

    // The query used to be dropped, so a link could never set a useUrlState value.
    func testTheQueryTravelsWithThePathStillEncoded() throws {
        XCTAssertEqual(PyreonDeepLink.pathFor(scheme: "myapp", host: "search", path: "", query: "q=a%20b&page=2"), "/search?q=a%20b&page=2")
        XCTAssertEqual(PyreonDeepLink.pathFor(scheme: "https", host: "example.com", path: "", query: "q=cat"), "/?q=cat")
        XCTAssertEqual(PyreonDeepLink.pathFor(scheme: "myapp", host: "search", path: "", query: ""), "/search")
    }

    func testAnUrlThatYieldsNothingRoutesHome() throws {
        XCTAssertEqual(PyreonDeepLink.pathFor(scheme: nil, host: nil, path: nil), "/")
        XCTAssertEqual(PyreonDeepLink.pathFor(scheme: "myapp", host: "", path: ""), "/")
    }

    func testRealUrlsParseToTheRoutePath() throws {
        let cases: [(String, String)] = [
            ("myapp://item/42", "/item/42"),
            ("myapp://about", "/about"),
            ("myapp://about/", "/about"),
            ("myapp:///item/42", "/item/42"),
            ("myapp://item/42?ref=email#top", "/item/42?ref=email"),
            ("myapp://search?q=a%20b", "/search?q=a%20b"),
            ("https://example.com/users/42", "/users/42"),
            ("https://example.com", "/"),
            ("https://example.com/", "/"),
        ]
        for (raw, expected) in cases {
            let url = try XCTUnwrap(URL(string: raw), raw)
            XCTAssertEqual(PyreonDeepLink.normalizedPath(from: url), expected, raw)
        }
    }

    // ─── Tabs: per-tab back stacks (#4060) ───────────────────────────

    private func tabRouter(_ initial: [String] = []) -> PyreonRouter {
        PyreonRouter(
            initialPath: initial,
            tabs: [
                PyreonRouterTab(name: "feed", root: "/feed"),
                PyreonRouterTab(name: "me", root: "/me"),
            ]
        )
    }

    func testTabRouterStartsOnTheFirstTabAtItsRoot() throws {
        let router = tabRouter()
        XCTAssertEqual(router.activeTab, "feed")
        XCTAssertEqual(router.path, [])
        XCTAssertEqual(router.currentPath, "/feed")
    }

    func testPushStaysInsideTheActiveTab() throws {
        let router = tabRouter()
        router.push("/feed/post/1")
        router.push("/users/7") // under no tab root → the active tab
        XCTAssertEqual(router.activeTab, "feed")
        XCTAssertEqual(router.tabPath("feed"), ["/feed/post/1", "/users/7"])
        XCTAssertEqual(router.tabPath("me"), [])
    }

    func testSwitchingTabsKeepsEachStack() throws {
        let router = tabRouter()
        router.push("/feed/post/1")
        router.selectTab("me")
        router.push("/me/settings")
        XCTAssertEqual(router.currentPath, "/me/settings")
        router.selectTab("feed")
        XCTAssertEqual(router.activeTab, "feed")
        XCTAssertEqual(router.currentPath, "/feed/post/1")
        XCTAssertEqual(router.tabPath("feed"), ["/feed/post/1"])
        XCTAssertEqual(router.tabPath("me"), ["/me/settings"])
    }

    func testReselectingTheActiveTabPopsToRoot() throws {
        let router = tabRouter()
        router.push("/feed/post/1")
        router.push("/feed/post/2")
        router.selectTab("feed")
        XCTAssertEqual(router.path, [])
        XCTAssertEqual(router.currentPath, "/feed")
    }

    func testPushUnderAnotherTabRootSelectsItAndPushes() throws {
        let router = tabRouter()
        router.push("/me/settings")
        XCTAssertEqual(router.activeTab, "me")
        XCTAssertEqual(router.path, ["/me/settings"])
        XCTAssertEqual(router.tabPath("feed"), [])
    }

    func testPushOfATabRootSelectsItAndPopsToRoot() throws {
        let router = tabRouter()
        router.push("/me/settings")
        router.selectTab("feed")
        router.push("/me")
        XCTAssertEqual(router.activeTab, "me")
        XCTAssertEqual(router.path, [])
    }

    func testBackPopsOnlyTheActiveTab() throws {
        let router = tabRouter()
        router.push("/feed/post/1")
        router.selectTab("me")
        router.push("/me/settings")
        router.back()
        XCTAssertEqual(router.path, [])
        XCTAssertEqual(router.tabPath("feed"), ["/feed/post/1"])
    }

    func testDeepLinkSelectsTheTabAndPushes() throws {
        let router = tabRouter(["/me/settings"])
        XCTAssertEqual(router.activeTab, "me")
        XCTAssertEqual(router.path, ["/me/settings"])
        XCTAssertEqual(router.currentPath, "/me/settings")
    }

    func testDeepLinkToATabRootSelectsItWithAnEmptyStack() throws {
        let router = tabRouter(["/me"])
        XCTAssertEqual(router.activeTab, "me")
        XCTAssertEqual(router.path, [])
    }

    func testTabPathBindingWritesTheRightStack() throws {
        let router = tabRouter()
        router.push("/feed/post/1")
        router.selectTab("me")
        // SwiftUI popping the (hidden) feed stack must not touch the active one.
        router.tabPathBinding("feed").wrappedValue = []
        XCTAssertEqual(router.tabPath("feed"), [])
        router.push("/me/settings")
        // The swipe-back on the ACTIVE tab writes `path` and re-resolves.
        router.tabPathBinding("me").wrappedValue = []
        XCTAssertEqual(router.path, [])
        XCTAssertEqual(router.currentPath, "/me")
    }

    func testSelectTabIsGatedByGuards() throws {
        let router = tabRouter()
        router.beforeEachGuards.append { $0 != "/me" }
        router.selectTab("me")
        XCTAssertEqual(router.activeTab, "feed")
    }

    func testTabForPicksTheLongestRoot() throws {
        let tabs = [
            PyreonRouterTab(name: "home", root: "/"),
            PyreonRouterTab(name: "me", root: "/me"),
        ]
        XCTAssertEqual(PyreonRouter.tabFor("/me/x?y=1", in: tabs)?.name, "me")
        XCTAssertEqual(PyreonRouter.tabFor("/about", in: tabs)?.name, "home")
        XCTAssertEqual(PyreonRouter.tabFor("/meow", in: tabs)?.name, "home")
    }
}
