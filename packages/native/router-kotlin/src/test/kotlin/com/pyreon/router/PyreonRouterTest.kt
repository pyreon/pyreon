// Smoke tests for the PyreonRouter Kotlin package scaffold.
//
// These exercise the imperative router surface (push / replace /
// back / reset / params) — pure-model tests, no Compose runtime
// required. Per the @pyreon/native-runtime-kotlin convention,
// Composable-level tests defer to per-feature PRs that introduce
// real route handling.
//
// Runs via `java -jar` on the JAR `verify-kotlin.ts` produces
// (`-include-runtime` mode). The `expect` / `expectEq` helpers
// match `@pyreon/native-runtime-kotlin`'s assertion style — keeps
// the smoke harness dependency-free (no JUnit, no kotlinx-test).

package com.pyreon.router

private fun expect(condition: Boolean, message: String) {
    if (!condition) error("EXPECT FAILED: $message")
}

private fun <T> expectEq(actual: T, expected: T, message: String) {
    if (actual != expected) error("EXPECT FAILED: $message (expected=$expected, actual=$actual)")
}

// Counted, never typed: the banner below printed a hard-coded `${80}`, so it
// stayed at 80 however many tests were added or silently skipped.
private var passedTests = 0

private fun runTest(name: String, block: () -> Unit) {
    try {
        block()
        passedTests++
        println("✓ $name")
    } catch (e: Throwable) {
        println("✗ $name: ${e.message}")
        throw e
    }
}

