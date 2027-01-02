// PyreonRouter — observable router instance matching @pyreon/router's
// shape. The web side carries a `Router` class with `currentRoute`
// (signal), `push(path)`, `replace(path)`, `back()`, `forward()`,
// `params` (computed from the active route), `query` (typed search
// params). This file mirrors that surface for SwiftUI.
//
// Phase C1 (this PR) is the SCAFFOLD: the @Observable class + the
// minimum surface the compiler-emitted Swift will reference. Real
// route definitions, loader handling, guards, transitions, View
// Transitions, lazy components — those land in later PRs as the
// real-app TodoMVC + counter examples surface concrete needs.

import SwiftUI

/// One tab of a tab-bar router — `createRouter({ tabs: [{ name, root }] })`.
/// `name` is the `<Tab value>`; `root` is the path the tab's stack starts at.
public struct PyreonRouterTab: Equatable, Sendable {
    public let name: String
    public let root: String

    public init(name: String, root: String) {
        self.name = name
        self.root = root
    }
}

/// A single route definition — Phase A4 of the 2026-06 native readiness
/// audit (closes CRIT-2 partial + CRIT-3 partial). Apps populate
/// `PyreonRouter.routes` with a list of these; the router's
/// `push`/`replace` runs `matchPath` against each pattern in declaration
/// order, populates `params` from the first match, and `RouterView`
/// renders the matched component.
///
/// Apps that DON'T configure `routes` keep the pre-A4 behavior: `params`
/// stays `[:]`, `RouterView` renders `EmptyView()`, host wires its own
/// `.navigationDestination(for:)`. Strictly additive.
@available(iOS 17.0, macOS 14.0, *)
public struct RouteRecord {
    /// Path pattern. Supports the same shapes `PyreonRouter.matchPath`
    /// accepts — literal segments, `:name`, `:name?`, `:name*` splat.
    public let path: String
    /// Factory producing the View when this route matches. Lazy: a route
    /// that's never visited doesn't pay component-construction cost.
    public let component: () -> AnyView

    /// Phase A4.5 — nested child routes. A non-empty `children` makes
    /// this record a LAYOUT route: when a navigation path matches one
    /// of `children`, the matched chain INCLUDES this parent AND the
    /// matched child. `RouterView` at depth 0 renders this layout's
    /// `component`; nested `<RouterView />` inside the layout body
    /// renders the matched child (at depth 1). Depth indexing is
    /// automatic via the SwiftUI environment — apps just nest
    /// `<RouterView />` inside their layouts.
    ///
    /// Children's `path` field is the FULL path including the parent
    /// prefix (e.g. parent `/app` → children `/app/dashboard`,
    /// `/app/profile`). The resolver tries each child via the standard
    /// matchPath, so all the same pattern shapes apply (`:param`,
    /// `:name?`, `:name*` splat).
    ///
    /// `nil` (the default) means this is a LEAF route — chain is
    /// just `[this]`.
    public let children: [RouteRecord]?

    /// Phase 2 native-readiness gap fix (2026-06-05) — per-route
    /// navigation guard. Runs during `push`/`replace` BEFORE the
    /// navigation commits. Returning `false` blocks navigation entirely
    /// (the URL stays unchanged). Returning `true` allows the
    /// navigation to proceed.
    ///
    /// Web `@pyreon/router` parity: same semantic as `beforeEnter` in
    /// the route config. Apps that want to redirect from a beforeEnter
    /// call `router.redirect("/login")` then return `false` — same
    /// pattern as the global `beforeEachGuards` re-entry contract
    /// (`_inGuard` flag breaks recursion).
    ///
    /// COMPLEMENTS the compiler's inline emit (which wraps the route's
    /// view body with `if guard { view } else { denyFallback }`).
    /// Defense in depth — both layers fire for the same source-level
    /// `beforeEnter:` config:
    ///   - Runtime (this field): blocks navigation, URL unchanged,
    ///     matches web semantic exactly.
    ///   - Compiler inline: renders denyFallback if user reaches the
    ///     route by other means (deep-link, direct push of a guarded
    ///     path inside a guard's re-entry, etc.).
    /// The runtime layer is sufficient for the common-case web parity;
    /// the inline layer is the safety net.
    public let beforeEnter: ((String) -> Bool)?

    public init(
        path: String,
        component: @escaping () -> AnyView,
        children: [RouteRecord]? = nil,
        beforeEnter: ((String) -> Bool)? = nil,
    ) {
        self.path = path
        self.component = component
        self.children = children
        self.beforeEnter = beforeEnter
    }
}

/// Phase A4.5 — SwiftUI environment key for the current router depth.
/// `RouterView` reads this to know which level of the matched chain
/// to render. Defaults to 0 (top-of-chain); incremented automatically
/// when `RouterView` invokes a nested route's component (so any
/// `<RouterView />` inside a layout body is depth = parent + 1).
@available(iOS 17.0, macOS 14.0, *)
private struct RouterDepthKey: EnvironmentKey {
    static let defaultValue: Int = 0
}

@available(iOS 17.0, macOS 14.0, *)
extension EnvironmentValues {
    /// Current router-view depth — read by `RouterView` to pick which
    /// chain entry to render. Apps don't typically read or write this
    /// directly; `RouterView` manages it via `.environment(...)` when
    /// invoking nested components.
    public var routerDepth: Int {
        get { self[RouterDepthKey.self] }
        set { self[RouterDepthKey.self] = newValue }
    }
}

/// Routing model that wraps SwiftUI's NavigationStack.
///
/// API parity with `@pyreon/router`'s `Router` class:
/// - `currentPath` ← `router.currentRoute().path`
/// - `push(_:)`    ← `router.push(path)`
/// - `replace(_:)` ← `router.replace(path)`
/// - `back()`      ← `router.back()`
/// - `params`      ← `useParams()`
///
/// With `tabs` (`createRouter({ tabs })`) the router keeps one stack per tab:
/// `path` is always the ACTIVE tab's stack (so every existing reader and
/// `push`/`back` keep working on it), the other tabs' stacks wait in
/// `tabPaths`, and `PyreonTabStack` gives each tab its own `NavigationStack`.
///
/// The `path` stack drives SwiftUI's `NavigationStack(path:)` binding;
/// changes to it animate transitions per platform convention.
@available(iOS 17.0, macOS 14.0, *)
@Observable
public final class PyreonRouter {
    /// Active route path stack. Drives the NavigationStack(path:)
    /// binding inside RouterProvider's body. Mutating this array
    /// (push / pop / replace) triggers SwiftUI's navigation animation.
    ///
    /// Each element is a ROUTE path WITHOUT its query or fragment (`/search`,
    /// never `/search?q=cat`): the element is the pushed screen's identity in
    /// `.navigationDestination(for: String.self)`, and a query-only change
    /// (`setQueryParam`, url-state, a same-route `replace`) must keep the
    /// screen and its `@State` — the native twin of web #4814. Each entry's
    /// tail (`?query#fragment`) lives in `entrySuffixes`; `currentPath`
    /// reassembles the URL. The Kotlin router's `path` has the same shape.
    ///
    /// A direct write is normalised (see `didSet`): an element carrying
    /// `?…` / `#…` is split and its tail kept as that entry's suffix; a bare
    /// element keeps its suffix when it is unchanged at the same position (so
    /// SwiftUI's back-swipe pop through the binding stays consistent), else
    /// starts with none.
    public var path: [String] {
        didSet {
            let normalized = Self.normalizeStack(path, old: oldValue, suffixes: entrySuffixes)
            // Re-entering the setter runs this `didSet` once more against the
            // raw value, so the suffixes are written AFTER it.
            if normalized.routes != path { path = normalized.routes }
            entrySuffixes = normalized.suffixes
        }
    }

