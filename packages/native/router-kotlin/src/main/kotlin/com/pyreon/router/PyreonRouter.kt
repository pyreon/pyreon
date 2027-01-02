// PyreonRouter — Compose-aware router instance matching @pyreon/router's
// shape. The web side carries a `Router` class with `currentRoute`
// (signal), `push(path)`, `replace(path)`, `back()`, `forward()`,
// `params` (computed from the active route), `query` (typed search
// params). This file mirrors that surface for Compose.
//
// Phase C2 (this PR) is the SCAFFOLD: the class + the minimum surface
// the compiler-emitted Kotlin will reference. Real route definitions,
// loader handling, guards, transitions, lazy components — those land
// in later PRs as the real-app TodoMVC + counter examples surface
// concrete needs.
//
// Implementation note: PyreonRouter keeps its own MutableState<List<String>>
// stack rather than wrapping AndroidX Navigation's NavController. Two
// reasons:
//   1. PARITY — the web router carries a plain reactive path-array;
//      the Swift router carries an @Observable path-array. Keeping the
//      Kotlin side symmetric makes the cross-platform reasoning trivial.
//   2. NO ANDROID-SDK DEPENDENCY — the runtime package intentionally
//      doesn't depend on AndroidX so it can typecheck without an
//      Android SDK install. Apps that want NavHost integration can wrap
//      the router's path state into a NavController in their host code.
//
// API parity with @pyreon/router's `Router` class:
// - `currentPath` ← `router.currentRoute().path`
// - `push(_:)`    ← `router.push(path)`
// - `replace(_:)` ← `router.replace(path)`
// - `back()`      ← `router.back()`
// - `params`      ← `useParams()`

package com.pyreon.router

import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.mutableStateOf

/**
 * One tab of a tab-bar router — `createRouter({ tabs: [{ name, root }] })`.
 * [name] is the `<Tab value>`; [root] is the path the tab's stack starts at.
 */
public data class PyreonRouterTab(val name: String, val root: String)

/**
 * A single route definition — Phase A4 of the 2026-06 native readiness
 * audit (closes CRIT-2 partial + CRIT-3 partial). Apps populate
 * [PyreonRouter.routes] with a list of these; the router's `push`/`replace`
 * runs [PyreonRouter.matchPath] against each pattern in declaration
 * order, populates [PyreonRouter.params] from the first match, and
 * [RouterView] renders the matched component.
 *
 * Apps that DON'T configure `routes` keep the pre-A4 behavior:
 * `params` stays empty, [RouterView] emits nothing, host wires its
 * own when-dispatch on `currentPath`. Strictly additive.
 *
 * @property path Path pattern; supports the same shapes
 *   [PyreonRouter.matchPath] accepts — literal segments, `:name`,
 *   `:name?`, `:name*` splat.
 * @property component Composable factory that produces the UI when
 *   this route matches. Lazy: a route that's never visited doesn't
 *   pay composition cost.
 */
public class RouteRecord(
    public val path: String,
    /** Phase A4.5 — nested child routes. A non-empty `children` makes
     *  this record a LAYOUT route: when a navigation path matches one
     *  of `children`, the matched chain INCLUDES this parent AND the
     *  matched child. [RouterView] at depth 0 renders this layout's
     *  [component]; nested `RouterView()` inside the layout body
     *  renders the matched child (at depth 1). Depth indexing is
     *  automatic via [LocalRouterDepth] CompositionLocal — apps just
     *  nest `RouterView()` inside their layouts.
     *
     *  Children's [path] is the FULL path including the parent prefix
     *  (e.g. parent `/app` → children `/app/dashboard`, `/app/profile`).
     *  The resolver tries each child via the standard [matchPath], so
     *  all the same pattern shapes apply (`:param`, `:name?`, `:name*`
     *  splat).
     *
     *  `null` (the default) means this is a LEAF route — chain is
     *  just `[this]`.
     *
     *  Position: declared BEFORE `component` so Kotlin's trailing-lambda
     *  continues to bind to `component` — the more common shape. */
    public val children: List<RouteRecord>? = null,
    /** Phase 2 native-readiness gap fix (2026-06-05) — per-route
     *  navigation guard. Runs during `push`/`replace` BEFORE the
     *  navigation commits. Returning `false` blocks navigation entirely
     *  (the URL stays unchanged). Returning `true` allows the navigation
     *  to proceed.
     *
     *  Web `@pyreon/router` parity: same semantic as `beforeEnter` in
     *  the route config. Apps that want to redirect from a beforeEnter
     *  call `router.redirect("/login")` then return `false` — same
     *  pattern as the global `beforeEachGuards` re-entry contract
     *  (`_inGuard` flag breaks recursion).
     *
     *  COMPLEMENTS the compiler's inline emit (which wraps the route's
     *  view body with `if guard { view } else { denyFallback }`).
     *  Defense in depth — both layers fire for the same source-level
     *  `beforeEnter:` config:
     *    - Runtime (this field): blocks navigation, URL unchanged,
     *      matches web semantic exactly.
     *    - Compiler inline: renders denyFallback if user reaches the
     *      route by other means.
     *  The runtime layer is sufficient for the common-case web parity;
     *  the inline layer is the safety net. */
    public val beforeEnter: ((String) -> Boolean)? = null,
    public val component: @Composable () -> Unit,
)

/** Phase A4.5 — CompositionLocal carrying the current router depth.
 *  [RouterView] reads this to know which level of the matched chain
 *  to render. Defaults to 0 (top-of-chain); incremented automatically
 *  when [RouterView] invokes a nested route's component (so any
 *  `RouterView()` inside a layout body is depth = parent + 1). */
public val LocalRouterDepth: androidx.compose.runtime.ProvidableCompositionLocal<Int> =
    androidx.compose.runtime.compositionLocalOf { 0 }

/**
 * Routing model. Holds a reactive path stack as `MutableState<List<String>>`
 * so Compose observers (and the [RouterProvider] wrapper) recompose when
 * the stack changes.
 *
 * API parity with [@pyreon/router]'s `Router` class:
 *
 * | Web                                       | Kotlin                       |
 * | ----------------------------------------- | ---------------------------- |
 * | `router.currentRoute().path`              | `router.currentPath`         |
 * | `router.push(path)`                       | `router.push(path)`          |
 * | `router.replace(path)`                    | `router.replace(path)`       |
 * | `router.back()`                           | `router.back()`              |
 * | `router.reset()`                          | `router.reset()`             |
 */