fun main() {
    runTest("fresh router starts with empty stack") {
        val router = PyreonRouter()
        expectEq(router.path.value, emptyList(), "path stack")
        expectEq(router.currentPath, "/", "currentPath sentinel")
    }

    runTest("push appends to stack") {
        val router = PyreonRouter()
        router.push("/users")
        expectEq(router.path.value, listOf("/users"), "after first push")
        expectEq(router.currentPath, "/users", "currentPath after push")

        router.push("/users/123")
        expectEq(router.path.value, listOf("/users", "/users/123"), "after second push")
        expectEq(router.currentPath, "/users/123", "currentPath after nested push")
    }

    runTest("replace overwrites top of stack") {
        val router = PyreonRouter(initialPath = listOf("/login"))
        router.replace("/dashboard")
        expectEq(router.path.value, listOf("/dashboard"), "after replace")
        expectEq(router.currentPath, "/dashboard", "currentPath after replace")
    }

    runTest("replace on empty stack pushes") {
        val router = PyreonRouter()
        router.replace("/home")
        expectEq(router.path.value, listOf("/home"), "replace on empty stack")
    }

    runTest("back pops top of stack") {
        val router = PyreonRouter(initialPath = listOf("/home", "/users", "/users/123"))
        router.back()
        expectEq(router.path.value, listOf("/home", "/users"), "after back")
        expectEq(router.currentPath, "/users", "currentPath after back")
    }

    runTest("back on empty stack is no-op") {
        val router = PyreonRouter()
        router.back()
        expectEq(router.path.value, emptyList(), "back on empty is no-op")
    }

    runTest("reset clears stack") {
        val router = PyreonRouter(initialPath = listOf("/a", "/b", "/c"))
        router.reset()
        expectEq(router.path.value, emptyList(), "after reset")
        expectEq(router.currentPath, "/", "currentPath after reset")
    }

    runTest("initial path populates stack") {
        val router = PyreonRouter(initialPath = listOf("/users/123/posts"))
        expectEq(router.path.value, listOf("/users/123/posts"), "initial path stack")
        expectEq(router.currentPath, "/users/123/posts", "currentPath from initial")
    }

    runTest("params is reactive and writable") {
        val router = PyreonRouter()
        expectEq(router.params.value, emptyMap(), "params starts empty")

        router.params.value = mapOf("id" to "123")
        expectEq(router.params.value["id"], "123", "params reads back")
    }

    runTest("loaderData stores per-path and reads back") {
        val router = PyreonRouter(initialPath = listOf("/users/7"))
        expectEq(router.loaderData.value, emptyMap(), "loaderData starts empty")

        router.setLoaderData("/users/7", "Ada")
        expectEq(router.loaderData.value[router.currentPath], "Ada", "reads current-path entry")
        // A typed cast at the read site mirrors useLoaderData<T>()'s `as? T`.
        expectEq(router.loaderData.value[router.currentPath] as? String, "Ada", "typed cast round-trips")
        expectEq(router.loaderData.value["/other"] as? String, null, "missing path → null")
    }

    // matchPath — route pattern matching (mirrors Swift runtime + web).

    runTest("matchPath literal match / mismatch") {
        expectEq(PyreonRouter.matchPath("/about", "/about"), emptyMap(), "literal match")
        expectEq(PyreonRouter.matchPath("/about", "/contact"), null, "literal mismatch")
    }

    runTest("matchPath captures single :param") {
        expectEq(PyreonRouter.matchPath("/users/123", "/users/:id"), mapOf("id" to "123"), "id param")
        expectEq(
            PyreonRouter.matchPath("/posts/abc/edit", "/posts/:slug/edit"),
            mapOf("slug" to "abc"),
            "slug param",
        )
    }

    runTest("matchPath rejects wrong literal / length") {
        expectEq(PyreonRouter.matchPath("/users/123", "/posts/:id"), null, "wrong literal")
        expectEq(PyreonRouter.matchPath("/users/123/extra", "/users/:id"), null, "too long")
        expectEq(PyreonRouter.matchPath("/users", "/users/:id"), null, "too short")
    }

    runTest("matchPath splat captures the tail") {
        expectEq(
            PyreonRouter.matchPath("/blog/2026/may/post", "/blog/:rest*"),
            mapOf("rest" to "2026/may/post"),
            "splat tail",
        )
        expectEq(
            PyreonRouter.matchPath("/files/readme", "/files/:path*"),
            mapOf("path" to "readme"),
            "splat single segment",
        )
    }

    runTest("matchPath splat requires one segment") {
        expectEq(PyreonRouter.matchPath("/blog", "/blog/:rest*"), null, "splat one-or-more")
    }

    runTest("matchPath splat composes after a :param") {
        expectEq(
            PyreonRouter.matchPath("/u/42/files/a/b", "/u/:id/files/:rest*"),
            mapOf("id" to "42", "rest" to "a/b"),
            "param + splat",
        )
    }

    runTest("matchPath optional :name? present or omitted") {
        expectEq(PyreonRouter.matchPath("/users/7", "/users/:id?"), mapOf("id" to "7"), "optional present")
        expectEq(PyreonRouter.matchPath("/users", "/users/:id?"), emptyMap(), "optional omitted")
        expectEq(PyreonRouter.matchPath("/users", "/users/:id?/edit"), null, "required after optional missing")
        expectEq(PyreonRouter.matchPath("/users/7/extra", "/users/:id?"), null, "longer than full pattern")
    }

    runTest("matchPath tolerates leading/trailing slashes") {
        expectEq(PyreonRouter.matchPath("/about/", "/about"), emptyMap(), "trailing slash")
        expectEq(PyreonRouter.matchPath("/about", "/about/"), emptyMap(), "pattern trailing slash")
        expectEq(PyreonRouter.matchPath("/users/7/", "/users/:id"), mapOf("id" to "7"), "param trailing slash")
        expectEq(PyreonRouter.matchPath("/", "/"), emptyMap(), "root")
    }

    // Round-1 audit fix — loaderData LRU bound (Class C unbounded cache).
    // Pre-fix the map grew monotonically across navigations; cap is 50.

    runTest("loaderData under cap keeps all entries") {
        val router = PyreonRouter()
        for (i in 0 until 10) {
            router.setLoaderData("/path/$i", "value-$i")
        }
        expectEq(router.loaderData.value.size, 10, "all 10 entries present")
        for (i in 0 until 10) {
            expectEq(router.loaderData.value["/path/$i"], "value-$i", "entry $i still there")
        }
    }

    runTest("loaderData at cap evicts oldest on new key") {
        val router = PyreonRouter()
        for (i in 0..PyreonRouter.MAX_LOADER_ENTRIES) {
            router.setLoaderData("/path/$i", "value-$i")
        }
        expectEq(router.loaderData.value.size, PyreonRouter.MAX_LOADER_ENTRIES, "pinned at cap")
        // The first key inserted (/path/0) is evicted; the last is present.
        expect(router.loaderData.value["/path/0"] == null, "oldest key /path/0 was evicted")
        expect(
            router.loaderData.value["/path/${PyreonRouter.MAX_LOADER_ENTRIES}"] != null,
            "newest key still present",
        )
    }

    runTest("loaderData stays bounded under heavy navigation") {
        val router = PyreonRouter()
        for (i in 0 until 500) {
            router.setLoaderData("/p/$i", i)
        }
        expectEq(
            router.loaderData.value.size,
            PyreonRouter.MAX_LOADER_ENTRIES,
            "bounded at cap even after 500 distinct paths",
        )
    }

    runTest("loaderData overwrite of same key does not evict") {
        val router = PyreonRouter()
        for (v in 0 until 100) {
            router.setLoaderData("/same-path", v)
        }
        expectEq(router.loaderData.value.size, 1, "only one entry across 100 overwrites")
        expectEq(router.loaderData.value["/same-path"], 99, "latest value won")
    }

    // Round-2 follow-up — global beforeEach / afterEach guards.

    runTest("beforeEach allows when true") {
        val router = PyreonRouter()
        router.beforeEachGuards.add { _ -> true }
        router.push("/allowed")
        expectEq(router.path.value, listOf("/allowed"), "path advanced")
    }

    runTest("beforeEach blocks when false") {
        val router = PyreonRouter()
        router.beforeEachGuards.add { _ -> false }
        router.push("/blocked")
        expectEq(router.path.value, emptyList(), "path NOT mutated when blocked")
    }

    runTest("beforeEach blocks replace too") {
        val router = PyreonRouter(initialPath = listOf("/start"))
        router.beforeEachGuards.add { _ -> false }
        router.replace("/blocked")
        expectEq(router.path.value, listOf("/start"), "replace also gated")
    }

    runTest("beforeEach AND-chains; any false blocks") {
        val router = PyreonRouter()
        router.beforeEachGuards.add { _ -> true }
        router.beforeEachGuards.add { _ -> false }
        router.beforeEachGuards.add { _ -> true }
        router.push("/blocked")
        expectEq(router.path.value, emptyList(), "AND chain blocked")
    }

    runTest("beforeEach receives the candidate path") {
        val router = PyreonRouter()
        val seen = mutableListOf<String>()
        router.beforeEachGuards.add { p -> seen.add(p); true }
        router.push("/users")
        router.push("/users/42")
        expectEq(seen.toList(), listOf("/users", "/users/42"), "guard sees each candidate")
    }

    runTest("afterEach runs after the path commits") {
        val router = PyreonRouter()
        val observed = mutableListOf<String>()
        router.afterEachHooks.add { committed -> observed.add(committed) }
        router.push("/a")
        router.push("/b")
        expectEq(observed.toList(), listOf("/a", "/b"), "afterEach fan-out")
        expectEq(router.currentPath, "/b", "current path is the latest commit")
    }

    runTest("afterEach skipped when blocked") {
        val router = PyreonRouter()
        router.beforeEachGuards.add { _ -> false }
        var afterCount = 0
        router.afterEachHooks.add { _ -> afterCount += 1 }
        router.push("/blocked")
        expectEq(afterCount, 0, "afterEach did NOT fire on blocked push")
    }

    // ── Per-route beforeEnter (Phase 2 native-readiness gap fix, 2026-06-05) ──
    //
    // Per-route beforeEnter is the RuntimeApi-level analog of the web
    // router's `beforeEnter:` route config. Each RouteRecord carries an
    // optional guard; on push/replace, the matched record's guard runs
    // after the global beforeEach passes. Returning false BLOCKS
    // navigation entirely (URL unchanged) — matches web parity exactly.
    // Composed with global beforeEach: global first (short-circuits if
    // any deny), then per-route (same short-circuit semantic).

    runTest("beforeEnter allows when true") {
        val router = PyreonRouter()
        router.routes.value = listOf(
            RouteRecord(
                path = "/admin",
                component = {},
                beforeEnter = { _ -> true },
            ),
        )
        router.push("/admin")
        expectEq(router.path.value, listOf("/admin"), "beforeEnter true → navigation proceeds")
        expectEq(router.currentPath, "/admin", "currentPath is the new route")
    }

    runTest("beforeEnter blocks when false") {
        val router = PyreonRouter()
        router.routes.value = listOf(
            RouteRecord(
                path = "/admin",
                component = {},
                beforeEnter = { _ -> false },
            ),
        )
        router.push("/admin")
        expectEq(router.path.value, emptyList<String>(), "beforeEnter false → push blocked")
        expectEq(router.currentPath, "/", "currentPath stays at root")
    }

    runTest("beforeEnter blocks replace too") {
        val router = PyreonRouter(initialPath = listOf("/home"))
        router.routes.value = listOf(
            RouteRecord(
                path = "/admin",
                component = {},
                beforeEnter = { _ -> false },
            ),
        )
        router.replace("/admin")
        expectEq(router.path.value, listOf("/home"), "replace blocked by beforeEnter")
    }

    runTest("beforeEnter receives the candidate path") {
        val router = PyreonRouter()
        val seen = mutableListOf<String>()
        router.routes.value = listOf(
            RouteRecord(
                path = "/users/:id",
                component = {},
                beforeEnter = { p -> seen.add(p); true },
            ),
        )
        router.push("/users/42")
        expectEq(seen.toList(), listOf("/users/42"), "beforeEnter sees the candidate")
    }

    runTest("global beforeEach short-circuits before per-route beforeEnter") {
        val router = PyreonRouter()
        var perRouteCalled = false
        router.beforeEachGuards.add { _ -> false }
        router.routes.value = listOf(
            RouteRecord(
                path = "/admin",
                component = {},
                beforeEnter = { _ -> perRouteCalled = true; true },
            ),
        )
        router.push("/admin")
        expectEq(perRouteCalled, false, "per-route gate skipped when global denies")
        expectEq(router.path.value, emptyList<String>(), "blocked")
    }

    runTest("route without beforeEnter passes") {
        val router = PyreonRouter()
        router.routes.value = listOf(
            RouteRecord(path = "/home", component = {}),
        )
        router.push("/home")
        expectEq(router.path.value, listOf("/home"), "no guard → no block")
    }

    runTest("afterEach skipped when beforeEnter blocks") {
        val router = PyreonRouter()
        var afterCount = 0
        router.afterEachHooks.add { _ -> afterCount += 1 }
        router.routes.value = listOf(
            RouteRecord(
                path = "/admin",
                component = {},
                beforeEnter = { _ -> false },
            ),
        )
        router.push("/admin")
        expectEq(afterCount, 0, "afterEach skipped when beforeEnter blocks")
    }

    runTest("beforeEnter runs parent before child in nested chain") {
        val router = PyreonRouter()
        val order = mutableListOf<String>()
        router.routes.value = listOf(
            RouteRecord(
                path = "/app",
                children = listOf(
                    RouteRecord(
                        path = "/app/dashboard",
                        component = {},
                        beforeEnter = { _ -> order.add("child"); true },
                    ),
                ),
                beforeEnter = { _ -> order.add("parent"); true },
                component = {},
            ),
        )
        router.push("/app/dashboard")
        expectEq(order.toList(), listOf("parent", "child"), "parent runs before child")
        expectEq(router.path.value, listOf("/app/dashboard"), "navigation commits")
    }

    runTest("beforeEnter parent deny blocks child") {
        val router = PyreonRouter()
        var childCalled = false
        router.routes.value = listOf(
            RouteRecord(
                path = "/app",
                children = listOf(
                    RouteRecord(
                        path = "/app/dashboard",
                        component = {},
                        beforeEnter = { _ -> childCalled = true; true },
                    ),
                ),
                beforeEnter = { _ -> false },
                component = {},
            ),
        )
        router.push("/app/dashboard")
        expectEq(childCalled, false, "child gate skipped when parent denies")
        expectEq(router.path.value, emptyList<String>(), "blocked")
    }

    runTest("beforeEnter can redirect via router.redirect") {
        var routerVar: PyreonRouter? = null
        val router = PyreonRouter()
        routerVar = router
        router.routes.value = listOf(
            RouteRecord(
                path = "/admin",
                component = {},
                beforeEnter = { _ ->
                    routerVar?.redirect("/login")
                    false
                },
            ),
            RouteRecord(
                path = "/login",
                component = {},
            ),
        )
        router.push("/admin")
        expectEq(router.currentPath, "/login", "redirect inside beforeEnter lands at /login")
    }

    // Throw-redirect pattern — router.redirect(path) inside a guard.

    runTest("redirect outside guard acts like replace") {
        val router = PyreonRouter(initialPath = listOf("/home"))
        router.redirect("/login")
        expectEq(router.path.value, listOf("/login"), "outside-guard redirect == replace")
    }

    runTest("redirect from guard sets target + blocks original") {
        val router = PyreonRouter()
        router.beforeEachGuards.add { path ->
            if (path != "/login") {
                router.redirect("/login")
                false
            } else {
                true
            }
        }
        router.push("/profile")
        expectEq(router.currentPath, "/login", "redirect target wins")
    }

    runTest("redirect target itself is allowed (no infinite recursion)") {
        val router = PyreonRouter()
        val guarded = mutableListOf<String>()
        router.beforeEachGuards.add { path ->
            guarded.add(path)
            if (path == "/admin") {
                router.redirect("/login")
                false
            } else {
                true
            }
        }
        router.push("/admin")
        // Nobody asks about "/login". The root page it replaced is asked about,
        // because Back would lead there.
        expectEq(guarded.toList(), listOf("/admin", "/"), "nested redirect skipped re-check")
        expectEq(router.currentPath, "/login", "ended at redirect target")
    }

    runTest("redirect from guard skips afterEach") {
        val router = PyreonRouter()
        val afterCalls = mutableListOf<String>()
        router.afterEachHooks.add { p -> afterCalls.add(p) }
        router.beforeEachGuards.add { path ->
            if (path == "/admin") {
                router.redirect("/login")
                false
            } else {
                true
            }
        }
        router.push("/admin")
        expectEq(afterCalls.toList(), emptyList(), "no afterEach fires for redirect case")
    }

    // Phase A4 — Route table dispatcher (closes CRIT-2 partial + CRIT-3 partial)
    // 2026-06 native readiness audit. Backwards-compat: apps that don't
    // configure `routes` keep pre-A4 behavior (params stays empty,
    // RouterView is no-op). Apps that DO configure `routes` get
    // matchPath-driven dispatch and useParams populates per navigation.

    runTest("A4 backwards-compat: no routes → params stays empty") {
        val router = PyreonRouter()
        router.push("/users/42")
        expectEq(router.params.value, emptyMap(), "no route table → no params populated")
        router.replace("/users/99")
        expectEq(router.params.value, emptyMap(), "replace too — pre-A4 behavior preserved")
    }

    runTest("A4 push populates params from matched route (CRIT-3 fix)") {
        val router = PyreonRouter(routes = listOf(
            RouteRecord("/users/:id") {},
            RouteRecord("/posts/:slug/edit") {},
        ))
        router.push("/users/42")
        expectEq(router.params.value, mapOf("id" to "42"), "users/:id matched")
        router.push("/posts/hello-world/edit")
        expectEq(router.params.value, mapOf("slug" to "hello-world"), "posts/:slug/edit matched")
    }

    runTest("A4 replace populates params from matched route") {
        val router = PyreonRouter(routes = listOf(
            RouteRecord("/users/:id") {},
        ))
        router.replace("/users/abc")
        expectEq(router.params.value, mapOf("id" to "abc"), "replace populates params")
    }

    runTest("A4 no match clears params (stale params don't leak)") {
        val router = PyreonRouter(routes = listOf(
            RouteRecord("/users/:id") {},
        ))
        router.push("/users/42")
        expectEq(router.params.value, mapOf("id" to "42"), "matched")
        router.push("/about")  // no match
        expectEq(router.params.value, emptyMap(), "no match → params cleared")
    }

    runTest("A4 back() recomputes params from previous route") {
        val router = PyreonRouter(routes = listOf(
            RouteRecord("/users/:id") {},
            RouteRecord("/posts/:slug") {},
        ))
        router.push("/users/1")
        router.push("/posts/hello")
        expectEq(router.params.value, mapOf("slug" to "hello"), "before back: posts/:slug")
        router.back()
        expectEq(router.params.value, mapOf("id" to "1"), "after back: previous route's params")
    }

    runTest("A4 resolveCurrentRoute returns matched record") {
        val router = PyreonRouter(routes = listOf(
            RouteRecord("/") {},
            RouteRecord("/users/:id") {},
        ))
        router.push("/users/7")
        val resolved = router.resolveCurrentRoute()
        expect(resolved != null, "resolved should be non-null")
        expectEq(resolved!!.first.path, "/users/:id", "matched record's path")
        expectEq(resolved.second, mapOf("id" to "7"), "matched record's params")
    }

    runTest("A4 resolveCurrentRoute returns null on no match") {
        val router = PyreonRouter(routes = listOf(
            RouteRecord("/users/:id") {},
        ))
        router.push("/about")
        expect(router.resolveCurrentRoute() == null, "no match → null")
    }

    runTest("A4 declaration order is precedence (first match wins)") {
        val router = PyreonRouter(routes = listOf(
            RouteRecord("/:type/:id") {},  // catch-all FIRST
            RouteRecord("/users/:id") {},  // more specific, declared 2nd
        ))
        router.push("/users/42")
        val resolved = router.resolveCurrentRoute()
        expectEq(resolved!!.first.path, "/:type/:id", "first declared wins")
        expectEq(resolved.second, mapOf("type" to "users", "id" to "42"), "matched the catch-all")
    }

    runTest("A4 initial path populates params at construction time") {
        val router = PyreonRouter(
            initialPath = listOf("/users/42"),
            routes = listOf(RouteRecord("/users/:id") {}),
        )
        expectEq(router.params.value, mapOf("id" to "42"), "params populated by init resolver")
    }

    // Phase B8 — forward() + canGoForward + history semantics
    // 2026-06 native readiness audit. Closes scout-5's "no forward()"
    // finding. Mirror of Swift impl on Kotlin/Compose side.

    runTest("B8 canGoForward starts false") {
        val router = PyreonRouter(initialPath = listOf("/home"))
        expect(!router.canGoForward, "initial: no forward history")
        router.push("/about")
        expect(!router.canGoForward, "after push: no forward history")
    }

    runTest("B8 back() enables forward(); forward() re-navigates") {
        val router = PyreonRouter(initialPath = listOf("/home"))
        router.push("/about")
        expectEq(router.currentPath, "/about", "after push")
        router.back()
        expectEq(router.currentPath, "/home", "after back")
        expect(router.canGoForward, "back populated forward stack")
        router.forward()
        expectEq(router.currentPath, "/about", "forward replayed")
        expect(!router.canGoForward, "forward stack drained")
    }

    runTest("B8 forward() is no-op when stack empty") {
        val router = PyreonRouter(initialPath = listOf("/home"))
        router.forward()
        expectEq(router.currentPath, "/home", "unchanged")
    }

    runTest("B8 push() clears forward history") {
        val router = PyreonRouter(initialPath = listOf("/home"))
        router.push("/a")
        router.push("/b")
        router.back()
        expect(router.canGoForward, "back populated")
        router.push("/c")
        expect(!router.canGoForward, "new push cleared forward")
    }

    runTest("B8 replace() clears forward history") {
        val router = PyreonRouter(initialPath = listOf("/home"))
        router.push("/a")
        router.back()
        expect(router.canGoForward, "back populated")
        router.replace("/b")
        expect(!router.canGoForward, "replace cleared forward")
    }

    runTest("B8 reset() clears both stacks") {
        val router = PyreonRouter(initialPath = listOf("/a", "/b", "/c"))
        router.back()  // forward stack = [/c]
        expect(router.canGoForward, "back populated")
        router.reset()
        expect(!router.canGoForward, "reset cleared forward")
        expectEq(router.path.value, emptyList(), "path also cleared")
    }

    runTest("B8 multi-back / multi-forward preserves order") {
        val router = PyreonRouter(initialPath = listOf("/home"))
        router.push("/a")
        router.push("/b")
        router.push("/c")
        expectEq(router.path.value, listOf("/home", "/a", "/b", "/c"), "after 3 pushes")
        router.back()
        router.back()
        expectEq(router.currentPath, "/a", "after 2 backs")
        router.forward()
        expectEq(router.currentPath, "/b", "forward to /b")
        router.forward()
        expectEq(router.currentPath, "/c", "forward to /c")
        expect(!router.canGoForward, "drained")
    }

    // Phase A7 — Disposer-returning guard registration (Class C fix)
    // 2026-06 native readiness audit. `beforeEachGuards.add(...)` /
    // `afterEachHooks.add(...)` grow unboundedly; `addBeforeEach` /
    // `addAfterEach` return a disposer for lifecycle-bound cleanup.

    runTest("A7 addBeforeEach registers a guard that fires on push") {
        val router = PyreonRouter()
        var fired = false
        router.addBeforeEach { _ -> fired = true; true }
        router.push("/x")
        expect(fired, "guard fired on push")
        expectEq(router.currentPath, "/x", "nav succeeded")
    }

    runTest("A7 addBeforeEach disposer removes ONLY that guard") {
        val router = PyreonRouter()
        var aFires = 0
        var bFires = 0
        val disposeA = router.addBeforeEach { _ -> aFires += 1; true }
        router.addBeforeEach { _ -> bFires += 1; true }
        router.push("/1")
        expectEq(aFires, 1, "A fired on push 1")
        expectEq(bFires, 1, "B fired on push 1")
        disposeA()
        router.push("/2")
        expectEq(aFires, 1, "A removed — no second fire")
        expectEq(bFires, 2, "B still attached")
    }

    runTest("A7 addBeforeEach disposer is idempotent") {
        val router = PyreonRouter()
        var fires = 0
        val dispose = router.addBeforeEach { _ -> fires += 1; true }
        dispose()
        dispose()  // no-op, no crash
        router.push("/x")
        expectEq(fires, 0, "guard removed; no fire")
    }

    runTest("A7 addBeforeEach returning false blocks navigation") {
        val router = PyreonRouter()
        router.addBeforeEach { path -> path != "/blocked" }
        router.push("/ok")
        expectEq(router.currentPath, "/ok", "ok path nav succeeded")
        router.push("/blocked")
        expectEq(router.currentPath, "/ok", "blocked path rejected")
    }

    runTest("A7 disposable + legacy guards coexist; legacy walks first") {
        val router = PyreonRouter()
        val order = mutableListOf<String>()
        router.beforeEachGuards.add { _ -> order.add("legacy"); true }
        router.addBeforeEach { _ -> order.add("disposable"); true }
        router.push("/x")
        expectEq(order.toList(), listOf("legacy", "disposable"), "legacy first, then disposable")
    }

    runTest("A7 addAfterEach + disposer mirror addBeforeEach") {
        val router = PyreonRouter()
        val fires = mutableListOf<String>()
        val dispose = router.addAfterEach { p -> fires.add(p) }
        router.push("/a")
        router.push("/b")
        expectEq(fires.toList(), listOf("/a", "/b"), "both pushes fired the hook")
        dispose()
        router.push("/c")
        expectEq(fires.toList(), listOf("/a", "/b"), "after dispose: no more fires")
    }

    runTest("A7 clearDisposableBeforeEachGuards keeps legacy intact") {
        val router = PyreonRouter()
        var legacyFires = 0
        var disposableFires = 0
        router.beforeEachGuards.add { _ -> legacyFires += 1; true }
        router.addBeforeEach { _ -> disposableFires += 1; true }
        router.addBeforeEach { _ -> disposableFires += 1; true }
        router.clearDisposableBeforeEachGuards()
        router.push("/x")
        expectEq(legacyFires, 1, "legacy still attached")
        expectEq(disposableFires, 0, "all disposable cleared")
    }

    runTest("A7 clearDisposableAfterEachHooks keeps legacy intact") {
        val router = PyreonRouter()
        var legacyFires = 0
        var disposableFires = 0
        router.afterEachHooks.add { _ -> legacyFires += 1 }
        router.addAfterEach { _ -> disposableFires += 1 }
        router.addAfterEach { _ -> disposableFires += 1 }
        router.clearDisposableAfterEachHooks()
        router.push("/x")
        expectEq(legacyFires, 1, "legacy still attached")
        expectEq(disposableFires, 0, "all disposable cleared")
    }

    // Phase A6 — Wildcard-404 catch-all (builds on A4)
    // 2026-06 native readiness audit. RouterView renders
    // notFoundComponent on no-match instead of falling through
    // silently. Backward-compat: null notFoundComponent keeps
    // pre-A6 behavior.

    runTest("A6 notFoundComponent defaults to null (pre-A6 unchanged)") {
        val router = PyreonRouter()
        expect(router.notFoundComponent.value == null, "default is null")
    }

    runTest("A6 constructor accepts notFoundComponent and stores it") {
        val router = PyreonRouter(
            routes = listOf(RouteRecord("/") {}),
            notFoundComponent = {},
        )
        expect(router.notFoundComponent.value != null, "stored from constructor")
    }

    runTest("A6 notFoundComponent runtime assign works") {
        val router = PyreonRouter()
        expect(router.notFoundComponent.value == null, "starts null")
        router.notFoundComponent.value = {}
        expect(router.notFoundComponent.value != null, "after assign: set")
    }

    runTest("A6 notFoundComponent does NOT intercept matched routes") {
        val router = PyreonRouter(
            routes = listOf(RouteRecord("/users/:id") {}),
            notFoundComponent = {},
        )
        router.push("/users/7")
        expectEq(router.params.value, mapOf("id" to "7"), "matched route still wins")
        expect(router.resolveCurrentRoute() != null, "match still resolves")
    }

    runTest("A6 notFoundComponent no-match keeps params empty") {
        val router = PyreonRouter(
            routes = listOf(RouteRecord("/users/:id") {}),
            notFoundComponent = {},
        )
        router.push("/about")  // no match
        expectEq(router.params.value, emptyMap(), "no match → params empty")
        expect(router.resolveCurrentRoute() == null, "no resolve")
        // The 404 is RouterView's render-time fallback. The router
        // model itself doesn't pretend the no-match path was matched
        // by some catch-all route.
    }

    // Phase A4.5 — Nested route depth indexing (closes rest of CRIT-2)
    // 2026-06 native readiness audit. RouteRecord gains `children`;
    // router walks the tree recursively; matched chain has one entry
    // per nesting level. params is MERGED across the chain.

    runTest("A4.5 flat routes yield single-entry chain (backward-compat)") {
        val router = PyreonRouter(routes = listOf(
            RouteRecord("/about") {},
        ))
        router.push("/about")
        val chain = router.resolveCurrentChain()
        expectEq(chain?.size, 1, "single entry")
        expectEq(chain?.get(0)?.first?.path, "/about", "matched the leaf")
    }

    runTest("A4.5 nested route yields parent-child chain") {
        val router = PyreonRouter(routes = listOf(
            RouteRecord(
                "/app",
                children = listOf(
                    RouteRecord("/app/dashboard") {},
                    RouteRecord("/app/profile") {},
                ),
            ) {},
        ))
        router.push("/app/dashboard")
        val chain = router.resolveCurrentChain()
        expectEq(chain?.size, 2, "parent + child = 2 entries")
        expectEq(chain?.get(0)?.first?.path, "/app", "parent at depth 0")
        expectEq(chain?.get(1)?.first?.path, "/app/dashboard", "child at depth 1")
    }

    runTest("A4.5 parent exact match wins over children") {
        val router = PyreonRouter(routes = listOf(
            RouteRecord(
                "/app",
                children = listOf(
                    RouteRecord("/app/dashboard") {},
                ),
            ) {},
        ))
        router.push("/app")  // exact parent match
        val chain = router.resolveCurrentChain()
        expectEq(chain?.size, 1, "single entry — exact match")
        expectEq(chain?.get(0)?.first?.path, "/app", "matched the parent")
    }

    runTest("A4.5 nested params merge across chain") {
        val router = PyreonRouter(routes = listOf(
            RouteRecord(
                "/t/:tenant",
                children = listOf(
                    RouteRecord("/t/:tenant/users/:id") {},
                ),
            ) {},
        ))
        router.push("/t/acme/users/42")
        expectEq(
            router.params.value,
            mapOf("tenant" to "acme", "id" to "42"),
            "merged params across chain",
        )
        val chain = router.resolveCurrentChain()
        expectEq(chain?.size, 2, "parent + child")
        expectEq(chain?.get(0)?.second, emptyMap(), "parent didn't match → empty params at depth 0")
        expectEq(
            chain?.get(1)?.second,
            mapOf("tenant" to "acme", "id" to "42"),
            "leaf matched → full params at depth 1",
        )
    }

    runTest("A4.5 no-match clears params") {
        val router = PyreonRouter(routes = listOf(
            RouteRecord(
                "/app",
                children = listOf(
                    RouteRecord("/app/dashboard") {},
                ),
            ) {},
        ))
        router.push("/app/dashboard")
        expect(router.resolveCurrentChain() != null, "matched chain present")
        router.push("/unrelated")  // no match
        expect(router.resolveCurrentChain() == null, "no match → null chain")
        expectEq(router.params.value, emptyMap(), "params cleared on no-match")
    }

    runTest("A4.5 three-level nesting yields three-entry chain") {
        val router = PyreonRouter(routes = listOf(
            RouteRecord(
                "/a",
                children = listOf(
                    RouteRecord(
                        "/a/b",
                        children = listOf(
                            RouteRecord("/a/b/c") {},
                        ),
                    ) {},
                ),
            ) {},
        ))
        router.push("/a/b/c")
        val chain = router.resolveCurrentChain()
        expectEq(chain?.size, 3, "deep nesting → 3 entries")
        expectEq(chain?.get(0)?.first?.path, "/a", "level 0")
        expectEq(chain?.get(1)?.first?.path, "/a/b", "level 1")
        expectEq(chain?.get(2)?.first?.path, "/a/b/c", "level 2")
    }

    runTest("A4.5 resolveCurrentRoute returns TOP of chain (back-compat)") {
        val router = PyreonRouter(routes = listOf(
            RouteRecord(
                "/app",
                children = listOf(
                    RouteRecord("/app/dashboard") {},
                ),
            ) {},
        ))
        router.push("/app/dashboard")
        expectEq(
            router.resolveCurrentRoute()?.first?.path,
            "/app",
            "TOP of chain is the parent (back-compat for A4 API)",
        )
    }


    // Search parameters — the 1:1 mirror of PyreonRouterQueryTests on the Swift
    // side. `query` was advertised in this file's header since the C1 scaffold
    // and never implemented, so a path carrying `?...` went into matchPath
    // whole: `/users/42?tab=a` captured id == "42?tab=a" and a static route
    // stopped matching. Every deep link with a query string hit that.
    runTest("matchPath ignores ?query and #fragment") {
        expectEq(PyreonRouter.matchPath("/users/42?tab=a", "/users/:id")?.get("id"), "42", "query stripped")
        expectEq(PyreonRouter.matchPath("/users/42#top", "/users/:id")?.get("id"), "42", "fragment stripped")
        expectEq(PyreonRouter.matchPath("/users/42?a=1#top", "/users/:id")?.get("id"), "42", "both stripped")
        expectEq(PyreonRouter.matchPath("/settings?tab=profile", "/settings") != null, true, "static route still matches")
    }

    runTest("parseQuery matches URLSearchParams semantics") {
        expectEq(PyreonRouter.parseQuery("q=cat&page=2")["q"], "cat", "first pair")
        expectEq(PyreonRouter.parseQuery("q=cat&page=2")["page"], "2", "second pair")
        expectEq(PyreonRouter.parseQuery("flag")["flag"], "", "bare key is empty-valued")
        expectEq(PyreonRouter.parseQuery("a=1&a=2")["a"], "1", "first value wins")
        expectEq(PyreonRouter.parseQuery("=x&b=1"), mapOf("b" to "1"), "empty key skipped")
        expectEq(PyreonRouter.parseQuery("").isEmpty(), true, "empty query")
        expectEq(PyreonRouter.parseQuery("q=two+words")["q"], "two words", "plus decodes to space")
        expectEq(PyreonRouter.parseQuery("q=a%26b")["q"], "a&b", "percent decodes")
    }

    runTest("serializeQuery is sorted and stable") {
        expectEq(PyreonRouter.serializeQuery(mapOf("b" to "2", "a" to "1")), "a=1&b=2", "sorted")
        expectEq(PyreonRouter.serializeQuery(mapOf("q" to "a&b")), "q=a%26b", "encoded")
        expectEq(PyreonRouter.serializeQuery(emptyMap()), "", "empty")
    }

    // The same rows are in the tests of the web router and of the Swift router.
    runTest("a query is read as UTF-8, as on the web") {
        val rows = listOf(
            "caf%C3%A9" to "caf\u00E9",
            "caf%c3%a9" to "caf\u00E9",
            "caf\u00E9" to "caf\u00E9",
            "%E2%82%AC" to "\u20AC",
            "%F0%9F%98%80" to "\uD83D\uDE00",
            "50%" to "50%",
            "%4" to "%4",
            "%ZZ" to "%ZZ",
            "%-1" to "%-1",
            "two+words" to "two words",
            "a%2Bb" to "a+b",
            "a+b%" to "a b%",
            "%C3%A9+%ZZ" to "\u00E9 %ZZ",
            "%E9t" to "\uFFFDt",
            "%F0%9Fx" to "\uFFFDx",
        )
        for ((raw, text) in rows) {
            expectEq(PyreonRouter.parseQuery("q=$raw"), mapOf("q" to text), "the value $raw")
            expectEq(PyreonRouter.parseQuery("$raw=1"), mapOf(text to "1"), "the key $raw")
        }
    }

    runTest("a query is written as UTF-8, as on the web") {
        val rows = listOf(
            "caf\u00E9" to "caf%C3%A9",
            "\u20AC" to "%E2%82%AC",
            "\uD83D\uDE00" to "%F0%9F%98%80",
            "%" to "%25",
            "%ZZ" to "%25ZZ",
            "a+b" to "a%2Bb",
            "two words" to "two%20words",
            "A-z_0.9~" to "A-z_0.9~",
        )
        for ((text, raw) in rows) {
            expectEq(PyreonRouter.serializeQuery(mapOf(text to text)), "$raw=$raw", "written: $raw")
            expectEq(PyreonRouter.parseQuery("$raw=$raw"), mapOf(text to text), "read back: $raw")
        }
        val router = PyreonRouter()
        router.push("/search?q=caf%C3%A9")
        router.setQueryParam("page", "2")
        expectEq(router.currentPath, "/search?page=2&q=caf%C3%A9", "another parameter leaves it as it is")
    }

    runTest("query tracks navigation and clears on leaving") {
        val router = PyreonRouter()
        router.push("/search?q=cat&page=2")
        expectEq(router.query.value["q"], "cat", "q parsed")
        expectEq(router.query.value["page"], "2", "page parsed")
        router.push("/about")
        expectEq(router.query.value.isEmpty(), true, "cleared on navigate away")
    }

    runTest("setQueryParam rewrites top of stack in place") {
        val router = PyreonRouter()
        router.push("/search?q=cat")
        val depth = router.path.value.size
        router.setQueryParam("page", "2")
        expectEq(router.query.value["page"], "2", "param set")
        expectEq(router.currentPath, "/search?page=2&q=cat", "url rewritten, sorted")
        expectEq(router.path.value.size, depth, "replace semantics — no back entry")
        router.setQueryParam("q", null)
        expectEq(router.query.value["q"], null, "param removed")
        expectEq(router.currentPath, "/search?page=2", "url rewritten after removal")
    }

    runTest("setQueryParam keeps the route RESOLVED — the page must not vanish") {
        // The test above asserts the URL string and the query map. Neither says
        // the page still RENDERS, and that is what a user notices.
        //
        // A device run showed the whole composition disappear on a url-state
        // write: 36 tagged nodes before the click, none in either semantics
        // tree after it. That is exactly what RouterView produces when
        // resolveCurrentChain() returns null and no notFoundComponent is set —
        // so this asserts the chain SURVIVES the rewrite.
        //
        // matchPath strips `?query` before matching, so it should. If this
        // passes, the disappearance is downstream of resolution and the next
        // suspect is RouterView's recomposition, not the route table.
        val router = PyreonRouter(routes = listOf(RouteRecord("/toolkit") {}))
        router.push("/toolkit")
        expectEq(router.resolveCurrentChain() != null, true, "resolves before the write")
        router.setQueryParam("filter", "done")
        expectEq(router.currentPath, "/toolkit?filter=done", "url rewritten")
        expectEq(
            router.resolveCurrentChain() != null,
            true,
            "STILL resolves after the query rewrite",
        )
        expectEq(router.query.value["filter"], "done", "and the value is readable")
    }

    runTest("setQueryParam keeps a PARAMETERISED route resolved too") {
        // The dynamic-segment case, since matchPath walks segments and a query
        // glued to the last one is where a strip would most plausibly be missed.
        val router = PyreonRouter(routes = listOf(RouteRecord("/tasks/:id") {}))
        router.push("/tasks/7")
        router.setQueryParam("tab", "notes")
        expectEq(router.resolveCurrentChain() != null, true, "still resolves")
        expectEq(router.params.value["id"], "7", "and the path param survives")
    }

    // Native twin of web #4814: a query-only navigation (every url-state write)
    // must not re-run the route's loader or hide its data. The emitted
    // `PyreonRouteLoader(path = currentPath)` and `useLoaderData()` keyed
    // `loaderData` by the full URL, so `/search?q=dog` missed `/search?q=cat`.
    runTest("loader key excludes the query") {
        val router = PyreonRouter()
        router.push("/search?q=cat")
        router.setLoaderData(router.currentPath, "results")
        expectEq(router.loaderData.value.keys.toList(), listOf("/search"), "stored under the route")
        router.setQueryParam("q", "dog")
        expectEq(router.currentPath, "/search?q=dog", "url still rewritten")
        expectEq(router.routePath, "/search", "route part unchanged")
        expectEq(router.loaderData.value[router.routePath], "results", "data still found after the write")
        expectEq(PyreonRouter.loaderKey("/search?q=dog#top"), "/search", "loaderKey drops query + fragment")
    }

    runTest("setQueryParam on the root is reflected in currentPath") {
        val router = PyreonRouter()
        router.setQueryParam("filter", "open")
        expectEq(router.path.value, emptyList(), "no stack entry for the root")
        expectEq(router.currentPath, "/?filter=open", "root query reflected")
        router.push("/about")
        expectEq(router.query.value.isEmpty(), true, "cleared on navigate away")
        router.back()
        expectEq(router.query.value["filter"], "open", "root query restored on back")
    }

    // Same shape as the Swift router: `path` / `tabPaths` hold routes only, the
    // query lives beside each entry, and a same-route replace on the root does
    // not push a duplicate root entry.
    runTest("path holds routes only; a query write keeps the element") {
        val router = PyreonRouter()
        router.push("/search?q=cat")
        expectEq(router.path.value, listOf("/search"), "route only")
        router.setQueryParam("q", "dog")
        router.replace("/search?q=bird")
        expectEq(router.path.value, listOf("/search"), "element unchanged")
        expectEq(router.currentPath, "/search?q=bird", "url reassembled")
    }

    runTest("same-route replace on the root does not push a duplicate root") {
        val router = PyreonRouter()
        router.replace("/?filter=done")
        expectEq(router.path.value, emptyList(), "no root copy pushed")
        expectEq(router.currentPath, "/?filter=done", "root query updated")
        expectEq(router.query.value["filter"], "done", "query parsed")
    }

    runTest("a direct path / tabPaths write with a query is normalised") {
        val router = PyreonRouter()
        router.path.value = listOf("/search?q=x")
        expectEq(router.path.value, listOf("/search"), "element split")
        expectEq(router.currentPath, "/search?q=x", "query kept on the entry")
        router.setQueryParam("q", "y")
        expectEq(router.currentPath, "/search?q=y", "no doubled query")
        val tabbed = PyreonRouter(
            tabs = listOf(PyreonRouterTab("a", "/a"), PyreonRouterTab("b", "/b")),
        )
        tabbed.tabPaths.value = mapOf("b" to listOf("/b/y?z=2"))
        expectEq(tabbed.tabPath("b"), listOf("/b/y"), "tab element split")
        expectEq(tabbed.tabTop("b"), "/b/y?z=2", "tab top carries the query")
        tabbed.selectTab("b")
        expectEq(tabbed.currentPath, "/b/y?z=2", "restored on activation")
    }

    runTest("the fragment is kept") {
        val router = PyreonRouter()
        router.push("/doc?x=1#sec")
        expectEq(router.path.value, listOf("/doc"), "route only")
        expectEq(router.currentPath, "/doc?x=1#sec", "fragment kept")
        router.setQueryParam("x", "2")
        expectEq(router.currentPath, "/doc?x=2#sec", "fragment survives a query write")
    }

    runTest("query survives an unmatched path") {
        val router = PyreonRouter(routes = listOf(RouteRecord("/known") {}))
        router.push("/unknown?ref=email")
        expectEq(router.query.value["ref"], "email", "404 pages need their query too")
        expectEq(router.params.value.isEmpty(), true, "no params on a miss")
    }

    // ── Deep-link URI → route path (#3984) ──────────────────────────────────────
    // `myapp://item/42` reached the router as `/42`: the host was folded in only when the path
    // was EMPTY, so the most common custom-scheme shape lost its first segment.
    runTest("deep link: a custom scheme's host is the first route segment") {
        expectEq(PyreonDeepLink.pathFor("myapp", "item", "/42"), "/item/42", "myapp://item/42")
        expectEq(PyreonDeepLink.pathFor("myapp", "about", ""), "/about", "host-only link")
        expectEq(PyreonDeepLink.pathFor("myapp", "about", "/"), "/about", "host + bare slash")
        expectEq(PyreonDeepLink.pathFor("myapp", "a", "/b/c"), "/a/b/c", "deep path")
        expectEq(PyreonDeepLink.pathFor("myapp", "", "/item/42"), "/item/42", "myapp:///item/42 (empty host)")
        expectEq(PyreonDeepLink.pathFor("myapp", null, "item/42"), "/item/42", "no host, relative path")
    }

    runTest("deep link: a web link's host is its domain, never part of the route") {
        expectEq(PyreonDeepLink.pathFor("https", "example.com", "/users/42"), "/users/42", "https")
        expectEq(PyreonDeepLink.pathFor("HTTP", "example.com", "/users/42"), "/users/42", "scheme is case-insensitive")
        expectEq(PyreonDeepLink.pathFor("https", "example.com", ""), "/", "bare domain is home")
        expectEq(PyreonDeepLink.pathFor("https", "example.com", "/"), "/", "domain + slash is home")
    }

    // The query used to be dropped, so a link could never set a useUrlState value.
    runTest("deep link: the query travels with the path, still encoded") {
        expectEq(PyreonDeepLink.pathFor("myapp", "search", "", "q=a%20b&page=2"), "/search?q=a%20b&page=2", "custom scheme")
        expectEq(PyreonDeepLink.pathFor("https", "example.com", "", "q=cat"), "/?q=cat", "web link to home")
        expectEq(PyreonDeepLink.pathFor("myapp", "search", "", ""), "/search", "empty query adds nothing")
    }

    runTest("deep link: a URI that yields nothing routes home instead of being dropped") {
        expectEq(PyreonDeepLink.pathFor(null, null, null), "/", "all null")
        expectEq(PyreonDeepLink.pathFor("myapp", "", ""), "/", "empty host and path")
    }

    // ── Tabs: per-tab back stacks (#4060) ───────────────────────────────────────
    fun tabRouter(initial: List<String> = emptyList()) = PyreonRouter(
        initialPath = initial,
        tabs = listOf(PyreonRouterTab("feed", "/feed"), PyreonRouterTab("me", "/me")),
    )

    runTest("tabs: starts on the first tab at its root") {
        val r = tabRouter()
        expectEq(r.activeTab.value, "feed", "active")
        expectEq(r.path.value, emptyList<String>(), "empty stack")
        expectEq(r.currentPath, "/feed", "currentPath is the tab root")
    }

    runTest("tabs: push stays inside the active tab; switching keeps each stack") {
        val r = tabRouter()
        r.push("/feed/post/1")
        r.selectTab("me")
        r.push("/me/settings")
        expectEq(r.tabTop("feed"), "/feed/post/1", "hidden tab keeps its top")
        r.selectTab("feed")
        expectEq(r.currentPath, "/feed/post/1", "back on feed's top")
        expectEq(r.tabPath("me"), listOf("/me/settings"), "me's stack kept")
    }

    runTest("tabs: re-selecting the active tab pops it to root") {
        val r = tabRouter()
        r.push("/feed/post/1")
        r.push("/feed/post/2")
        r.selectTab("feed")
        expectEq(r.path.value, emptyList<String>(), "popped")
        expectEq(r.currentPath, "/feed", "at root")
    }

    runTest("tabs: a path under another tab root selects it and pushes") {
        val r = tabRouter()
        r.push("/me/settings")
        expectEq(r.activeTab.value, "me", "switched")
        expectEq(r.path.value, listOf("/me/settings"), "pushed onto me")
        r.push("/feed")
        expectEq(r.activeTab.value, "feed", "tab root selects")
        expectEq(r.path.value, emptyList<String>(), "and pops to root")
    }

    runTest("tabs: back pops only the active tab; a deep link selects then pushes") {
        val r = tabRouter()
        r.push("/feed/post/1")
        r.selectTab("me")
        r.push("/me/settings")
        r.back()
        expectEq(r.path.value, emptyList<String>(), "me popped")
        expectEq(r.tabPath("feed"), listOf("/feed/post/1"), "feed untouched")
        val d = tabRouter(listOf("/me/settings"))
        expectEq(d.activeTab.value, "me", "deep link selects me")
        expectEq(d.path.value, listOf("/me/settings"), "and pushes onto its root")
    }

    runTest("tabs: selectTab is gated by guards") {
        val r = tabRouter()
        r.beforeEachGuards.add { it != "/me" }
        r.selectTab("me")
        expectEq(r.activeTab.value, "feed", "blocked")
    }

    // ── Cold deep links are gated by beforeEnter ────────────────────────────
    // The initial path (default: the pending inbound deep link) used to be
    // assigned straight to `path`, so an app cold-launched by a URL opened on a
    // route whose `beforeEnter` refuses it, while a warm link was gated. Twin
    // of the Swift router's testColdDeepLinkIsGatedByBeforeEnter.
    fun guarded(allow: Boolean) = listOf(
        RouteRecord(path = "/admin/:section", component = {}, beforeEnter = { _ -> allow }),
    )

    runTest("cold deep link: a refused initial path falls back to root with no params") {
        val r = PyreonRouter(initialPath = listOf("/admin/billing"), routes = guarded(false))
        expectEq(r.path.value, emptyList<String>(), "refused → root")
        expectEq(r.currentPath, "/", "currentPath is root")
        expectEq(r.params.value, emptyMap<String, String>(), "refused path contributes no params")
    }

    runTest("cold deep link: the DEFAULT initialPath (pending link) is gated too") {
        // No live router: the link is parked as PENDING, exactly as on a cold launch.
        PyreonDeepLink.reset()
        PyreonDeepLink.receive("/admin/billing")
        val r = PyreonRouter(routes = guarded(false))
        expectEq(r.path.value, emptyList<String>(), "pending link refused")
        PyreonDeepLink.reset()
    }

    runTest("cold deep link: an allowed initial path is kept, with its params") {
        val r = PyreonRouter(initialPath = listOf("/admin/billing"), routes = guarded(true))
        expectEq(r.path.value, listOf("/admin/billing"), "kept")
        expectEq(r.params.value, mapOf("section" to "billing"), "params")
    }

    runTest("cold deep link: a path with no matching route is kept (404 is not the guard's job)") {
        val r = PyreonRouter(initialPath = listOf("/nope"), routes = emptyList())
        expectEq(r.path.value, listOf("/nope"), "kept")
    }

    runTest("cold deep link: a nested layout's beforeEnter gates its child") {
        val routes = listOf(
            RouteRecord(
                path = "/admin",
                component = {},
                beforeEnter = { _ -> false },
                children = listOf(RouteRecord(path = "/admin/billing", component = {})),
            ),
        )
        val r = PyreonRouter(initialPath = listOf("/admin/billing"), routes = routes)
        expectEq(r.path.value, emptyList<String>(), "parent guard refuses the child")
    }

    runTest("cold deep link: a tab router refuses the guarded entry and stays on the tab root") {
        val r = PyreonRouter(
            initialPath = listOf("/me/settings"),
            routes = listOf(RouteRecord(path = "/me/settings", component = {}, beforeEnter = { _ -> false })),
            tabs = listOf(PyreonRouterTab("feed", "/feed"), PyreonRouterTab("me", "/me")),
        )
        expectEq(r.path.value, emptyList<String>(), "not pushed")
        expectEq(r.activeTab.value, "feed", "opens on the first tab, not the target's")
    }

    runTest("cold deep link: a refused tab ROOT does not render through the tab selection") {
        val r = PyreonRouter(
            initialPath = listOf("/me"),
            routes = listOf(RouteRecord(path = "/me", component = {}, beforeEnter = { _ -> false })),
            tabs = listOf(PyreonRouterTab("feed", "/feed"), PyreonRouterTab("me", "/me")),
        )
        expectEq(r.currentPath, "/feed", "guarded tab root not shown")
    }

    // ── The global guards and hooks cover the initial path ──────────────────
    // The call shape is the one the compiler emits.
    runTest("launch link: behaves like the same link in a running app") {
        val tabs = listOf(PyreonRouterTab("feed", "/feed"), PyreonRouterTab("me", "/me"))
        val allow: (String) -> Boolean = { !it.startsWith("/admin") && it != "/me" }
        for (tabSet in listOf(emptyList(), tabs)) {
            for (target in listOf("/admin", "/admin/billing?tab=1", "/me", "/me/settings", "/item/42", "/item/42?q=cat")) {
                val launchHooks = mutableListOf<String>()
                val runningHooks = mutableListOf<String>()

                PyreonDeepLink.reset()
                PyreonDeepLink.receive(target)
                val launched = PyreonRouter(
                    tabs = tabSet,
                    beforeEach = listOf<(String) -> Boolean>(allow),
                    afterEach = listOf<(String) -> Unit>({ launchHooks.add(it) }),
                )

                PyreonDeepLink.reset()
                val running = PyreonRouter(
                    tabs = tabSet,
                    beforeEach = listOf<(String) -> Boolean>(allow),
                    afterEach = listOf<(String) -> Unit>({ runningHooks.add(it) }),
                )
                PyreonDeepLink.receive(target)

                expectEq(launched.currentPath, running.currentPath, "$target currentPath")
                expectEq(launched.path.value, running.path.value, "$target path")
                expectEq(launched.activeTab.value, running.activeTab.value, "$target tab")
                expectEq(launched.query.value, running.query.value, "$target query")
                expectEq(launchHooks.toList(), emptyList<String>(), "$target: the page the app opens on is not a navigation")
                val path = PyreonRouter.canonicalPath(target)
                expectEq(runningHooks.toList(), if (allow(path)) listOf(path) else emptyList(), "$target hooks")
            }
        }
        PyreonDeepLink.reset()
    }

    // The order of the web router (#5372), on every way to a page: the global
    // guards (of the config, appended, added), then the `beforeEnter` of each
    // matched route, parent first. The first refusal ends it. Twin of the Swift
    // router's testEveryWayToAPageRunsTheGuardsInOneOrder.
    runTest("every way to a page runs the guards in one order") {
        val page = "/admin/users"
        val atLaunch = listOf("config", "parent", "child")
        val later = listOf("config", "appended", "added", "parent", "child")
        val tabs = listOf(PyreonRouterTab("feed", "/feed"), PyreonRouterTab("users", page))
        class Way(
            val name: String,
            // The guards that can be there when the page is asked for.
            val steps: List<String>,
            val tabs: List<PyreonRouterTab> = emptyList(),
            val link: String? = null,
            val go: (PyreonRouter) -> Unit = {},
        )
        val ways = listOf(
            Way("push", later) { it.push(page) },
            Way("replace", later) { it.replace(page) },
            Way("a link to the running app", later) { PyreonDeepLink.receive(page) },
            Way("a tab", later, tabs) { it.selectTab("users") },
            Way("a link that launches the app", atLaunch, link = page),
            Way("the root page", atLaunch, tabs.takeLast(1)),
        )
        for (way in ways) {
            for (refusing in way.steps + null) {
                val calls = mutableListOf<String>()
                val step = { name: String ->
                    { path: String ->
                        if (path == page) calls.add(name)
                        path != page || name != refusing
                    }
                }
                PyreonDeepLink.reset()
                way.link?.let { PyreonDeepLink.receive(it) }
                val users = RouteRecord(path = page, component = {}, beforeEnter = step("child"))
                val admin = RouteRecord(path = "/admin", component = {}, beforeEnter = step("parent"), children = listOf(users))
                val r = PyreonRouter(routes = listOf(admin), tabs = way.tabs, beforeEach = listOf<(String) -> Boolean>(step("config")))
                r.beforeEachGuards.add(step("appended"))
                r.addBeforeEach(step("added"))
                way.go(r)

                val what = "${way.name}, refused by ${refusing ?: "nobody"}"
                val ran = if (refusing == null) way.steps else way.steps.take(way.steps.indexOf(refusing) + 1)
                expectEq(calls.toList(), ran, what)
                expectEq(r.currentPath == page && !r.rootRefused(), refusing == null, what)
            }
        }
        PyreonDeepLink.reset()
    }

    // Guards and hooks receive the path the page is chosen by, however the URL
    // is written and however it arrives.
    runTest("guards and hooks receive the path the page is chosen by") {
        val rows = listOf(
            Triple("/item/42", "/item/42", true),
            Triple("/item/42?q=cat", "/item/42", true),
            Triple("/item/42#top", "/item/42", true),
            Triple("/item/42#top?q=cat", "/item/42", true),
            Triple("/item/42/", "/item/42", true),
            Triple("//item//42", "/item/42", true),
            Triple("/%69tem/42", "/%69tem/42", false),
        )
        for ((url, path, matches) in rows) {
            for (arrival in listOf("launch", "running", "push")) {
                val guarded = mutableListOf<String>()
                val entered = mutableListOf<String>()
                val hooked = mutableListOf<String>()
                PyreonDeepLink.reset()
                if (arrival == "launch") PyreonDeepLink.receive(url)
                val r = PyreonRouter(
                    routes = listOf(RouteRecord(path = "/item/:id", component = {}, beforeEnter = { entered.add(it); true })),
                    beforeEach = listOf<(String) -> Boolean>({ guarded.add(it); true }),
                    afterEach = listOf<(String) -> Unit>({ hooked.add(it) }),
                )
                if (arrival == "running") PyreonDeepLink.receive(url)
                if (arrival == "push") r.push(url)

                val what = "$arrival $url"
                expectEq(guarded.filter { it != "/" }, listOf(path), "$what guard")
                expectEq(entered.toList(), if (matches) listOf(path) else emptyList(), "$what beforeEnter")
                expectEq(hooked.toList(), if (arrival == "launch") emptyList() else listOf(path), "$what hook")
                expectEq(PyreonRouter.canonicalPath(r.currentPath), path, "$what current path")
                expectEq(r.params.value["id"], if (matches) "42" else null, "$what param")
            }
        }
        PyreonDeepLink.reset()
    }

    runTest("a guard for one path covers every spelling of it") {
        for (url in listOf("/admin", "/admin?x=1", "/admin#a", "/admin/", "//admin", "/admin/?x=1#a")) {
            PyreonDeepLink.reset()
            PyreonDeepLink.receive(url)
            val r = PyreonRouter(beforeEach = listOf<(String) -> Boolean>({ it != "/admin" }))
            expectEq(r.path.value, emptyList<String>(), "launch $url")
            PyreonDeepLink.receive(url)
            expectEq(r.path.value, emptyList<String>(), "running $url")
            r.push(url)
            expectEq(r.path.value, emptyList<String>(), "push $url")
        }
        PyreonDeepLink.reset()
    }

    runTest("a guard that throws refuses, for a launch link, a running link and a push") {
        for (perRoute in listOf(false, true)) {
            val fails: (String) -> Boolean = { if (it == "/admin") throw IllegalStateException("no") else true }
            val hooked = mutableListOf<String>()
            PyreonDeepLink.reset()
            PyreonDeepLink.receive("/admin")
            val r = PyreonRouter(
                routes = if (perRoute) listOf(RouteRecord(path = "/admin", component = {}, beforeEnter = fails)) else emptyList(),
                beforeEach = if (perRoute) emptyList() else listOf(fails),
                afterEach = listOf<(String) -> Unit>({ throw IllegalStateException("hook") }, { hooked.add(it) }),
            )
            expectEq(r.path.value, emptyList<String>(), "launch")
            PyreonDeepLink.receive("/admin")
            r.push("/admin")
            expectEq(r.path.value, emptyList<String>(), "running")
            r.push("/a")
            expectEq(r.path.value, listOf("/a"), "the router still navigates")
            expectEq(hooked.toList(), listOf("/a"), "a hook that throws does not stop the next one")
        }
        PyreonDeepLink.reset()
    }

    runTest("launch link: a refused one opens the root and runs no hook") {
        PyreonDeepLink.reset()
        PyreonDeepLink.receive("/admin")
        val committed = mutableListOf<String>()
        val r = PyreonRouter(
            beforeEach = listOf<(String) -> Boolean>({ it != "/admin" }),
            afterEach = listOf<(String) -> Unit>({ committed.add(it) }),
        )
        expectEq(r.path.value, emptyList<String>(), "root")
        expectEq(r.currentPath, "/", "currentPath")
        expectEq(committed.toList(), emptyList<String>(), "nothing committed")
        PyreonDeepLink.reset()
    }

    runTest("initial path: global guards in order, then beforeEnter, then the hooks") {
        val calls = mutableListOf<String>()
        fun router(first: Boolean, second: Boolean): PyreonRouter {
            calls.clear()
            return PyreonRouter(
                initialPath = listOf("/admin"),
                routes = listOf(RouteRecord(path = "/admin", component = {}, beforeEnter = { calls.add("route $it"); true })),
                beforeEach = listOf<(String) -> Boolean>({ calls.add("first $it"); first }, { calls.add("second $it"); second }),
                afterEach = listOf<(String) -> Unit>({ calls.add("after $it") }),
            )
        }
        expectEq(router(true, true).path.value, listOf("/admin"), "allowed")
        // The root page under the link is judged after it, each guard once.
        expectEq(calls.toList(), listOf("first /admin", "second /admin", "route /admin", "first /", "second /"), "order")
        expectEq(router(true, false).path.value, emptyList<String>(), "second refuses")
        expectEq(calls.toList(), listOf("first /admin", "second /admin", "first /", "second /"), "stops at the refusal")
        expectEq(router(false, true).path.value, emptyList<String>(), "first refuses")
        expectEq(calls.toList(), listOf("first /admin", "first /"), "stops at the first refusal")
    }

    runTest("the root page is judged once and is not a navigation") {
        PyreonDeepLink.reset()
        val guarded = mutableListOf<String>()
        val committed = mutableListOf<String>()
        val r = PyreonRouter(
            beforeEach = listOf<(String) -> Boolean>({ guarded.add(it); true }),
            afterEach = listOf<(String) -> Unit>({ committed.add(it) }),
        )
        expectEq(guarded.toList(), listOf("/"), "judged once")
        expectEq(committed.toList(), emptyList<String>(), "no hook")
        expect(!r.rootRefused(), "admitted")
        r.push("/a")
        expectEq(guarded.toList(), listOf("/", "/a"), "an admitted root is not asked about again")
        expectEq(committed.toList(), listOf("/a"), "hook after the first push")
        expect(r.canGoBack, "back to the root")

        // A link to the root page IS the root page: judged once.
        guarded.clear()
        PyreonRouter(initialPath = listOf("/"), beforeEach = listOf<(String) -> Boolean>({ guarded.add(it); true }))
        expectEq(guarded.toList(), listOf("/"), "a link to the root")
    }

    runTest("a router without guards admits its root") {
        PyreonDeepLink.reset()
        val r = PyreonRouter()
        expect(!r.rootRefused() && !r.canGoBack, "at the root")
        r.replace("/a")
        expect(r.canGoBack, "over the root")
        r.back()
        expectEq(r.path.value, emptyList<String>(), "back at the root")
        expect(!r.rootRefused(), "still admitted")
    }

    // ── The start page, behind the guards ───────────────────────────────────
    // The documented sign-in start: the root is refused, the login page opens
    // over it with nothing behind it, and signing in opens the root in place.
    runTest("start page: the sign-in start") {
        PyreonDeepLink.reset()
        var signedIn = false
        val committed = mutableListOf<String>()
        val r = PyreonRouter(
            beforeEach = listOf<(String) -> Boolean>({ it == "/login" || signedIn }),
            afterEach = listOf<(String) -> Unit>({ committed.add(it) }),
        )
        expect(r.rootRefused() && !r.canGoBack, "refused start")
        expectEq(committed.toList(), emptyList<String>(), "a refused start runs no hook")

        r.replace("/login")
        expectEq(r.path.value, listOf("/login"), "login page")
        expect(r.rootRefused() && !r.canGoBack, "nothing behind the login page")
        r.back()
        expectEq(r.path.value, listOf("/login"), "back does nothing")

        signedIn = true
        r.replace("/?welcome=1")
        expectEq(r.path.value, emptyList<String>(), "the root in its own place")
        expectEq(r.currentPath, "/?welcome=1", "with its query")
        expectEq(r.query.value, mapOf("welcome" to "1"), "parsed")
        expect(!r.rootRefused(), "admitted")
        expectEq(committed.toList(), listOf("/login", "/"), "one hook per navigation")
    }

    runTest("start page: an allowed navigation asks about the root again") {
        PyreonDeepLink.reset()
        var signedIn = false
        val r = PyreonRouter(beforeEach = listOf<(String) -> Boolean>({ it == "/login" || it == "/help" || signedIn }))
        r.push("/login")
        r.push("/help")
        expect(r.canGoBack, "back to the login page")
        r.back()
        expectEq(r.path.value, listOf("/login"), "login page")
        expect(!r.canGoBack, "nothing behind it")
        signedIn = true
        r.push("/a")
        expect(!r.rootRefused(), "admitted")
        r.back()
        r.back()
        expectEq(r.path.value, emptyList<String>(), "back at the root")
    }

    runTest("start page: the root under a launch link is judged") {
        val r = PyreonRouter(initialPath = listOf("/shared"), beforeEach = listOf<(String) -> Boolean>({ it == "/shared" }))
        expectEq(r.path.value, listOf("/shared"), "the link opens")
        expect(r.rootRefused(), "the root does not")
        r.back()
        expectEq(r.path.value, listOf("/shared"), "nothing to go back to")
        r.reset()
        expect(r.rootRefused(), "still refused after a reset")
    }

    runTest("start page: replacing the root asks about it again") {
        PyreonDeepLink.reset()
        var signedIn = true
        val r = PyreonRouter(beforeEach = listOf<(String) -> Boolean>({ it == "/login" || signedIn }))
        expect(!r.rootRefused(), "signed in")
        signedIn = false
        r.replace("/login")
        expect(r.rootRefused() && !r.canGoBack, "signed out: nothing behind the login page")
    }

    runTest("start page: replacing a page over the root asks about the root again") {
        PyreonDeepLink.reset()
        var signedIn = true
        val r = PyreonRouter(beforeEach = listOf<(String) -> Boolean>({ it == "/login" || signedIn }))
        r.push("/notes")
        r.replace("/drafts")
        expect(r.canGoBack, "a root the guards still admit stays")
        signedIn = false
        r.replace("/login")
        expectEq(r.path.value, listOf("/login"), "login page")
        expect(r.rootRefused() && !r.canGoBack, "signed out: nothing behind the login page")
        r.back()
        expectEq(r.path.value, listOf("/login"), "back does nothing")
    }

    runTest("start page: showing a tab asks about its root again") {
        PyreonDeepLink.reset()
        var signedIn = true
        val r = PyreonRouter(
            tabs = listOf(PyreonRouterTab("feed", "/feed"), PyreonRouterTab("me", "/me")),
            beforeEach = listOf<(String) -> Boolean>({ it == "/me/login" || signedIn }),
        )
        r.selectTab("me")
        r.selectTab("feed")
        signedIn = false
        r.replace("/me/login")
        expectEq(r.activeTab.value, "me", "opens in its tab")
        expectEq(r.path.value, listOf("/me/login"), "login page")
        expect(r.rootRefused() && !r.canGoBack, "nothing behind it")
    }

    runTest("start page: a tab that redirects keeps the root behind the page") {
        PyreonDeepLink.reset()
        var welcomed = true
        var r: PyreonRouter? = null
        val router = PyreonRouter(
            tabs = listOf(PyreonRouterTab("home", "/home"), PyreonRouterTab("me", "/me")),
            beforeEach = listOf<(String) -> Boolean>({ to ->
                if (to == "/me" || !welcomed) {
                    welcomed = true
                    r?.redirect("/login")
                    false
                } else {
                    true
                }
            }),
        )
        r = router
        router.selectTab("me")
        expectEq(router.activeTab.value, "home", "the refused tab does not open")
        expectEq(router.path.value, listOf("/login"), "redirected")
        expect(router.canGoBack, "over the root of its own tab")
        // The tab on screen, whose root redirects once.
        welcomed = false
        router.selectTab("home")
        expectEq(router.path.value, listOf("/login"), "redirected again")
        expect(router.canGoBack, "over the same root")
    }

    runTest("start page: each tab root is judged") {
        PyreonDeepLink.reset()
        var signedIn = false
        val r = PyreonRouter(
            tabs = listOf(PyreonRouterTab("feed", "/feed"), PyreonRouterTab("me", "/me")),
            beforeEach = listOf<(String) -> Boolean>({ it == "/me/login" || signedIn }),
        )
        expect(r.rootRefused("feed") && r.rootRefused("me"), "refused until shown and admitted")
        r.push("/me/login")
        expectEq(r.activeTab.value, "me", "opens in its tab")
        expect(r.rootRefused("me") && !r.canGoBack, "with nothing behind it")
        r.selectTab("feed")
        expectEq(r.activeTab.value, "me", "a refused tab does not open")
        signedIn = true
        r.selectTab("feed")
        expectEq(r.activeTab.value, "feed", "opens once allowed")
        expect(!r.rootRefused("feed"), "admitted")
        r.selectTab("me")
        expect(!r.rootRefused("me") && r.canGoBack, "judged when its tab is shown")
    }

    runTest("start page: selecting the tab on screen asks about its refused root again") {
        PyreonDeepLink.reset()
        var signedIn = false
        val r = PyreonRouter(tabs = listOf(PyreonRouterTab("feed", "/feed")), beforeEach = listOf<(String) -> Boolean>({ signedIn }))
        expect(r.rootRefused(), "refused")
        signedIn = true
        r.selectTab("feed")
        expect(!r.rootRefused(), "admitted")
    }

    runTest("start page: a guard that redirects from the root") {
        PyreonDeepLink.reset()
        var signedIn = false
        var r: PyreonRouter? = null
        val router = PyreonRouter(
            beforeEach = listOf<(String) -> Boolean>({ to ->
                if (to == "/login" || to == "/help" || signedIn) {
                    true
                } else {
                    r?.redirect("/login")
                    false
                }
            }),
        )
        r = router
        router.push("/admin")
        expectEq(router.path.value, listOf("/login"), "redirected")
        expect(router.rootRefused(), "root refused")
        router.push("/help")
        expectEq(router.path.value, listOf("/login", "/help"), "asking about the root underneath moves nothing")
        router.reset()
        expectEq(router.path.value, listOf("/login"), "on screen, the refused root redirects like any page")
        signedIn = true
        router.replace("/")
        expectEq(router.path.value, emptyList<String>(), "signed in")
        expect(!router.rootRefused(), "admitted")
    }

    runTest("a global guard added later does not eject from the standing path") {
        val r = PyreonRouter(initialPath = listOf("/home"), routes = listOf(RouteRecord(path = "/home", component = {})))
        r.beforeEachGuards.add { _ -> false }
        expectEq(r.path.value, listOf("/home"), "standing path kept")
        r.push("/other")
        expectEq(r.path.value, listOf("/home"), "next transition blocked")
    }

    println("[verify-kotlin] ✓ PyreonRouter smoke $passedTests test(s) passed")
}