    /// The URL tail (`?q=1#sec`, `#intro` or "") of every entry of the ACTIVE
    /// stack: index 0 is the stack's root view, index `i` is `path[i - 1]`.
    /// Always `path.count + 1` long (kept so by `path`'s `didSet`).
    private var entrySuffixes: [String] = [""]

    /// Normalise a stack write against the previous stack and its suffixes:
    /// every element is split into route + tail; an element carrying a tail
    /// stores it as its entry's suffix; a bare element keeps its old suffix
    /// when it is unchanged at the same position, else starts with none; the
    /// root's suffix (index 0) is always kept.
    static func normalizeStack(
        _ raw: [String], old: [String], suffixes: [String]
    ) -> (routes: [String], suffixes: [String]) {
        var routes: [String] = []
        var out: [String] = [suffixes.first ?? ""]
        for (i, element) in raw.enumerated() {
            let entry = splitEntry(element)
            routes.append(entry.route)
            if !entry.suffix.isEmpty {
                out.append(entry.suffix)
            } else {
                let keep = i < old.count && old[i] == entry.route && i + 1 < suffixes.count
                out.append(keep ? suffixes[i + 1] : "")
            }
        }
        return (routes, out)
    }

    /// Split a URL into its route and its tail (`?query#fragment`, either part
    /// optional). The fragment is KEPT: it belongs to the entry like the query.
    static func splitEntry(_ full: String) -> (route: String, suffix: String) {
        guard let cut = full.firstIndex(where: { $0 == "?" || $0 == "#" }) else { return (full, "") }
        return (String(full[..<cut]), String(full[cut...]))
    }

    /// Reassemble a stack element and its tail into a URL.
    static func joinEntry(_ route: String, _ suffix: String) -> String {
        route + suffix
    }

    /// The `#fragment` part of an entry tail, `#` included, or "".
    static func fragmentOf(_ suffix: String) -> String {
        guard let hash = suffix.firstIndex(of: "#") else { return "" }
        return String(suffix[hash...])
    }

    /// The URL tail of the visible entry (the root's when the stack is empty).
    private var topSuffix: String {
        get { path.count < entrySuffixes.count ? entrySuffixes[path.count] : "" }
        set {
            while entrySuffixes.count <= path.count { entrySuffixes.append("") }
            entrySuffixes[path.count] = newValue
        }
    }

    /// Phase B8 — forward-history stack. Captures paths that were
    /// popped via `back()` so a subsequent `forward()` can re-push
    /// them. Mirrors the web router's forward-history semantic.
    /// `push(_:)` / `replace(_:)` (NEW navigations, NOT triggered by
    /// `forward()`) clear this stack — same convention as a browser.
    ///
    /// Not exposed publicly: this is the implementation detail behind
    /// `forward()`. `canGoForward` exposes the readable boolean for
    /// UI components that want to disable a "forward" button.
    /// Entries are full URLs (route + query), split again on `forward()`.
    @ObservationIgnored
    private var _forwardStack: [String] = []

    /// Phase B8 — true when there's at least one path in the forward
    /// stack to navigate to. UI consumers can read this to show /
    /// disable a "forward" affordance (rare on iOS — atypical UX).
    public var canGoForward: Bool { !_forwardStack.isEmpty }

    /// Convenience accessor for the top-of-stack URL, query included
    /// (`/search?q=cat`). Mirrors `router.currentRoute().fullPath` on the web.
    public var currentPath: String {
        Self.joinEntry(routePath, topSuffix)
    }

    /// The visible route WITHOUT its query (`/search`) — the screen's
    /// identity, and the key route loaders and `useLoaderData()` use (the
    /// web's default loader key also ignores the query).
    public var routePath: String {
        path.last ?? activeTabRoot ?? "/"
    }

    // ─── The root page of a stack, behind the guards ────────────────────

    /// The stacks whose ROOT page (the app's start page, a tab's first page)
    /// the guards have admitted, by tab name ("" without tabs). A root is not
    /// pushed, so no navigation judges it: the router does, at launch, and
    /// again after every navigation for as long as it is refused.
    private var admittedRoots: Set<String> = []

    private var rootKey: String { activeTab ?? "" }

    /// The URL of the active stack's root page.
    private var rootURL: String {
        Self.joinEntry(activeTabRoot ?? "/", entrySuffixes.first ?? "")
    }

    /// Whether the guards refuse the root page of a stack (the active one by
    /// default). The page is not rendered then; what shows is what every
    /// refused route shows.
    public func rootRefused(_ tab: String? = nil) -> Bool {
        !admittedRoots.contains(tab ?? rootKey)
    }

    /// Whether `back()` has a page to go to. A refused root page is not one, so
    /// a sign-in page opened over it is where the app starts.
    public var canGoBack: Bool {
        path.count > 1 || (path.count == 1 && !rootRefused())
    }

    /// Judge the active stack's root page, unless it is admitted already. Under
    /// another page it is only a question: a guard that redirects from the root
    /// must not move the user off the page they are on.
    private func settleRoot() {
        guard !_inGuard, rootRefused() else { return }
        judgingHiddenRoot = !path.isEmpty
        defer { judgingHiddenRoot = false }
        if allowNavigation(to: rootURL) { admittedRoots.insert(rootKey) }
    }

    @ObservationIgnored private var judgingHiddenRoot = false

    /// A navigation the guards allowed to the root page they refused before:
    /// the page opens in its own place, at the bottom of the stack.
    private func commitRefusedRoot(_ url: String) -> Bool {
        guard rootRefused(), Self.canonicalPath(url) == Self.canonicalPath(rootURL) else { return false }
        path = []
        topSuffix = Self.splitEntry(url).suffix
        updateParamsFromPath(currentPath)
        return true
    }

    // ─── Tabs (per-tab back stacks) ─────────────────────────────────────

    /// The tabs from `createRouter({ tabs })`, in bar order. Empty for a
    /// single-stack router.
    public let tabs: [PyreonRouterTab]

    /// The active tab's name; `nil` for a single-stack router.
    public var activeTab: String?

    /// The pushed entries (root excluded — a tab's root is its stack's ROOT
    /// view) of every tab EXCEPT the active one, whose entries live in `path`.
    /// Route parts only, like `path`; a write is normalised the same way.
    public var tabPaths: [String: [String]] = [:] {
        didSet {
            var routes: [String: [String]] = [:]
            var suffixes: [String: [String]] = [:]
            for (name, stack) in tabPaths {
                let normalized = Self.normalizeStack(
                    stack, old: oldValue[name] ?? [], suffixes: tabSuffixes[name] ?? [""])
                routes[name] = normalized.routes
                suffixes[name] = normalized.suffixes
            }
            // Re-entering the setter runs this `didSet` again on the raw value,
            // so the suffixes are written AFTER it.
            if routes != tabPaths { tabPaths = routes }
            tabSuffixes = suffixes
        }
    }

    /// Each parked tab's `entrySuffixes` (root first), keyed like `tabPaths`.
    private var tabSuffixes: [String: [String]] = [:]

    /// The active tab's root path, when the router has tabs.
    public var activeTabRoot: String? {
        guard let activeTab else { return nil }
        return tabs.first(where: { $0.name == activeTab })?.root
    }