public class PyreonRouter(
    // Defaults to any pending inbound DEEP LINK, so an app launched by a URL
    // opens at that route with no host or emit change — the emitted
    // `PyreonRouter()` picks it up through this default. An explicit
    // initialPath still wins.
    initialPath: List<String> = PyreonDeepLink.takePendingPath(),
    routes: List<RouteRecord> = emptyList(),
    notFoundComponent: (@Composable () -> Unit)? = null,
    tabs: List<PyreonRouterTab> = emptyList(),
    // The global guards and hooks of `createRouter({ beforeEach, afterEach })`.
    // The guards apply to the initial path as they do to a [push], and to the
    // root page before it shows ([rootRefused]). The hooks run after a
    // navigation; the page the app opens on is not one, as on the web.
    beforeEach: List<(String) -> Boolean> = emptyList(),
    afterEach: List<(String) -> Unit> = emptyList(),
) {
    /** The tabs from `createRouter({ tabs })`, in bar order. Empty for a
     *  single-stack router. */
    public val tabs: List<PyreonRouterTab> = tabs

    /** Whether the guards admit the initial path: the global `beforeEach`
     *  guards, then the matched chain's `beforeEnter`, in the order
     *  [allowNavigation] runs them. Every route entry goes through the guards,
     *  the link that launches the app as much as one it receives while running.
     *
     *  A guard added to [beforeEachGuards] later applies to the next transition
     *  only. Re-validating the standing path at that moment would make
     *  registering a guard navigate, and a `beforeEach { false }` "block while
     *  saving" guard would move the user off their page. Same contract as the
     *  Swift router.
     *
     *  Reads the constructor's parameters, not the [routes] state or
     *  [beforeEachGuards] (declared below, not yet initialised). A refused path
     *  falls back to the root — the web router's degradation for a cancelled
     *  navigation. */
    private val initialPathAllowed: Boolean =
        initialPath.lastOrNull()?.let { admits(it, routes, beforeEach) } ?: true

    /** The tab a tab-bar router opens on: the one whose root prefixes the
     *  inbound path (a deep link), else the first. A REFUSED inbound path
     *  opens on the first tab: selecting the target's tab would still show
     *  its root, and when the refused path IS that root (`myapp://me` with a
     *  guarded `/me`) the guarded page would render anyway. */
    private val initialTab: PyreonRouterTab? =
        tabs.firstOrNull()?.let { first ->
            initialPath.lastOrNull()?.takeIf { initialPathAllowed }?.let { tabFor(it, tabs) } ?: first
        }

    /** The stacks whose ROOT page (the app's start page, a tab's first page) the
     *  guards have admitted, by tab name ("" without tabs). A root is not
     *  pushed, so no navigation judges it: the router does, at launch, and
     *  again after every navigation for as long as it is refused.
     *
     *  Judged under a link too, where Back leads to it; a link that IS the root
     *  page has just been judged. */
    private val admittedRoots: MutableState<Set<String>> = run {
        val root = initialTab ?: PyreonRouterTab("", "/")
        val judged = initialPath.lastOrNull()?.let { isTabRoot(root, it) } ?: false
        val admitted = if (judged) initialPathAllowed else admits(root.root, routes, beforeEach)
        mutableStateOf(if (admitted) setOf(root.name) else emptySet())
    }

    private val rootKey: String
        get() = activeTab.value ?: ""

    /** The URL of the active stack's root page. */
    private val rootUrl: String
        get() = (activeTabRoot ?: "/") + entrySuffixes.value.firstOrNull().orEmpty()

    /** Whether the guards refuse the root page of a stack (the active one by
     *  default). The page is not rendered then; what shows is what every
     *  refused route shows. */
    public fun rootRefused(tab: String? = null): Boolean = (tab ?: rootKey) !in admittedRoots.value

    /** Whether [back] has a page to go to. A refused root page is not one, so a
     *  sign-in page opened over it is where the app starts. */
    public val canGoBack: Boolean
        get() = _path.value.size > 1 || (_path.value.size == 1 && !rootRefused())

    private fun admitRoot() {
        if (rootRefused()) admittedRoots.value = admittedRoots.value + rootKey
    }

    /** Judge the active stack's root page, unless it is admitted already. Under
     *  another page it is only a question: a guard that redirects from the root
     *  must not move the user off the page they are on. */
    private fun settleRoot() {
        if (_inGuard || !rootRefused()) return
        judgingHiddenRoot = _path.value.isNotEmpty()
        try {
            if (allowNavigation(rootUrl)) admitRoot()
        } finally {
            judgingHiddenRoot = false
        }
    }

    private var judgingHiddenRoot: Boolean = false

    /** A navigation the guards allowed to the root page they refused before:
     *  the page opens in its own place, at the bottom of the stack. */
    private fun commitRefusedRoot(url: String): Boolean {
        if (!rootRefused() || canonicalPath(url) != canonicalPath(rootUrl)) return false
        writeStack(emptyList())
        topSuffix = splitEntry(url).second
        updateParamsFromPath(currentPath)
        return true
    }

    /** Each entry's URL tail after its route — `?q=1#sec`, `#intro` or `""` —
     *  for the ACTIVE stack: index 0 is the root view, index `i` is
     *  `path[i - 1]`. Always `path.size + 1` long. */
    private val entrySuffixes: MutableState<List<String>>

    /** Backing store of [path] (route parts only). */
    private val _path: MutableState<List<String>>

    init {
        val start: List<String> = if (!initialPathAllowed) {
            emptyList()
        } else if (initialTab == null) {
            initialPath
        } else {
            initialPath.lastOrNull()?.takeIf { !isTabRoot(initialTab, it) }?.let { listOf(it) } ?: emptyList()
        }
        // A deep link to a tab's ROOT: the root entry carries its query.
        val rootSuffix = if (initialPathAllowed && initialTab != null) {
            initialPath.lastOrNull()?.takeIf { isTabRoot(initialTab, it) }?.let { splitEntry(it).second } ?: ""
        } else {
            ""
        }
        val normalized = normalizeStack(start, emptyList(), listOf(rootSuffix))
        _path = mutableStateOf(normalized.first)
        entrySuffixes = mutableStateOf(normalized.second)
    }

    /**
     * Reactive path stack. Drives the host's NavHost / when-on-path
     * branching. Compose observers recompose when this changes.
     *
     * Each element is a ROUTE path WITHOUT its query or fragment (`/search`,
     * never `/search?q=cat`) — the same shape as the Swift router, where the
     * element is the pushed screen's identity. Each entry's query lives beside
     * it; [currentPath] reassembles the URL. A write through `path.value` is
     * normalised: an element carrying `?…` / `#…` is split and its tail kept as
     * that entry's query; unchanged leading entries keep theirs.
     *
     * With [tabs] this is the ACTIVE tab's pushed entries (its root is the
     * stack's root view, not an entry); a deep link is PUSHED onto its tab's
     * root, so Back returns to the tab's root page.
     */
    public val path: MutableState<List<String>> = object : MutableState<List<String>> {
        override var value: List<String>
            get() = _path.value
            set(next) {
                writeStack(next)
            }

        override fun component1(): List<String> = value

        override fun component2(): (List<String>) -> Unit = { value = it }
    }

    /** Replace the active stack, normalising elements and reconciling the
     *  per-entry suffixes. */
    private fun writeStack(next: List<String>) {
        val normalized = normalizeStack(next, _path.value, entrySuffixes.value)
        _path.value = normalized.first
        entrySuffixes.value = normalized.second
    }

    /** The URL tail of the visible entry (the root's when the stack is empty). */
    private var topSuffix: String
        get() = entrySuffixes.value.getOrElse(_path.value.size) { "" }
        set(next) {
            val list = entrySuffixes.value.toMutableList()
            while (list.size <= _path.value.size) list.add("")
            list[_path.value.size] = next
            entrySuffixes.value = list
        }

    /** The active tab's name; `null` for a single-stack router. */
    public val activeTab: MutableState<String?> = mutableStateOf(initialTab?.name)

    /** Backing store of [tabPaths]. */
    private val _tabPaths: MutableState<Map<String, List<String>>> = mutableStateOf(emptyMap())

    /** Each parked tab's entry suffixes (root first), keyed like [tabPaths]. */
    private val tabSuffixes: MutableState<Map<String, List<String>>> = mutableStateOf(emptyMap())

    /** The pushed entries of every tab EXCEPT the active one (whose entries
     *  are [path]). Route parts only, like [path]; a write is normalised the
     *  same way. */
    public val tabPaths: MutableState<Map<String, List<String>>> = object : MutableState<Map<String, List<String>>> {
        override var value: Map<String, List<String>>
            get() = _tabPaths.value
            set(next) {
                val old = _tabPaths.value
                val suffixes = tabSuffixes.value
                val routes = mutableMapOf<String, List<String>>()
                val nextSuffixes = mutableMapOf<String, List<String>>()
                for ((name, stack) in next) {
                    val normalized = normalizeStack(stack, old[name] ?: emptyList(), suffixes[name] ?: listOf(""))
                    routes[name] = normalized.first
                    nextSuffixes[name] = normalized.second
                }
                _tabPaths.value = routes
                tabSuffixes.value = nextSuffixes
            }

        override fun component1(): Map<String, List<String>> = value

        override fun component2(): (Map<String, List<String>>) -> Unit = { value = it }
    }

    /** The active tab's root path, when the router has tabs. */
    public val activeTabRoot: String?
        get() = tabs.firstOrNull { it.name == activeTab.value }?.root

    /** One tab's pushed entries (root excluded) — [path] for the active tab. */
    public fun tabPath(name: String): List<String> =
        if (name == activeTab.value) path.value else tabPaths.value[name] ?: emptyList()

    /** The URL a tab is showing: its top entry, or its root, with that entry's
     *  query. */
    public fun tabTop(name: String): String {
        if (name == activeTab.value) return currentPath
        val stack = _tabPaths.value[name] ?: emptyList()
        val suffix = tabSuffixes.value[name]?.getOrNull(stack.size) ?: ""
        return (stack.lastOrNull() ?: tabs.firstOrNull { it.name == name }?.root ?: "/") + suffix
    }

    /**
     * Select a tab. Switching keeps every tab's stack and shows the selected
     * tab's top entry; selecting the tab that is ALREADY active pops it to its
     * root — the iOS and Android tab-bar convention. Gated by the same guards
     * as [push]. No-op for an unknown name.
     */
    public fun selectTab(name: String) {
        if (tabs.none { it.name == name }) return
        if (name == activeTab.value) {
            if (path.value.isEmpty()) {
                // Its root page is on screen, or refused: ask again.
                settleRoot()
                return
            }
            if (!allowNavigation(rootUrl)) {
                settleRoot()
                return
            }
            writeStack(emptyList())
            admitRoot()
            _forwardStack.clear()
            updateParamsFromPath(currentPath)
            runAfterEach(currentPath)
            return
        }
        val destination = tabTop(name)
        if (!allowNavigation(destination)) {
            // A guard that redirected has replaced the page itself.
            settleRoot()
            return
        }
        activateTab(name)
        if (_path.value.isEmpty()) admitRoot()
        _forwardStack.clear()
        updateParamsFromPath(currentPath)
        settleRoot()
        runAfterEach(currentPath)
    }

    /** Make [name] the active tab, parking the current tab's entries and
     *  loading [name]'s. Ungated — callers run the guards first, and ask about
     *  its root page again ([settleRoot]): it was judged when it was last shown. */
    private fun activateTab(name: String) {
        val current = activeTab.value
        if (name == current) return
        val parked = _tabPaths.value.toMutableMap()
        val parkedSuffixes = tabSuffixes.value.toMutableMap()
        if (current != null) {
            parked[current] = _path.value
            parkedSuffixes[current] = entrySuffixes.value
        }
        _path.value = parked.remove(name) ?: emptyList()
        entrySuffixes.value = parkedSuffixes.remove(name) ?: listOf("")
        _tabPaths.value = parked
        tabSuffixes.value = parkedSuffixes
        activeTab.value = name
        admittedRoots.value = admittedRoots.value - name
    }

    /** A navigation that changes tabs: a path under ANOTHER tab's root selects
     *  that tab and pushes onto it; a path that IS a tab's root selects it and
     *  pops it to the root. Returns false for an ordinary push onto the active
     *  tab. The caller has already run the guards. */
    private fun commitAcrossTabs(candidate: String): Boolean {
        if (tabs.isEmpty()) return false
        val target = tabFor(candidate, tabs) ?: return false
        val isRoot = isTabRoot(target, candidate)
        if (target.name == activeTab.value && !isRoot) return false
        activateTab(target.name)
        val (route, suffix) = splitEntry(candidate)
        if (isRoot) {
            writeStack(emptyList())
            admitRoot()
        } else {
            _path.value = _path.value + route
        }
        topSuffix = suffix
        updateParamsFromPath(currentPath)
        return true
    }

    /** Append [url]'s route as a new stack entry carrying its query. */
    private fun commitPush(url: String) {
        val (route, suffix) = splitEntry(url)
        _path.value = _path.value + route
        topSuffix = suffix
        updateParamsFromPath(currentPath)
    }

    /** Swap the visible entry for [url]. A replace that keeps the ROUTE leaves
     *  the stack element untouched and only rewrites the entry's query — on
     *  the root too, where it used to push a second copy of the root. */
    private fun commitReplace(url: String) {
        val (route, suffix) = splitEntry(url)
        val current = _path.value
        if (current.isEmpty()) {
            if (route != routePath) _path.value = listOf(route)
        } else if (current.last() != route) {
            _path.value = current.dropLast(1) + route
        }
        // The root page under the new page is asked about again ([settleRoot]):
        // the page a sign-out opens has no signed-in root one step back.
        if (_path.value.isNotEmpty()) admittedRoots.value = admittedRoots.value - rootKey
        topSuffix = suffix
        updateParamsFromPath(currentPath)
    }

    /** Run the afterEach hooks. A hook receives the path a guard does
     *  ([canonicalPath]); one that throws is logged and the others still run,
     *  as on the web. */
    private fun runAfterEach(committed: String) {
        val path = canonicalPath(committed)
        for (hook in afterEachHooks + _disposableAfterEachHooks.map { it.second }) {
            try {
                hook(path)
            } catch (e: Exception) {
                System.err.println("[Pyreon] An afterEach hook threw for \"$path\": $e")
            }
        }
    }

    init {
        // WARM deep links — a URL handed to an app that is already running.
        // The newest router owns them: PyreonDeepLink keeps a SINGLE listener
        // slot, so registering here replaces any previous router's and a dead
        // router's closure cannot accumulate. That bound is why no dispose
        // handle is threaded through the emitted `remember { PyreonRouter() }`
        // — with one slot the worst case is one stale closure, replaced by the
        // next router that is constructed.
        PyreonDeepLink.setListener { path -> push(path) }
    }

    /** Phase B8 — forward-history stack. Captures paths popped via
     *  [back] so a subsequent [forward] can re-push them. Mirrors
     *  the web router's forward-history semantic.
     *  [push] / [replace] (NEW navigations) clear this stack — same
     *  convention as a browser.
     *
     *  Not exposed publicly; [canGoForward] is the readable boolean
     *  for UI components that want to gate a "forward" button. */
    private var _forwardStack: MutableList<String> = mutableListOf()

    /** Phase B8 — true when there's at least one path in the forward
     *  stack to navigate to. UI consumers can read this to show /
     *  disable a "forward" affordance (rare on Android — atypical UX). */
    public val canGoForward: Boolean
        get() = _forwardStack.isNotEmpty()

    /** Path parameter map for the current route.
     *
     *  Phase A4 (native readiness audit, 2026-06): populated by
     *  [push]/[replace] when the candidate path matches a [routes]
     *  entry via [matchPath]. Apps that DON'T configure `routes`
     *  keep the pre-A4 behavior — `params` stays empty and host
     *  code reads segments directly from [currentPath]. */
    public val params: MutableState<Map<String, String>> = mutableStateOf(emptyMap())

    /** Parsed search parameters for the committed path — `/search?q=cat&page=2`
     *  becomes `{"q": "cat", "page": "2"}`.
     *
     *  This file's header has advertised `query` since the C1 scaffold and
     *  nothing implemented it: a path carrying `?…` was fed to [matchPath]
     *  whole, so `/users/42?tab=a` captured `id == "42?tab=a"` and a static
     *  route stopped matching. Every deep link with a query string hit that.
     *
     *  Updated in the SAME step as [params], so both always describe one
     *  navigation — the atomicity [updateParamsFromPath] already promises. */
    public val query: MutableState<Map<String, String>> = mutableStateOf(emptyMap())

    /** Route table — declaration-order list of [RouteRecord] patterns.
     *  [push]/[replace] walk this list and pick the FIRST match;
     *  declaration order IS precedence. [RouterView] renders the matched
     *  record's component (or [notFoundComponent] when no match — see
     *  the wildcard-404 catch-all below; or nothing when neither is
     *  configured — the original backward-compat fallback).
     */
    public val routes: MutableState<List<RouteRecord>> = mutableStateOf(routes)

    /** Wildcard-404 catch-all — Phase A6 of the readiness audit. When
     *  [push]/[replace] lands a path that NO [routes] entry matches,
     *  [RouterView] invokes this composable instead of falling through
     *  to the backward-compat no-op. `null` (the default) preserves the
     *  pre-A6 behavior; apps adopting catch-all 404s set this via the
     *  constructor param or assign `router.notFoundComponent.value = ...`
     *  at runtime.
     *
     *  The web router exposes this as a `'*'` / `(.*)` wildcard route in
     *  the routes config; the native runtime keeps it as a separate
     *  field because the route table walks declaration-order — a `'*'`
     *  pattern in `routes` would ALWAYS win (matches everything),
     *  forcing apps into precedence-by-declaration-order traps. A
     *  dedicated [notFoundComponent] field is the structurally simpler
     *  design. */
    public val notFoundComponent: MutableState<(@Composable () -> Unit)?> =
        mutableStateOf(notFoundComponent)

    /** Phase 3 (loaders) — per-route loaded data, keyed by the ROUTE path
     *  with the query dropped ([loaderKey]), the web's default loader key. A
     *  route's loader stores its result here on navigation; `useLoaderData()`
     *  reads the current route's entry. Type-erased (`Any?`) because payloads
     *  are per-route. Empty until a loader harness populates it. */
    public val loaderData: MutableState<Map<String, Any?>> = mutableStateOf(emptyMap())

    /** Top-of-stack URL, query included. Mirrors `router.currentRoute().fullPath`
     *  on the web side. On the root view (empty stack) it carries the root's
     *  query, so a url-state write there is reflected. */
    public val currentPath: String
        get() = routePath + topSuffix

    /** The visible route WITHOUT its query — the screen's identity and the key
     *  route loaders and `useLoaderData()` use, so a query-only navigation
     *  neither re-runs a loader nor loses its data. */
    public val routePath: String
        get() = _path.value.lastOrNull() ?: activeTabRoot ?: "/"

    init {
        // Resolve any params that the initial top-of-stack path produces,
        // so apps starting on `/users/42` have `params["id"] == "42"`
        // immediately — no need to call push/replace just to populate.
        // A REFUSED initial path never committed, so it contributes no params.
        if (initialPath.isNotEmpty() && initialPathAllowed) {
            val resolved = resolve(initialPath.last())
            if (resolved != null) {
                params.value = resolved.second
            }
            query.value = parseQuery(splitPathAndQuery(initialPath.last()).second)
        }
    }

    /** Phase A4.5 — recursive resolver. Walks [records] in declaration
     *  order against [candidate], returning the full matched chain
     *  (parent → child → ...). For a flat-routes app this returns a
     *  single-entry list. For nested-layout apps each entry is one
     *  nesting level; each entry's params is ONLY that level's
     *  matches (merged dict lives on [params]).
     *
     *  Resolution strategy:
     *  1. For each route in [records] (declaration order):
     *  2. Try [matchPath] — exact match → leaf chain `[record to params]`.
     *  3. If no exact match BUT record has children, recurse into
     *     [RouteRecord.children]. On a successful child recursion,
     *     prepend `(record, emptyMap())` — the parent is a structural
     *     layout, no params at its level.
     *  4. First successful chain wins (declaration order is
     *     precedence, same as A4 flat resolution). */
    private fun resolveChainIn(
        records: List<RouteRecord>,
        candidate: String,
    ): List<Pair<RouteRecord, Map<String, String>>>? {
        for (record in records) {
            val matched = matchPath(candidate, record.path)
            if (matched != null) {
                return listOf(record to matched)
            }
            val children = record.children
            if (children != null && children.isNotEmpty()) {
                val childChain = resolveChainIn(children, candidate)
                if (childChain != null) {
                    return listOf<Pair<RouteRecord, Map<String, String>>>(
                        record to emptyMap(),
                    ) + childChain
                }
            }
        }
        return null
    }

    /** Walk [routes] in declaration order against [candidate], returning the
     *  first matching record + its extracted params. Pre-A4.5 behavior:
     *  the TOP of the chain (the outermost layout in nested cases).
     *  Internal helper called by [push]/[replace] AND the [init]
     *  block. Pure — does NOT mutate router state. */
    private fun resolve(candidate: String): Pair<RouteRecord, Map<String, String>>? {
        return resolveChainIn(routes.value, candidate)?.firstOrNull()
    }

    /** Phase A4.5 — resolve to the FULL matched chain (parent →
     *  child → ...). For flat-routes apps this returns a single-
     *  entry list. [RouterView] reads this + [LocalRouterDepth] to
     *  render the right level. */
    public fun resolveCurrentChain(): List<Pair<RouteRecord, Map<String, String>>>? {
        return resolveChainIn(routes.value, currentPath)
    }

    /** Resolve the CURRENT top-of-stack path against the route table.
     *  Public so [RouterView] can call it during composition — treat as
     *  an internal-API surface on the package. */
    public fun resolveCurrentRoute(): Pair<RouteRecord, Map<String, String>>? =
        resolve(currentPath)

    /** Recompute [params] from [committed] against the route table.
     *  Called by [push]/[replace] AFTER the path mutation so the params
     *  signal updates in lockstep with the path (observers reading
     *  either field see a consistent snapshot). No-match → params is
     *  cleared (don't leak stale params from a previous route).
     *
     *  Phase A4.5: when the matched route is part of a NESTED chain,
     *  params is the MERGED dict across the chain (parent params +
     *  child params + ...). For flat single-entry chains this matches
     *  pre-A4.5 behavior. */
    /** Set (or remove, with `null`) one search parameter and rewrite the
     *  committed URL in place. `replace` semantics, not `push`: changing a
     *  filter must not add a back-stack entry per keystroke, mirroring
     *  `useUrlState`'s default on the web. */
    public fun setQueryParam(key: String, value: String?) {
        val next = query.value.toMutableMap()
        if (value == null) next.remove(key) else next[key] = value
        if (next == query.value) return
        query.value = next
        // Only the visible entry's query changes — never the stack element,
        // and the fragment is kept. On the root view the root entry's query is
        // updated, so [currentPath] reflects it.
        val serialized = serializeQuery(next)
        topSuffix = (if (serialized.isEmpty()) "" else "?$serialized") + fragmentOf(topSuffix)
    }

    private fun updateParamsFromPath(committed: String) {
        // Parsed FIRST and unconditionally: a path that matches no route still
        // has a valid query, and clearing it on a 404 would drop the very
        // parameters a not-found page usually needs.
        query.value = parseQuery(splitPathAndQuery(committed).second)
        val chain = resolveChainIn(routes.value, committed)
        if (chain == null) {
            params.value = emptyMap()
            return
        }
        val merged = mutableMapOf<String, String>()
        for ((_, p) in chain) {
            merged.putAll(p)
        }
        params.value = merged
    }

    /** Store a route's loaded data under its path. Called by the compiler's
     *  loader harness; idempotent overwrite. Mutating `loaderData` triggers
     *  Compose recomposition for observers reading `useLoaderData()`.
     *
     *  Round-1 audit fix: applies an LRU bound (cap = `MAX_LOADER_ENTRIES`,
     *  matches the web router's prefetch-cache convention) to prevent
     *  unbounded growth across many navigations. Pre-fix the map grew
     *  monotonically — every visited path retained its loader payload
     *  forever, anti-pattern Class C (unbounded cache).
     *
     *  Update semantics: re-storing an existing key NEVER evicts (it's
     *  an in-place value swap, not a fresh insertion). Eviction only
     *  fires when adding a NEW key would exceed the cap — the oldest
     *  entry (the `+` operator on a `mapOf`-backed Map preserves
     *  insertion order via the default LinkedHashMap impl) is dropped. */
    public fun setLoaderData(path: String, value: Any?) {
        // The route, query excluded: a url-state write is a query-only
        // navigation and must not re-run the loader or hide its data.
        val path = loaderKey(path)
        val current = loaderData.value
        if (path !in current && current.size >= MAX_LOADER_ENTRIES) {
            val oldest = current.keys.first()
            loaderData.value = current.filterKeys { it != oldest } + (path to value)
        } else {
            loaderData.value = current + (path to value)
        }
    }

    /** Global router-level guards (`beforeEach: [fn]` on createRouter).
     *  Each is `(path: String) -> Boolean` — return `false` to BLOCK
     *  the navigation. Chains: if ANY guard returns false, the
     *  navigation is dropped, and so does a guard that throws. Runs BEFORE
     *  `push`/`replace` mutates the path, and receives the path the page is
     *  chosen by ([canonicalPath]). PMTC-emitted apps configure these from
     *  `createRouter({ beforeEach: [authGuard, logGuard] })` config.
     *
     *  **Lifecycle hazard** (Class C from `.agents/rules/anti-patterns.md`):
     *  this list grows monotonically with every `.add(...)` call —
     *  apps that add guards from per-composable scopes (test fixtures,
     *  modal controllers) silently leak guards across the router's
     *  lifetime. Use [addBeforeEach] instead (Phase A7) — it returns
     *  a disposer that cleanly removes the guard at owner-teardown
     *  time. Guards from the createRouter config come in through the
     *  constructor's `beforeEach`, so they cover the initial path too; one
     *  added here covers the navigations after it. */
    public val beforeEachGuards: MutableList<(String) -> Boolean> = beforeEach.toMutableList()

    /** Global router-level afterEach hooks (`afterEach: [fn]` on
     *  createRouter). Each is `(path: String) -> Unit` — runs AFTER
     *  the path commits. Fan-out (no short-circuit); side effects
     *  only. Typical use: analytics, page-view logging.
     *
     *  **Same lifecycle hazard as [beforeEachGuards]** — prefer
     *  [addAfterEach] (Phase A7) for lifecycle-bound hooks. Hooks from the
     *  createRouter config come in through the constructor's `afterEach`. */
    public val afterEachHooks: MutableList<(String) -> Unit> = afterEach.toMutableList()

    /** Phase A7 — disposable-guard storage. Separate from the legacy
     *  [beforeEachGuards] list so existing `router.beforeEachGuards.add(...)`
     *  usage isn't broken. Each entry carries an ID; the disposer
     *  returned by [addBeforeEach] captures the ID + removes by
     *  identity, robust to other guards being added/removed in any
     *  order. Walked alongside [beforeEachGuards] in [allowNavigation]. */
    private val _disposableBeforeEachGuards: MutableList<Pair<Long, (String) -> Boolean>> =
        mutableListOf()

    /** Phase A7 — disposable-hook storage. Mirror of
     *  [_disposableBeforeEachGuards] for [afterEachHooks]. */
    private val _disposableAfterEachHooks: MutableList<Pair<Long, (String) -> Unit>> =
        mutableListOf()

    /** Phase A7 — monotonic ID generator for disposable-guard entries.
     *  Long avoids any rollover concern for the framework's lifetime. */
    private var _nextDisposableId: Long = 0L

    /** Re-entry flag for the redirect pattern. When a beforeEach
     *  guard calls `router.replace("/login")` (the canonical "throw
     *  redirect" shape on native — see `redirect(_)` below), the
     *  inner replace would otherwise re-run the guard chain and
     *  recurse infinitely. `_inGuard` is set true while a guard
     *  chain is running; any nested push/replace SKIPS its own
     *  guard chain (and afterEach fan-out — fired by the outer
     *  level). */
    private var _inGuard: Boolean = false

    /** Run the beforeEach chain against `candidate`; any false →
     *  navigation BLOCKED. Returns true iff every guard allowed.
     *  Sets `_inGuard` so router.replace/redirect calls from inside
     *  a guard don't recurse through the chain.
     *
     *  Phase A7: walks BOTH the legacy [beforeEachGuards] list AND
     *  the disposable [_disposableBeforeEachGuards] list. Legacy first
     *  (preserves any existing precedence apps relied on); disposable
     *  second. */
    private fun allowNavigation(candidate: String): Boolean {
        _inGuard = true
        try {
            return admits(candidate, routes.value, beforeEachGuards + _disposableBeforeEachGuards.map { it.second })
        } finally {
            _inGuard = false
        }
    }

    /** The ONE place guards are called, for a launch link, a link to the running
     *  app, [push] / [replace], a tab and a root page. Every guard receives
     *  [canonicalPath], the path the page is chosen by: a guard that compares
     *  `path != "/admin"` answers for `/admin?x=1` and `/admin/` too.
     *
     *  Reads its parameters only: the constructor calls it, before the class is
     *  initialised. */
    private fun admits(
        url: String,
        records: List<RouteRecord>,
        beforeEach: List<(String) -> Boolean>,
    ): Boolean {
        val path = canonicalPath(url)
        // A guard that throws refuses, as on the web: it gave no answer, and a
        // link must not be able to crash the app.
        val allows = { guardFn: (String) -> Boolean ->
            try {
                guardFn(path)
            } catch (e: Exception) {
                System.err.println("[Pyreon] A route guard threw for \"$path\", so the navigation is refused: $e")
                false
            }
        }
        // The global guards, then the matched routes' beforeEnter (if any),
        // parent first (chain order), as the web router asks them (#5372). No
        // chain match → no per-route gate (route table doesn't recognize the
        // path; existing wildcard-404 fallback handles render).
        return beforeEach.all(allows) &&
            resolveChainIn(records, path).orEmpty().all { (record, _) -> record.beforeEnter?.let(allows) != false }
    }

    /** Phase A7 — register a beforeEach guard with lifecycle-bound
     *  cleanup. Returns a disposer; invoke to remove THIS specific
     *  guard from the chain (idempotent — multiple calls are safe).
     *
     *  Preferred over `router.beforeEachGuards.add(...)` for any guard
     *  whose lifetime is shorter than the router's (per-composable
     *  auth checks, test fixtures, modal-controller gates). Without
     *  the disposer, guards leak across the router's lifetime —
     *  Class C unbounded-cache shape.
     *
     *  Example (Compose):
     *  ```
     *  @Composable
     *  fun DashboardScreen() {
     *      val router = LocalPyreonRouter.current ?: return
     *      DisposableEffect(router) {
     *          val dispose = router.addBeforeEach { path ->
     *              !path.startsWith("/admin") || isAdmin()
     *          }
     *          onDispose { dispose() }
     *      }
     *  }
     *  ```
     */
    public fun addBeforeEach(guardFn: (String) -> Boolean): () -> Unit {
        val id = _nextDisposableId++
        _disposableBeforeEachGuards.add(id to guardFn)
        return { _disposableBeforeEachGuards.removeAll { it.first == id } }
    }

    /** Phase A7 — register an afterEach hook with lifecycle-bound
     *  cleanup. Returns a disposer; idempotent. See [addBeforeEach]. */
    public fun addAfterEach(hook: (String) -> Unit): () -> Unit {
        val id = _nextDisposableId++
        _disposableAfterEachHooks.add(id to hook)
        return { _disposableAfterEachHooks.removeAll { it.first == id } }
    }

    /** Phase A7 — clear ALL disposable beforeEach guards in one call.
     *  Useful for test teardown where tracking individual disposers is
     *  more boilerplate than value. Does NOT touch the legacy
     *  [beforeEachGuards] list — apps using direct-add are managing
     *  it themselves. */
    public fun clearDisposableBeforeEachGuards() {
        _disposableBeforeEachGuards.clear()
    }

    /** Phase A7 — clear ALL disposable afterEach hooks. */
    public fun clearDisposableAfterEachHooks() {
        _disposableAfterEachHooks.clear()
    }

    /** Push a new path onto the stack. Matches `router.push(path)` on the web side.
     *
     *  Round-2 follow-up: chains `beforeEachGuards` (any false →
     *  no-op) before the path mutation, fans out `afterEachHooks`
     *  after the commit. Nested push/replace from inside a guard
     *  (the redirect pattern) skips the guard chain via `_inGuard`. */
    public fun push(path: String) {
        navigate(path, ::commitPush)
    }

    /** The one pipeline of [push] and [replace]: guards, commit, hooks. */
    private fun navigate(url: String, commit: (String) -> Unit) {
        if (_inGuard) {
            // Re-entry from a guard's redirect — bypass the guard
            // chain (guard is the active gate) AND the afterEach
            // fan-out (the outer level fires it).
            if (!judgingHiddenRoot) commit(url)
            return
        }
        if (!allowNavigation(url)) {
            // A guard that redirected has replaced the page itself.
            settleRoot()
            return
        }
        // Phase A4: each commit resolves the matched route + extracts params
        // atomically with the path mutation, so observers see a consistent
        // snapshot (params + path always describe the same route).
        if (!commitAcrossTabs(url) && !commitRefusedRoot(url)) commit(url)
        // Phase B8: NEW navigation invalidates forward history.
        _forwardStack.clear()
        settleRoot()
        runAfterEach(url)
    }

    /**
     * Replace the top-of-stack path. Matches `router.replace(path)`
     * on the web side — useful for auth redirects so the previous
     * page isn't in the back stack.
     *
     * Round-2 follow-up: same guard chain as `push`. Re-entry-safe
     * for the redirect pattern (`router.replace("/login")` from
     * inside a beforeEach guard).
     */
    public fun replace(path: String) {
        navigate(path, ::commitReplace)
    }

    /** "Throw redirect" — the canonical native equivalent of the web
     *  router's `throw redirect("/login")` pattern. A beforeEach
     *  guard that wants to redirect (vs just block) calls
     *  `router.redirect("/login")` then returns `false`:
     *
     *      router.beforeEachGuards.add { path ->
     *          if (!isAuthed() && path != "/login") {
     *              router.redirect("/login")
     *              false  // block the current navigation
     *          } else {
     *              true
     *          }
     *      }
     *
     *  Thin wrapper around `replace`; the `_inGuard` flag breaks
     *  the recursion so the inner replace doesn't re-run the guard
     *  chain (which would block the redirect itself). */
    public fun redirect(path: String) {
        // Delegate to replace. When called from inside a guard,
        // `_inGuard` is true → the inner replace skips its own
        // chain. When called from outside, behaves identically to
        // `replace`.
        this.replace(path)
    }

    /**
     * Pop the top-of-stack path. Matches `router.back()` on the web
     * side. No-op when there is no page to go to ([canGoBack]): the stack is
     * empty, or only a root page the guards refuse is left under it.
     */
    public fun back() {
        if (!canGoBack) return
        val current = this.path.value
        val popped = currentPath
        writeStack(current.dropLast(1))
        // Phase B8: push the popped path onto forward stack for a
        // later forward() to re-navigate.
        _forwardStack.add(popped)
        // Phase A4: recompute params from the newly-exposed top-of-stack
        // path so observers after a back() see the previous route's
        // values (not stale params from the popped route). When the
        // stack becomes empty, `currentPath` falls back to "/" and the
        // resolver runs against that.
        updateParamsFromPath(currentPath)
    }

    /** Phase B8 — re-navigate forward through the undo stack. Pops
     *  the most-recent entry from `_forwardStack` and pushes it back
     *  onto [path]. No-op when the forward stack is empty (after a
     *  fresh push/replace that cleared it, or before any [back]).
     *
     *  Skips the beforeEach/afterEach + per-route beforeEnter gates
     *  (forward is replay of an already-allowed navigation; running
     *  the gates again would be the wrong contract — the user
     *  already authorized that destination). Still re-resolves params
     *  from the newly-visible path so views observing `params` see
     *  the right slot for the restored route (A4 contract).
     *
     *  API parity with `@pyreon/router`'s `forward()`. Atypical UX on
     *  Android (NavHost has no native forward affordance), but the
     *  model contract matters for cross-platform code that wants to
     *  wire its own "forward" button or programmatic redo. */
    public fun forward() {
        if (_forwardStack.isEmpty()) return
        commitPush(_forwardStack.removeAt(_forwardStack.size - 1))
    }

    /**
     * Clear the entire path stack — navigates back to the root view.
     * Matches the web-side pattern of `router.replace('/')` for
     * "logout / forget everything".
     */
    public fun reset() {
        writeStack(emptyList())
        topSuffix = ""
        // Phase B8: reset is "blow-away"; clear forward history too.
        _forwardStack.clear()
        updateParamsFromPath(currentPath)
        admittedRoots.value = admittedRoots.value - rootKey
        settleRoot()
    }

    public companion object {
        /** The [loaderData] key for a URL: its route part, query and fragment
         *  dropped (`/search?q=cat` → `/search`). */
        public fun loaderKey(url: String): String = splitPathAndQuery(url).first

        /** Split a URL into its route and its tail (`?query#fragment`, either
         *  part optional), keeping the fragment. */
        internal fun splitEntry(full: String): Pair<String, String> {
            val cut = full.indexOfFirst { it == '?' || it == '#' }
            return if (cut < 0) Pair(full, "") else Pair(full.substring(0, cut), full.substring(cut))
        }

        /** The `#fragment` part of an entry tail, `#` included, or "". */
        internal fun fragmentOf(suffix: String): String {
            val hash = suffix.indexOf('#')
            return if (hash < 0) "" else suffix.substring(hash)
        }

        /** Normalise a stack write: split every element into its route and
         *  tail. An element carrying a tail stores it as its entry's suffix; a
         *  bare element keeps its old suffix when it is unchanged at the same
         *  position, else starts with none. The root suffix (index 0) is kept. */
        internal fun normalizeStack(
            raw: List<String>,
            old: List<String>,
            suffixes: List<String>,
        ): Pair<List<String>, List<String>> {
            val routes = ArrayList<String>(raw.size)
            val out = ArrayList<String>(raw.size + 1)
            out.add(suffixes.firstOrNull() ?: "")
            raw.forEachIndexed { i, element ->
                val (route, suffix) = splitEntry(element)
                routes.add(route)
                val keep = suffix.isEmpty() && i < old.size && old[i] == route && i + 1 < suffixes.size
                out.add(if (suffix.isNotEmpty()) suffix else if (keep) suffixes[i + 1] else "")
            }
            return Pair(routes, out)
        }

        /** The path a page is chosen by and a guard judges: the URL without its
         *  `?query` and `#fragment`, and without empty segments, so `/admin`,
         *  `/admin/`, `//admin` and `/admin?x=1` are the one path `/admin`.
         *  Percent escapes stay as they are, as in [matchPath]. */
        public fun canonicalPath(url: String): String = "/" + segments(url).joinToString("/")

        /** The path segments of a URL, which [matchPath], [canonicalPath] and the
         *  tab lookup share: query and fragment dropped, empty segments skipped
         *  (the web router's `.split('/').filter(Boolean)`). */
        internal fun segments(url: String): List<String> =
            splitEntry(url).first.split('/').filter { it.isNotEmpty() }

        /** The tab whose root is the longest segment-prefix of [candidate]. */
        public fun tabFor(candidate: String, tabs: List<PyreonRouterTab>): PyreonRouterTab? {
            val segs = segments(candidate)
            var best: PyreonRouterTab? = null
            var bestLen = -1
            for (tab in tabs) {
                val rootSegs = segments(tab.root)
                if (rootSegs.size > segs.size || rootSegs.size <= bestLen) continue
                if (segs.subList(0, rootSegs.size) == rootSegs) {
                    best = tab
                    bestLen = rootSegs.size
                }
            }
            return best
        }

        /** Whether [candidate] (query ignored) IS [tab]'s root. */
        public fun isTabRoot(tab: PyreonRouterTab, candidate: String): Boolean =
            segments(candidate) == segments(tab.root)

        /** Round-1 audit fix: LRU bound for `loaderData`. 50 mirrors the
         *  web router's prefetch-cache cap — empirically large enough
         *  for normal app navigation patterns (tab-bar apps, deep flows)
         *  without retaining hundreds of stale payloads. */
        public const val MAX_LOADER_ENTRIES: Int = 50

        /**
         * R1.2 — match an incoming path against a pattern, extracting
         * named params. Returns the params map on match, null on miss.
         *
         * Mirrors @pyreon/router's `match.ts` algorithm AND the Swift
         * runtime's `PyreonRouter.matchPath`. The compiler emits calls
         * to this helper from inside the `when`-dispatch block when
         * a route's path contains a `:param` segment.
         *
         * Examples:
         *   matchPath("/users/123", "/users/:id")     → mapOf("id" to "123")
         *   matchPath("/posts/abc/edit", "/posts/:slug/edit") → mapOf("slug" to "abc")
         *   matchPath("/users/123", "/posts/:id")     → null
         *   matchPath("/blog/2026/may", "/blog/:rest*") → mapOf("rest" to "2026/may")
         *   matchPath("/about/", "/about")            → emptyMap() (trailing slash ignored)
         *
         * Semantics (mirrors @pyreon/router's `match.ts` AND the Swift
         * runtime's matchPath):
         *   - empty segments filtered → leading/trailing slashes tolerated
         *   - `:name` captures one segment
         *   - `:name*` (splat / catch-all) captures the remaining tail joined
         *     by "/"; must be the last pattern segment; matches one-or-more
         *     trailing segments (web parity: pathLen >= segCount)
         *   - `:name?` (optional) — a TRAILING optional segment may be omitted
         *     by the path (`/users/:id?` matches both `/users` and `/users/7`)
         *   - non-splat / non-optional patterns require an exact segment count
         */
        /** Split a committed path into path and raw query, dropping any
         *  `#fragment`. The fragment goes first so `/a?b=1#frag` does not
         *  leave `1#frag`. */
        public fun splitPathAndQuery(full: String): Pair<String, String> {
            val noFragment = full.substringBefore('#')
            val q = noFragment.indexOf('?')
            return if (q < 0) Pair(noFragment, "")
            else Pair(noFragment.substring(0, q), noFragment.substring(q + 1))
        }

        /** Parse `a=1&b=two&flag` into a map. A bare key maps to "", matching
         *  URLSearchParams; a repeated key keeps the FIRST value, which is what
         *  the web `get()` returns (and what the web router's `query` holds). */
        public fun parseQuery(raw: String): Map<String, String> {
            val out = mutableMapOf<String, String>()
            for (pair in raw.split("&")) {
                if (pair.isEmpty()) continue
                val key = pair.substringBefore('=')
                if (key.isEmpty()) continue
                val value = if (pair.contains('=')) pair.substringAfter('=') else ""
                val name = percentDecode(key)
                if (!out.containsKey(name)) out[name] = percentDecode(value)
            }
            return out
        }

        /** Serialize back to `a=1&b=two`, sorted so the emitted URL is stable
         *  (an unstable order would churn history entries on every write). */
        public fun serializeQuery(q: Map<String, String>): String =
            q.keys.sorted().joinToString("&") {
                percentEncode(it) + "=" + percentEncode(q[it] ?: "")
            }

        /** As `URLSearchParams` reads it: `+` is a space, and escapes are the bytes
         *  of UTF-8 text. A `%` without two hex digits stays as it is, and bytes
         *  that are not UTF-8 become U+FFFD. */
        private fun percentDecode(s: String): String {
            val withSpaces = s.replace('+', ' ')
            if ('%' !in withSpaces) return withSpaces
            val raw = withSpaces.toByteArray(Charsets.UTF_8)
            val out = java.io.ByteArrayOutputStream(raw.size)
            var i = 0
            while (i < raw.size) {
                if (raw[i].toInt() == '%'.code && i + 2 < raw.size) {
                    val high = Character.digit(raw[i + 1].toInt(), 16)
                    val low = Character.digit(raw[i + 2].toInt(), 16)
                    if (high >= 0 && low >= 0) {
                        out.write(high * 16 + low); i += 3; continue
                    }
                }
                out.write(raw[i].toInt()); i += 1
            }
            return String(out.toByteArray(), Charsets.UTF_8)
        }

        /** Every byte of the UTF-8 text is an escape, but ASCII letters, digits and `-._~`. */
        private fun percentEncode(s: String): String {
            val unreserved = "-._~"
            val out = StringBuilder()
            for (byte in s.toByteArray(Charsets.UTF_8)) {
                val code = byte.toInt() and 0xFF
                val c = code.toChar()
                if (c.isLetterOrDigit() && code < 128 || unreserved.contains(c)) out.append(c)
                else out.append('%').append(code.toString(16).uppercase().padStart(2, '0'))
            }
            return out.toString()
        }

        public fun matchPath(path: String, pattern: String): Map<String, String>? {
            val pathParts = segments(path)
            val patternParts = pattern.split("/").filter { it.isNotEmpty() }
            val params = mutableMapOf<String, String>()
            for (i in patternParts.indices) {
                val patternSeg = patternParts[i]
                // Splat / catch-all `:name*` — captures the remaining tail.
                if (patternSeg.startsWith(":") && patternSeg.endsWith("*")) {
                    val name = patternSeg.substring(1, patternSeg.length - 1)
                    // One-or-more: the splat position must have a segment.
                    if (i >= pathParts.size) return null
                    params[name] = pathParts.subList(i, pathParts.size).joinToString("/")
                    return params
                }
                val isOptional = patternSeg.startsWith(":") && patternSeg.endsWith("?")
                // Path exhausted at this index — OK only if optional (and so
                // is every remaining segment, hitting this same branch).
                if (i >= pathParts.size) {
                    if (isOptional) continue
                    return null
                }
                val pathSeg = pathParts[i]
                if (patternSeg.startsWith(":")) {
                    val name =
                        if (isOptional) patternSeg.substring(1, patternSeg.length - 1)
                        else patternSeg.substring(1)
                    params[name] = pathSeg
                } else if (pathSeg != patternSeg) {
                    return null
                }
            }
            // The path may be SHORTER than the pattern only when the missing
            // tail was all optional; it must never be LONGER.
            if (pathParts.size > patternParts.size) return null
            return params
        }
    }
}