    /// One tab's pushed entries (root excluded) — `path` for the active tab.
    public func tabPath(_ name: String) -> [String] {
        name == activeTab ? path : (tabPaths[name] ?? [])
    }

    /// The `NavigationStack(path:)` binding for one tab. SwiftUI writes through
    /// it on the back button and the swipe-back gesture; a write to the active
    /// tab re-resolves `params` like `back()` does.
    public func tabPathBinding(_ name: String) -> Binding<[String]> {
        Binding(
            get: { [weak self] in self?.tabPath(name) ?? [] },
            set: { [weak self] next in
                guard let self else { return }
                if name == self.activeTab {
                    self.applyStackWrite(next)
                } else {
                    // `tabPaths`' `didSet` reconciles the tab's suffixes.
                    self.tabPaths[name] = next
                }
            }
        )
    }

    /// The `NavigationStack(path:)` binding of a single-stack router. SwiftUI
    /// writes through it on the back button and the swipe-back gesture; the
    /// write re-resolves `params` and `query` like `back()` does (a direct
    /// `$router.path` binding left both describing the popped screen).
    public func stackBinding() -> Binding<[String]> {
        Binding(
            get: { [weak self] in self?.path ?? [] },
            set: { [weak self] next in self?.applyStackWrite(next) }
        )
    }

    /// A stack write from SwiftUI (pop by gesture / back button).
    private func applyStackWrite(_ next: [String]) {
        guard next != path else { return }
        // `path` holds bare routes; a write may carry tails (`/search?q=1`), so compare routes.
        if next.count < path.count, Array(path.prefix(next.count)) == next.map({ Self.splitEntry($0).route }) {
            // A pop: keep the popped entries (with their query) for
            // `forward()`, top first, as `back()` does.
            for k in stride(from: path.count - 1, through: next.count, by: -1) {
                _forwardStack.append(Self.joinEntry(path[k], k + 1 < entrySuffixes.count ? entrySuffixes[k + 1] : ""))
            }
        }
        path = next
        updateParamsFromPath(currentPath)
        if path.isEmpty { settleRoot() }
    }

    /// Select a tab. Switching keeps every tab's stack and shows the selected
    /// tab's top entry; selecting the tab that is ALREADY active pops it to its
    /// root — the iOS and Android tab-bar convention. Gated by the same guards
    /// as `push` (the visible route changes). No-op for an unknown name.
    public func selectTab(_ name: String) {
        guard let tab = tabs.first(where: { $0.name == name }) else { return }
        if name == activeTab {
            guard !path.isEmpty else {
                // Its root page is on screen, or refused: ask again.
                settleRoot()
                return
            }
            guard allowNavigation(to: rootURL) else {
                settleRoot()
                return
            }
            path = []
            admittedRoots.insert(name)
            _forwardStack.removeAll()
            updateParamsFromPath(currentPath)
            runAfterEach(currentPath)
            return
        }
        let saved = tabPaths[name] ?? []
        let savedSuffixes = tabSuffixes[name] ?? [""]
        let destination = Self.joinEntry(
            saved.last ?? tab.root,
            saved.count < savedSuffixes.count ? savedSuffixes[saved.count] : "")
        guard allowNavigation(to: destination) else {
            // A guard that redirected has replaced the page itself.
            settleRoot()
            return
        }
        activateTab(name)
        if path.isEmpty { admittedRoots.insert(name) }
        _forwardStack.removeAll()
        updateParamsFromPath(currentPath)
        settleRoot()
        runAfterEach(currentPath)
    }

    /// Make `name` the active tab, parking the current tab's entries and
    /// loading `name`'s. Ungated — callers run the guards first, and ask about
    /// its root page again (`settleRoot`): it was judged when it was last shown.
    private func activateTab(_ name: String) {
        guard name != activeTab else { return }
        let incomingStack = tabPaths[name] ?? []
        let incomingSuffixes = tabSuffixes[name] ?? [""]
        let outgoingSuffixes = entrySuffixes
        // Each write's `didSet` reconciles against the stack it replaced, so
        // the suffixes are restored AFTER the matching stack write.
        var parked = tabPaths
        parked[name] = nil
        if let current = activeTab { parked[current] = path }
        tabPaths = parked
        if let current = activeTab { tabSuffixes[current] = outgoingSuffixes }
        tabSuffixes[name] = nil
        path = incomingStack
        entrySuffixes = incomingSuffixes
        activeTab = name
        admittedRoots.remove(name)
    }

    /// The tab whose root is the longest segment-prefix of `candidate`.
    public static func tabFor(_ candidate: String, in tabs: [PyreonRouterTab]) -> PyreonRouterTab? {
        let segs = segments(candidate)
        var best: PyreonRouterTab?
        var bestLen = -1
        for tab in tabs {
            let rootSegs = segments(tab.root)
            if rootSegs.count > segs.count || rootSegs.count <= bestLen { continue }
            if Array(segs.prefix(rootSegs.count)) == rootSegs {
                best = tab
                bestLen = rootSegs.count
            }
        }
        return best
    }

    /// Whether `candidate` (query ignored) IS the tab's root.
    public static func isTabRoot(_ tab: PyreonRouterTab, _ candidate: String) -> Bool {
        segments(candidate) == segments(tab.root)
    }

    /// A navigation that changes tabs: a path under ANOTHER tab's root selects
    /// that tab and pushes onto it; a path that IS a tab's root selects it and
    /// pops it to the root. Returns false when `candidate` is an ordinary push
    /// onto the active tab. The caller has already run the guards.
    private func commitAcrossTabs(_ candidate: String) -> Bool {
        guard !tabs.isEmpty, let target = Self.tabFor(candidate, in: tabs) else { return false }
        let isRoot = Self.isTabRoot(target, candidate)
        guard target.name != activeTab || isRoot else { return false }
        activateTab(target.name)
        let entry = Self.splitEntry(candidate)
        if isRoot {
            path = []
            admittedRoots.insert(target.name)
        } else {
            path.append(entry.route)
        }
        topSuffix = entry.suffix
        updateParamsFromPath(currentPath)
        return true
    }

    /// Path parameter map for the current route (segments matched
    /// against route patterns).
    ///
    /// Phase A4 (native readiness audit, 2026-06): populated by
    /// `push`/`replace` when the candidate path matches a `routes` entry
    /// via `matchPath`. Apps that DON'T configure `routes` keep the
    /// pre-A4 behavior — `params` stays `[:]` and host code reads
    /// segments directly from `currentPath`.
    public var params: [String: String] = [:]

    /// Parsed search parameters for the committed path — `/search?q=cat&page=2`
    /// → `["q": "cat", "page": "2"]`.
    ///
    /// This file's header has advertised `query` since the C1 scaffold, and
    /// nothing implemented it: a path carrying `?…` was fed to `matchPath`
    /// whole, so `/users/42?tab=a` captured `id == "42?tab=a"` and a static
    /// route stopped matching altogether. Every deep link with a query string
    /// — an OAuth callback, a shared link — hit that.
    ///
    /// Updated in the SAME step as `params` so the two always describe one
    /// navigation, which is the atomicity `updateParamsFromPath` already
    /// promises for `params` + `path`.
    public var query: [String: String] = [:]

    /// Route table — declaration-order list of `RouteRecord` patterns.
    /// `push`/`replace` walk this list and pick the FIRST match;
    /// declaration order IS precedence. `RouterView` renders the matched
    /// record's component (or `notFoundComponent` when no match — see
    /// the wildcard-404 catch-all below; or `EmptyView()` when neither
    /// is configured — the original backward-compat fallback).
    public var routes: [RouteRecord] = []

    /// Wildcard-404 catch-all — Phase A6 of the readiness audit. When
    /// `push`/`replace` lands a path that NO `routes` entry matches,
    /// `RouterView` renders this component instead of the backward-compat
    /// `EmptyView()` fallback. `nil` (the default) preserves pre-A6
    /// behavior; apps adopting catch-all 404s set this at construction
    /// or via `router.notFoundComponent = …`.
    ///
    /// The web router exposes this as a `'*'` / `(.*)` wildcard route
    /// in the routes config; the native runtime keeps it as a separate
    /// field because the route table walks declaration-order — a `'*'`
    /// pattern in `routes` would ALWAYS win (matches everything),
    /// forcing apps into precedence-by-declaration-order traps. A
    /// dedicated `notFoundComponent` field is the structurally simpler
    /// design.
    public var notFoundComponent: (() -> AnyView)? = nil

    /// Phase 3 (loaders) — per-route loaded data, keyed by full path. A
    /// route's loader stores its result here on navigation; `useLoaderData()`
    /// reads the current path's entry. Type-erased (`Any`) because loader
    /// payloads are per-route; `useLoaderData<T>()` casts to the expected type.
    /// Empty until a loader harness populates it.
    public var loaderData: [String: Any] = [:]

    /// Round-1 audit fix: insertion-order parallel-array for the LRU
    /// bound on `loaderData`. Swift's `Dictionary` is UNORDERED (unlike
    /// Kotlin's default `mapOf`-backed LinkedHashMap), so `loaderData.keys.first`
    /// returns an arbitrary key — not the oldest insertion. To evict
    /// the OLDEST entry deterministically we track insertion order
    /// explicitly. Internal to the LRU machinery; not part of the
    /// public contract.
    @ObservationIgnored
    private var loaderDataOrder: [String] = []

    /// Global router-level guards (`beforeEach: [fn]` on createRouter).
    /// Each is `(path: String) -> Bool` — return `false` to BLOCK the
    /// navigation. Chains: if ANY guard returns false, the navigation
    /// is dropped. Runs BEFORE the `push`/`replace` mutates the path, and
    /// receives the path the page is chosen by (`canonicalPath`).
    /// PMTC-emitted apps configure these from `createRouter({
    /// beforeEach: [authGuard, logGuard] })` config.
    ///
    /// **Lifecycle hazard** (Class C from `.agents/rules/anti-patterns.md`):
    /// this array grows monotonically with every `.append(...)` call —
    /// apps that add guards from per-view scopes (test fixtures, modal
    /// controllers) silently leak guards across the router's lifetime.
    /// Use `addBeforeEach(_:)` instead (Phase A7) — it returns a
    /// disposer that cleanly removes the guard at owner-teardown time.
    /// Guards from the `createRouter` config come in through `init(beforeEach:)`,
    /// so they cover the initial path too; one appended here covers the
    /// navigations after it.
    public var beforeEachGuards: [(String) -> Bool]

    /// Global router-level afterEach hooks (`afterEach: [fn]` on
    /// createRouter). Each is `(path: String) -> Void` — runs AFTER
    /// the path commits. Fan-out (no short-circuit); side effects
    /// only. Typical use: analytics, page-view logging.
    ///
    /// **Same lifecycle hazard as `beforeEachGuards`** — prefer
    /// `addAfterEach(_:)` (Phase A7) for lifecycle-bound hooks. Hooks from
    /// the `createRouter` config come in through `init(afterEach:)`.
    public var afterEachHooks: [(String) -> Void]

    /// Phase A7 — disposable-guard storage. Separate from the legacy
    /// `beforeEachGuards` array so existing `router.beforeEachGuards.append(...)`
    /// usage isn't broken. Each entry carries a UUID; the disposer
    /// returned by `addBeforeEach` captures the UUID + removes by
    /// identity, which is robust to other guards being added/removed
    /// in any order. Walked alongside `beforeEachGuards` in
    /// `allowNavigation`.
    @ObservationIgnored
    private var _disposableBeforeEachGuards: [(id: UUID, fn: (String) -> Bool)] = []

    /// Phase A7 — disposable-hook storage. Mirror of
    /// `_disposableBeforeEachGuards` for `afterEachHooks`.
    @ObservationIgnored
    private var _disposableAfterEachHooks: [(id: UUID, fn: (String) -> Void)] = []

    /// Re-entry flag for the redirect pattern. When a beforeEach guard
    /// calls `router.replace("/login")` (the canonical "throw redirect"
    /// shape on native — see `redirect(_:)` below), the inner `replace`
    /// would otherwise re-run the guard chain and recurse infinitely.
    /// `_inGuard` is set true while a guard chain is running; any nested
    /// `push`/`replace` SKIPS its own guard chain (and afterEach fan-
    /// out — fired by the outer level).
    @ObservationIgnored
    private var _inGuard: Bool = false

    /// Construct with an initial path stack, optional route table, and
    /// optional wildcard-404 catch-all. Most apps pass `[]`
    /// (NavigationStack starts at its root view) or `["/"]` for an
    /// explicit root segment.
    ///
    /// `routes` and `notFoundComponent` both default to empty/nil for
    /// backward-compat — pre-A4 apps that use `.navigationDestination(for:)`
    /// directly keep working without changes. Apps adopting the new
    /// dispatcher pass a `[RouteRecord]` and (optionally) a
    /// `notFoundComponent` for the wildcard catch-all (Phase A6).
    /// `initialPath` defaults to any pending inbound DEEP LINK, so an app
    /// launched by a URL opens at that route with no host or emit change —
    /// the emitted `PyreonRouter()` picks it up through this default. An
    /// explicit `initialPath` still wins.
    ///
    /// `beforeEach` / `afterEach` are the global guards and hooks of
    /// `createRouter({ beforeEach, afterEach })`. The guards apply to the
    /// initial path as they do to a `push`: every guard, then the matched
    /// routes' `beforeEnter`, decides whether it is committed. A refused path
    /// opens the app at its root, and the root page passes the same guards
    /// before it shows (`rootRefused`). The hooks run after a navigation; the
    /// page the app opens on is not one, as on the web.
    public init(
        initialPath: [String] = PyreonDeepLink.takePendingPath(),
        routes: [RouteRecord] = [],
        notFoundComponent: (() -> AnyView)? = nil,
        tabs: [PyreonRouterTab] = [],
        beforeEach: [(String) -> Bool] = [],
        afterEach: [(String) -> Void] = [],
    ) {
        self.routes = routes
        self.notFoundComponent = notFoundComponent
        self.tabs = tabs
        self.beforeEachGuards = beforeEach
        self.afterEachHooks = afterEach
        // The initial path passes the same gate as a `push`, before it is
        // stored: the global `beforeEach` guards, then the `beforeEnter` of
        // every matched route. A guard appended to the router LATER applies to
        // the next transition only. Re-validating the standing path at that
        // moment would make registering a guard navigate, and `beforeEach {
        // false }` ("block while saving") would move the user off their page.
        //
        // PARAMETERS only, never `self`: reading an observable property inside
        // `init` registers the half-built router with whatever observation
        // context SwiftUI is evaluating in (device-verified: it rebuilt the
        // demo app's ContentView and constructed a second router). A guard may
        // read observable APP state here, so a second, discarded router is a
        // normal event: the router on screen keeps the inbound links
        // (`claimLinks`), and a discarded one never shows anything.
        let allowed = initialPath.last.map { Self.admits($0, routes, beforeEach) } ?? true
        var root = PyreonRouterTab(name: "", root: "/")
        if let firstTab = tabs.first {
            // A tab-bar router opens on the tab whose root prefixes the inbound
            // path (a deep link) and PUSHES it there, so Back returns to the
            // tab's root page; without one, on the first tab. Static helpers
            // only — no `self` read inside init (see the note above).
            let target = initialPath.last
            // A REFUSED path opens on the FIRST tab: selecting the target's tab
            // would still render its root, and when the refused path IS that
            // root (`myapp://me` with a guarded `/me`) the guarded page shows.
            let tab = (allowed ? target.flatMap { Self.tabFor($0, in: tabs) } : nil) ?? firstTab
            root = tab
            self.activeTab = tab.name
            if let target, allowed, !Self.isTabRoot(tab, target) {
                let entry = Self.splitEntry(target)
                self.path = [entry.route]
                self.entrySuffixes = ["", entry.suffix]
            } else if let target, allowed {
                // A deep link to the tab's root: the root entry carries its query.
                self.path = []
                self.entrySuffixes = [Self.splitEntry(target).suffix]
            } else {
                self.path = []
                self.entrySuffixes = [""]
            }
        } else if allowed {
            let entries = initialPath.map(Self.splitEntry)
            self.path = entries.map(\.route)
            self.entrySuffixes = [""] + entries.map(\.suffix)
        } else {
            self.path = []
            self.entrySuffixes = [""]
        }
        // The root page is judged too, also under a link, where Back leads to it.
        // A link that IS the root page has just been judged.
        let judged = initialPath.last.map { Self.isTabRoot(root, $0) } ?? false
        if judged ? allowed : Self.admits(root.root, routes, beforeEach) {
            self.admittedRoots = [root.name]
        }
        // Resolve any params that the initial top-of-stack path produces,
        // so apps that start on `/users/42` have `params["id"] == "42"`
        // immediately — no need to call push/replace just to populate.
        // A REFUSED initial path never committed, so it contributes no params.
        if allowed, let last = initialPath.last {
            if let resolved = Self.resolveChainInStatic(routes, last)?.first {
                self.params = resolved.params
            }
            self.query = Self.parseQuery(Self.splitPathAndQuery(last).query)
        }
        // WARM links — a URL handed to an app that is already running. The
        // router on screen owns them (see PyreonDeepLink), and the
        // registration is released on deinit so a torn-down router never
        // keeps navigating.
        linkToken = PyreonDeepLink.register { [weak self] path in
            self?.push(path)
        }
    }

    /// The deep-link registration. Held so `deinit` can drop it — without this
    /// the global would retain a closure over a dead router, and the
    /// registrations would outlive the routers.
    @ObservationIgnored private var linkToken: UInt64 = 0

    deinit {
        PyreonDeepLink.release(linkToken)
    }

    /// This router is on screen: links to the running app go to it.
    /// `RouterProvider` calls it when it appears.
    func claimLinks() {
        PyreonDeepLink.claim(linkToken)
    }

    /// Phase A4.5 — element of a resolved chain. The router walks the
    /// route tree recursively; for a nested-layout match the chain has
    /// MULTIPLE entries (parent layout, then matched child). For a
    /// flat match the chain has ONE entry. `RouterView` reads depth N
    /// from the environment and renders `chain[N].route.component`.
    public typealias ChainEntry = (route: RouteRecord, params: [String: String])

    /// Walk `routes` recursively against `candidate`, returning the
    /// full matched chain (parent → child → grandchild). For a
    /// flat-routes app this returns a single-entry chain. For nested
    /// layouts the chain has one entry per nesting level. Each
    /// entry's `params` contains ONLY that level's pattern matches;
    /// the merged dict (parent + child + ...) lives on
    /// `PyreonRouter.params`.
    ///
    /// Resolution strategy:
    /// 1. For each route in `records` (declaration order):
    /// 2. Try `matchPath(candidate, record.path)` — exact match → leaf
    ///    chain `[(record, params)]`.
    /// 3. If no exact match BUT record has children, recurse into
    ///    children. On a successful child recursion, prepend `(record,
    ///    parentParams)` where parentParams is the matchPath against
    ///    the parent's prefix (matched portion). If the parent isn't
    ///    itself matched, parentParams is `[:]` — the parent is just a
    ///    structural layout.
    /// 4. First successful chain wins (declaration order is
    ///    precedence, same as A4 flat resolution).
    ///
    /// Internal — `resolveCurrentRoute()` (flat top-of-chain) and
    /// `resolveCurrentChain()` (full chain) are the public accessors.
    private func resolveChainIn(_ records: [RouteRecord], _ candidate: String) -> [ChainEntry]? {
        return Self.resolveChainInStatic(records, candidate)
    }

    /// The implementation. Pure over its parameters — no `self` — so `init`
    /// can use it without an observable read.
    private static func resolveChainInStatic(_ records: [RouteRecord], _ candidate: String) -> [ChainEntry]? {
        for record in records {
            // Exact match (leaf or parent matching its own path) → terminate here.
            if let params = Self.matchPath(candidate, record.path) {
                return [(record, params)]
            }
            // No exact match — try descending into children if any. The
            // child's `path` is the FULL path (including parent prefix),
            // so we recurse with the SAME candidate.
            if let children = record.children, !children.isEmpty {
                if let childChain = resolveChainInStatic(children, candidate) {
                    // Successful descent — prepend the parent. Parent
                    // doesn't itself match the candidate, so its
                    // params are empty (it's a structural layout).
                    return [(record, [:])] + childChain
                }
            }
        }
        return nil
    }

    /// Walk `routes` in declaration order against `candidate`, returning
    /// the first matching record + its extracted params. Pre-A4.5
    /// behavior: this is the TOP of the chain (or the only entry on
    /// non-nested routes). Internal helper called by push/replace AND
    /// the initializer. Pure — does NOT mutate state.
    private func resolve(_ candidate: String) -> ChainEntry? {
        return resolveChainIn(routes, candidate)?.first
    }

    /// Phase A4.5 — resolve to the FULL matched chain (parent
    /// → child → ...). For flat-routes apps this returns a single-
    /// entry array. `RouterView` reads this + depth from the
    /// environment to render the right level.
    public func resolveCurrentChain() -> [ChainEntry]? {
        return resolveChainIn(routes, routePath)
    }

    /// Resolve the CURRENT top-of-stack path against the route table.
    /// Returns the TOP of the matched chain (the first entry, which is
    /// the outermost layout in nested cases). Public so `RouterView`
    /// can call it during render — treat as an internal-API surface
    /// on the package.
    public func resolveCurrentRoute() -> ChainEntry? {
        return resolve(routePath)
    }

    /// Recompute `params` from `committed` against the route table.
    /// Called by push/replace AFTER the path mutation so the params
    /// signal updates in lockstep with the path (readers observing
    /// either field see a consistent snapshot). No-match → `params`
    /// is cleared (don't leak stale params from a previous route).
    ///
    /// Phase A4.5: when the matched route is part of a NESTED chain,
    /// params is the MERGED dict across the chain (parent params +
    /// child params + ...). For flat single-entry chains this matches
    /// the pre-A4.5 behavior.
    private func updateParamsFromPath(_ committed: String) {
        // Parsed FIRST and unconditionally: a path that matches no route still
        // has a valid query, and clearing it on a 404 would lose the very
        // parameters a not-found page usually needs.
        query = Self.parseQuery(Self.splitPathAndQuery(committed).query)
        guard let chain = resolveChainIn(routes, committed) else {
            params = [:]
            return
        }
        var merged: [String: String] = [:]
        for entry in chain {
            for (k, v) in entry.params { merged[k] = v }
        }
        params = merged
    }

    /// Run the beforeEach chain against `candidate`; any false →
    /// navigation BLOCKED. Returns true iff every guard allowed.
    /// Internal helper called by push/replace. Sets `_inGuard` so
    /// `router.replace`/`router.redirect` calls from inside a guard
    /// don't recurse through the chain.
    ///
    /// Phase A7: walks BOTH the legacy `beforeEachGuards` array AND
    /// the disposable `_disposableBeforeEachGuards` list. Legacy first
    /// (preserves any existing precedence apps relied on); disposable
    /// second.
    ///
    /// Phase 2 native-readiness gap fix (2026-06-05): after global
    /// guards pass, ALSO run the matched route's `beforeEnter` (if any).
    /// Per-route gate runs LAST so global short-circuits still apply
    /// first, the order of the web router (#5372). The
    /// matched-route lookup is non-recursive over the route table — same
    /// shape as `resolveCurrentChain`.
    private func allowNavigation(to candidate: String) -> Bool {
        _inGuard = true
        defer { _inGuard = false }
        return Self.admits(candidate, routes, beforeEachGuards + _disposableBeforeEachGuards.map(\.fn))
    }

    /// The ONE place guards are called, for a launch link, a link to the
    /// running app, `push` / `replace`, a tab and a root page. Every guard
    /// receives `canonicalPath`, the path the page is chosen by: a guard that
    /// compares `path != "/admin"` answers for `/admin?x=1` and `/admin/` too.
    ///
    /// STATIC, and takes its inputs rather than reading `self`, because `init`
    /// calls it — see the note there.
    private static func admits(
        _ url: String,
        _ records: [RouteRecord],
        _ beforeEach: [(String) -> Bool]
    ) -> Bool {
        let path = canonicalPath(url)
        for guardFn in beforeEach where !guardFn(path) { return false }
        // Per-route beforeEnter — find matched chain (leaf or nested
        // child). If a parent layout AND its child both have
        // beforeEnter, both are checked, parent first (chain order).
        // No chain match → no per-route gate (route table doesn't
        // recognize the path; existing wildcard-404 / EmptyView
        // fallback handles render).
        for (record, _) in resolveChainInStatic(records, path) ?? [] {
            if let guardFn = record.beforeEnter, !guardFn(path) { return false }
        }
        return true
    }

    /// Run the afterEach fan-out for `committed`. Side effects only;
    /// no short-circuit. Internal helper called by push/replace. A hook
    /// receives the path a guard does (`canonicalPath`).
    ///
    /// Phase A7: fans out across BOTH the legacy `afterEachHooks` array
    /// AND the disposable `_disposableAfterEachHooks` list.
    private func runAfterEach(_ committed: String) {
        let path = Self.canonicalPath(committed)
        for hook in afterEachHooks { hook(path) }
        for entry in _disposableAfterEachHooks { entry.fn(path) }
    }

    /// Phase A7 — register a beforeEach guard with lifecycle-bound
    /// cleanup. Returns a disposer; call it to remove THIS specific
    /// guard from the chain (idempotent — multiple calls are safe).
    ///
    /// Preferred over `router.beforeEachGuards.append(...)` for any
    /// guard whose lifetime is shorter than the router's (per-view
    /// auth checks, test fixtures, modal-controller gates). Without
    /// the disposer, guards leak across the router's lifetime —
    /// Class C unbounded-cache shape.
    ///
    /// Example (SwiftUI view):
    ///     struct DashboardView: View {
    ///         @Environment(\.pyreonRouter) private var router
    ///         @State private var dispose: (() -> Void)? = nil
    ///         var body: some View {
    ///             EmptyView()
    ///                 .onAppear {
    ///                     dispose = router?.addBeforeEach { path in
    ///                         return path.starts(with: "/admin") ? false : true
    ///                     }
    ///                 }
    ///                 .onDisappear { dispose?(); dispose = nil }
    ///         }
    ///     }
    @discardableResult
    public func addBeforeEach(_ guardFn: @escaping (String) -> Bool) -> () -> Void {
        let id = UUID()
        _disposableBeforeEachGuards.append((id, guardFn))
        return { [weak self] in
            self?._disposableBeforeEachGuards.removeAll { $0.id == id }
        }
    }

    /// Phase A7 — register an afterEach hook with lifecycle-bound
    /// cleanup. Returns a disposer; idempotent. See `addBeforeEach`.
    @discardableResult
    public func addAfterEach(_ hook: @escaping (String) -> Void) -> () -> Void {
        let id = UUID()
        _disposableAfterEachHooks.append((id, hook))
        return { [weak self] in
            self?._disposableAfterEachHooks.removeAll { $0.id == id }
        }
    }

    /// Phase A7 — clear ALL disposable beforeEach guards in one call.
    /// Useful for test teardown (`override func tearDown()`) where
    /// tracking individual disposers is more boilerplate than value.
    /// Does NOT touch the legacy `beforeEachGuards` array — that
    /// stays as-is (apps using direct-append are managing it
    /// themselves anyway).
    public func clearDisposableBeforeEachGuards() {
        _disposableBeforeEachGuards.removeAll()
    }

    /// Phase A7 — clear ALL disposable afterEach hooks. Mirror of
    /// `clearDisposableBeforeEachGuards`.
    public func clearDisposableAfterEachHooks() {
        _disposableAfterEachHooks.removeAll()
    }

    /// Push a new path onto the stack. Matches `router.push(path)`
    /// on the web side — animates the iOS NavigationStack forward.
    ///
    /// Round-2 follow-up: chains `beforeEachGuards` (any false →
    /// no-op) before the path mutation, fans out `afterEachHooks`
    /// after the commit. Nested push/replace calls from inside a
    /// guard (the redirect pattern) skip the guard chain via
    /// `_inGuard`.
    public func push(_ path: String) {
        navigate(to: path, commit: commitPush)
    }

    /// The one pipeline of `push` and `replace`: guards, commit, hooks.
    private func navigate(to url: String, commit: (String) -> Void) {
        if _inGuard {
            // Re-entry from a guard's redirect — bypass the guard
            // chain (the guard is the active gate; the nested
            // mutation IS the chain's outcome) and the afterEach
            // fan-out (the outer level fires it).
            if !judgingHiddenRoot { commit(url) }
            return
        }
        guard allowNavigation(to: url) else {
            // A guard that redirected has replaced the page itself.
            settleRoot()
            return
        }
        // Phase A4: each commit resolves the matched route + extracts params
        // atomically with the path mutation, so observers see a consistent
        // snapshot (params + path always describe the same route).
        if !commitAcrossTabs(url), !commitRefusedRoot(url) { commit(url) }
        // Phase B8: a NEW navigation invalidates any forward history.
        // Same convention as a browser — once the user navigates
        // somewhere new, you can't "redo" back through the old branch.
        _forwardStack.removeAll()
        settleRoot()
        runAfterEach(url)
    }

    /// Replace the top-of-stack path. Matches `router.replace(path)`
    /// on the web side — useful for auth redirects so the previous
    /// page isn't in the back stack.
    ///
    /// Round-2 follow-up: same guard chain as `push`. Re-entry-safe
    /// for the redirect pattern (`router.replace("/login")` from
    /// inside a beforeEach guard).
    public func replace(_ path: String) {
        navigate(to: path, commit: commitReplace)
    }

    /// Append `url`'s route as a new stack entry carrying its query.
    private func commitPush(_ url: String) {
        let entry = Self.splitEntry(url)
        path.append(entry.route)
        topSuffix = entry.suffix
        updateParamsFromPath(currentPath)
    }

    /// Swap the visible entry for `url`. A replace that keeps the ROUTE (only
    /// the query differs) leaves the stack element untouched — writing it
    /// would hand SwiftUI a new destination value and rebuild the screen —
    /// and only rewrites the entry's query. That includes the root view: a
    /// replace to the visible root's route updates the root's query instead
    /// of pushing a second copy of the root over it.
    private func commitReplace(_ url: String) {
        let entry = Self.splitEntry(url)
        if path.isEmpty {
            if entry.route != routePath { path.append(entry.route) }
        } else if path[path.count - 1] != entry.route {
            path[path.count - 1] = entry.route
        }
        // The root page under the new page is asked about again (`settleRoot`):
        // the page a sign-out opens has no signed-in root one step back.
        if !path.isEmpty { admittedRoots.remove(rootKey) }
        topSuffix = entry.suffix
        updateParamsFromPath(currentPath)
    }

    /// "Throw redirect" — the canonical native equivalent of the
    /// web router's `throw redirect("/login")` pattern. A beforeEach
    /// guard that wants to redirect (vs just block) calls
    /// `router.redirect("/login")` then returns `false`:
    ///
    ///     router.beforeEachGuards.append { path in
    ///         if !isAuthed() && path != "/login" {
    ///             router.redirect("/login")
    ///             return false  // block the current navigation
    ///         }
    ///         return true
    ///     }
    ///
    /// Implementation is a thin wrapper around `replace` — the
    /// `_inGuard` flag breaks the recursion so the inner replace
    /// doesn't re-run the guard chain (which would infinite-loop
    /// or block the redirect itself).
    public func redirect(_ path: String) {
        // Delegate to replace. When called from inside a guard,
        // `_inGuard` is true → the inner replace skips its own
        // guard chain. When called from outside (e.g. an event
        // handler that wants to "redirect" with no back-stack
        // entry), behaves identically to `replace`.
        self.replace(path)
    }

    /// Pop the top-of-stack path. Matches `router.back()` on the web
    /// side. No-op when there is no page to go to (`canGoBack`): the stack is
    /// empty, or only a root page the guards refuse is left under it.
    ///
    /// Phase A4: also recomputes `params` from the newly-exposed
    /// top-of-stack path, so views observing `params` after a `back()`
    /// see the previous route's values (not stale params from the
    /// popped route). When the stack becomes empty, `currentPath`
    /// falls back to `"/"` and the resolver runs against that.
    ///
    /// Phase B8: pushes the popped path onto `_forwardStack` so a
    /// later `forward()` can re-navigate to it. Browser-equivalent
    /// undo/redo semantic.
    public func back() {
        guard canGoBack else { return }
        let poppedSuffix = topSuffix
        let popped = self.path.removeLast()
        _forwardStack.append(Self.joinEntry(popped, poppedSuffix))
        updateParamsFromPath(currentPath)
    }

    /// Phase B8 — re-navigate forward through the undo stack. Pops
    /// the most-recent entry from `_forwardStack` and pushes it back
    /// onto `path`. No-op when the forward stack is empty (after a
    /// fresh push/replace that cleared it, or before any back()).
    ///
    /// Skips the beforeEach/afterEach + per-route beforeEnter gates
    /// (forward is replay of an already-allowed navigation; running
    /// the gates again would be the wrong contract — the user
    /// already authorized that destination). Still re-resolves params
    /// from the newly-visible path so views observing `params` see
    /// the right slot for the restored route (A4 contract).
    ///
    /// API parity with `@pyreon/router`'s `forward()`. Atypical UX on
    /// iOS (NavigationStack has no native forward affordance), but
    /// the model contract matters for cross-platform code that wants
    /// to wire its own "forward" button or programmatic redo.
    public func forward() {
        guard !_forwardStack.isEmpty else { return }
        commitPush(_forwardStack.removeLast())
    }

    /// Store a route's loaded data under its path. Called by the loader
    /// harness the compiler emits; idempotent overwrite. Mutating `loaderData`
    /// triggers SwiftUI observation so views reading `useLoaderData()`
    /// re-render when the data arrives.
    ///
    /// Round-1 audit fix: applies an LRU bound (cap = `Self.MAX_LOADER_ENTRIES`,
    /// matches the web router's prefetch-cache convention) to prevent
    /// unbounded growth across many navigations. Pre-fix this dictionary
    /// grew monotonically — every visited path retained its loader payload
    /// forever, anti-pattern Class C (unbounded cache).
    ///
    /// Update semantics: re-storing an existing key NEVER evicts (it's an
    /// in-place value swap, not a fresh insertion). Eviction only fires
    /// when adding a NEW key would exceed the cap — the oldest entry
    /// (Swift dictionaries preserve insertion order since Swift 5) is
    /// dropped.
    public func setLoaderData(_ path: String, _ value: Any) {
        // Keyed by the ROUTE, query excluded — the web's default loader key.
        // A url-state write is a query-only navigation; keying by the full
        // URL hid the route's content and re-ran its loader on every write.
        let path = Self.loaderKey(path)
        if loaderData[path] == nil {
            // NEW key: cap-evict the oldest insertion first, then track
            // this path as the newest.
            if loaderData.count >= Self.MAX_LOADER_ENTRIES, !loaderDataOrder.isEmpty {
                let oldest = loaderDataOrder.removeFirst()
                loaderData.removeValue(forKey: oldest)
            }
            loaderDataOrder.append(path)
        }
        // Existing keys: pure in-place swap. The order tracker is not
        // touched — re-storing doesn't reset recency, matching the
        // "overwrite doesn't evict" Kotlin contract one-for-one.
        loaderData[path] = value
    }

    /// LRU bound for `loaderData`. 50 mirrors the web router's
    /// prefetch-cache cap — empirically large enough for normal app
    /// navigation patterns (tab-bar apps, deep flows) without retaining
    /// hundreds of stale payloads.
    static let MAX_LOADER_ENTRIES: Int = 50

    /// The `loaderData` key for a URL: its route part, query and fragment
    /// dropped (`/search?q=cat` → `/search`).
    public static func loaderKey(_ url: String) -> String {
        splitPathAndQuery(url).path
    }

    /// The visible route's loaded data, read under its `loaderKey`.
    public func loaderData(for url: String) -> Any? {
        loaderData[Self.loaderKey(url)]
    }

    /// Clear the entire path stack — navigates back to the root view.
    /// Matches the web-side pattern of calling `router.replace('/')`
    /// for "logout / forget everything".
    ///
    /// Phase B8: also clears the forward history. `reset()` is a
    /// "blow-away" operation; redoing forward into a stale branch
    /// after reset would be surprising.
    public func reset() {
        self.path.removeAll()
        topSuffix = ""
        _forwardStack.removeAll()
        updateParamsFromPath(currentPath)
        admittedRoots.remove(rootKey)
        settleRoot()
    }

    /// Phase C5.2 — match an incoming path against a pattern, extracting
    /// named params. Returns the params dict on match, nil on miss.
    ///
    /// Mirrors `@pyreon/router`'s `match.ts` algorithm for `:name`
    /// segments. The compiler emits calls to this helper from inside
    /// the `.navigationDestination(for:)` block when a route's path
    /// contains a `:param` segment.
    ///
    /// Examples:
    ///   matchPath("/users/123", "/users/:id")     → ["id": "123"]
    ///   matchPath("/posts/abc/edit", "/posts/:slug/edit") → ["slug": "abc"]
    ///   matchPath("/users/123", "/posts/:id")     → nil
    ///   matchPath("/blog/2026/may", "/blog/:rest*") → ["rest": "2026/may"]
    ///   matchPath("/about/", "/about")            → [:]  (trailing slash ignored)
    ///
    /// Semantics (mirrors `@pyreon/router`'s `match.ts`):
    ///   - empty segments are filtered, so leading / trailing slashes are
    ///     tolerated (`/about/` matches `/about`; `/` matches `/`)
    ///   - `:name` captures one segment
    ///   - `:name*` (splat / catch-all) captures the remaining path tail
    ///     joined by "/"; it must be the last pattern segment and matches
    ///     one-or-more trailing segments (web parity: `pathLen >= segCount`)
    ///   - `:name?` (optional) — a TRAILING optional segment may be omitted
    ///     by the path (`/users/:id?` matches both `/users` and `/users/7`)
    ///   - non-splat / non-optional patterns require an exact segment count
    public static func matchPath(_ path: String, _ pattern: String) -> [String: String]? {
        let pathParts = Self.segments(path)
        let patternParts = pattern.split(separator: "/").map(String.init)
        var params: [String: String] = [:]
        for (i, patternSeg) in patternParts.enumerated() {
            // Splat / catch-all `:name*` — captures the remaining tail.
            if patternSeg.hasPrefix(":") && patternSeg.hasSuffix("*") {
                let name = String(patternSeg.dropFirst().dropLast())
                // One-or-more: the splat position must have a segment.
                guard i < pathParts.count else { return nil }
                params[name] = pathParts[i...].joined(separator: "/")
                return params
            }
            let isOptional = patternSeg.hasPrefix(":") && patternSeg.hasSuffix("?")
            // Path exhausted at this index — OK only if the segment is
            // optional (and, by extension, every remaining one is too, since
            // they all hit this same exhausted branch).
            guard i < pathParts.count else {
                if isOptional { continue }
                return nil
            }
            let pathSeg = pathParts[i]
            if patternSeg.hasPrefix(":") {
                let name = isOptional
                    ? String(patternSeg.dropFirst().dropLast())
                    : String(patternSeg.dropFirst())
                params[name] = pathSeg
            } else if pathSeg != patternSeg {
                return nil
            }
        }
        // No splat consumed the tail. The path may be SHORTER than the
        // pattern only when the missing tail was all optional (handled by the
        // exhausted-branch `continue` above); it must never be LONGER.
        guard pathParts.count <= patternParts.count else { return nil }
        return params
    }

    // ─── Search parameters ──────────────────────────────────────────────

    /// The path a page is chosen by and a guard judges: the URL without its
    /// `?query` and `#fragment`, and without empty segments, so `/admin`,
    /// `/admin/`, `//admin` and `/admin?x=1` are the one path `/admin`.
    /// Percent escapes stay as they are, as in `matchPath`.
    public static func canonicalPath(_ url: String) -> String {
        "/" + segments(url).joined(separator: "/")
    }

    /// The path segments of a URL, which `matchPath`, `canonicalPath` and the
    /// tab lookup share: query and fragment dropped, empty segments skipped
    /// (the web router's `.split('/').filter(Boolean)`).
    static func segments(_ url: String) -> [String] {
        splitEntry(url).route.split(separator: "/").map(String.init)
    }

    /// Split a committed path into its path and raw query, dropping any
    /// `#fragment`. Pure and static so `matchPath` (also static) can use it.
    public static func splitPathAndQuery(_ full: String) -> (path: String, query: String) {
        // The fragment goes first: `/a?b=1#frag` must not leave `1#frag`.
        let noFragment = full.split(separator: "#", maxSplits: 1).first.map(String.init) ?? full
        guard let q = noFragment.firstIndex(of: "?") else { return (noFragment, "") }
        return (String(noFragment[noFragment.startIndex..<q]),
                String(noFragment[noFragment.index(after: q)...]))
    }

    /// Parse `a=1&b=two&flag` into a dictionary. A bare key maps to "",
    /// matching `URLSearchParams`; a repeated key keeps the FIRST value, which
    /// is what the web `get()` returns (and what the web router's `query`
    /// holds). A pair with an empty key (`=x`) is skipped.
    public static func parseQuery(_ raw: String) -> [String: String] {
        var out: [String: String] = [:]
        for pair in raw.split(separator: "&") where !pair.isEmpty {
            let parts = pair.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false).map(String.init)
            guard let key = parts.first, !key.isEmpty else { continue }
            let value = parts.count > 1 ? parts[1] : ""
            let name = Self.percentDecode(key)
            if out[name] == nil { out[name] = Self.percentDecode(value) }
        }
        return out
    }

    /// Serialize back to `a=1&b=two`, sorted so the emitted URL is stable
    /// (an unstable order would churn history entries on every write).
    public static func serializeQuery(_ q: [String: String]) -> String {
        q.keys.sorted()
            .map { "\(Self.percentEncode($0))=\(Self.percentEncode(q[$0] ?? ""))" }
            .joined(separator: "&")
    }

    /// As `URLSearchParams` reads it: `+` is a space, and escapes are the bytes
    /// of UTF-8 text. A `%` without two hex digits stays as it is, and bytes
    /// that are not UTF-8 become U+FFFD. `removingPercentEncoding` alone gives
    /// up on the whole text then.
    private static func percentDecode(_ s: String) -> String {
        let withSpaces = s.replacingOccurrences(of: "+", with: " ")
        if let text = withSpaces.removingPercentEncoding { return text }
        let raw = Array(withSpaces.utf8)
        var out: [UInt8] = []
        var i = 0
        while i < raw.count {
            if raw[i] == UInt8(ascii: "%"), i + 2 < raw.count,
               let high = Character(UnicodeScalar(raw[i + 1])).hexDigitValue,
               let low = Character(UnicodeScalar(raw[i + 2])).hexDigitValue {
                out.append(UInt8(high * 16 + low))
                i += 3
            } else {
                out.append(raw[i])
                i += 1
            }
        }
        return String(decoding: out, as: UTF8.self)
    }

    private static func percentEncode(_ s: String) -> String {
        var allowed = CharacterSet.alphanumerics
        allowed.insert(charactersIn: "-._~")
        return s.addingPercentEncoding(withAllowedCharacters: allowed) ?? s
    }

    /// Set (or remove, with `nil`) one search parameter and rewrite the
    /// committed URL in place. `replace` semantics, not `push`: changing a
    /// filter should not add a back-stack entry per keystroke, which mirrors
    /// `useUrlState`'s default on the web.
    ///
    /// Only the visible entry's QUERY changes — never the `path` element, which
    /// is the screen's identity: rewriting it made SwiftUI rebuild the screen
    /// and drop its `@State` on every url-state write. On the root view (empty
    /// stack) the root entry's query is updated, so `currentPath` reflects it.
    public func setQueryParam(_ key: String, _ value: String?) {
        var next = query
        if let value { next[key] = value } else { next.removeValue(forKey: key) }
        guard next != query else { return }
        query = next
        // The fragment stays with the entry.
        let serialized = Self.serializeQuery(next)
        topSuffix = (serialized.isEmpty ? "" : "?\(serialized)") + Self.fragmentOf(topSuffix)
    }

}
