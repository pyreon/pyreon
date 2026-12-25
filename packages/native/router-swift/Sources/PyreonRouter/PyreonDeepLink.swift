// Inbound deep links — the path an app is OPENED at, and the paths it is sent
// to while already running.
//
// ## Why this exists
//
// `useLinking()` is OUTBOUND only (`openUrl`). Nothing carried a URL the other
// way, so an app could not be opened at a route — the capability every real
// app needs for universal links, notification taps and share targets. Both
// routers already accept an `initialPath`; the only missing piece was a
// channel from the platform's URL callback to the router. This is that
// channel, and it is deliberately runtime-only: no compiler change is needed
// because `PyreonRouter.init` consumes it through a default argument.
//
// ## Two arrival shapes, both handled
//
//   COLD  — the app is launched by the URL. The host forwards it before (or
//           around) the first router being constructed, so the value is held
//           as `pending` and the next router to initialise consumes it.
//   WARM  — the app is already running and is handed another URL. A router
//           exists, so the link is delivered straight to it.
//
// ## Listener lifecycle
//
// The router ON SCREEN owns inbound links: `RouterProvider` claims them for its
// router when it appears. Before any provider has, the newest live router does.
// A router registers on init and releases on deinit, by identity, so the
// registrations are exactly the live routers and cannot grow past them.
//
// Being the newest is not enough to own the links: SwiftUI may evaluate a view's
// `@State` initialiser again and discard the result, which builds a second
// router nobody sees, for as long as SwiftUI keeps the view's value.

import Foundation

/// Process-wide inbound deep-link channel.
///
/// Lock-protected rather than `@MainActor`: `PyreonRouter.init` is nonisolated
/// (it is called from a SwiftUI `@State` initialiser), so a main-actor store
/// cannot be read from its default argument — the compiler rejects it under
/// strict concurrency. In practice every producer and consumer runs on the
/// main thread anyway; the lock costs nothing uncontended and makes the type
/// honestly `Sendable` instead of relying on a convention the compiler cannot
/// see.
public enum PyreonDeepLink {
    private static let lock = NSLock()
    /// A link that arrived with no router listening — consumed by the next one
    /// to initialise. Only the most recent is kept: if two links arrive before
    /// any router exists, the app should open at the latest, exactly as it
    /// would if the second had arrived a moment later.
    nonisolated(unsafe) private static var pending: String?

    /// The live routers' listeners, oldest first. The last claimed one receives
    /// links, else the last one.
    nonisolated(unsafe) private static var listeners: [(token: UInt64, claimed: Bool, onLink: (String) -> Void)] = []

    /// Forward an inbound URL. The host calls this from `onOpenURL` /
    /// `application(_:open:options:)`.
    ///
    /// The route is the URL's path, with a custom scheme's HOST folded in as the
    /// first segment: `myapp://item/42` and `https://example.com/item/42` both
    /// route to `/item/42` (a web link's host is its domain, a custom scheme's is
    /// part of the route — see `pathFor`). A URL that yields nothing routes to `/`
    /// rather than being dropped — landing on the home screen is the correct
    /// degradation for a malformed link.
    public static func receive(_ url: URL) {
        receive(path: normalizedPath(from: url))
    }

    /// Path-level entry point (tests, and hosts that already resolved a path).
    public static func receive(path: String) {
        lock.lock()
        let live = (listeners.last { $0.claimed } ?? listeners.last)?.onLink
        if live == nil { pending = path }
        lock.unlock()
        // Deliver OUTSIDE the lock: the listener navigates, which can build a
        // view tree and re-enter this type. Holding the lock across it would
        // deadlock on the same thread.
        live?(path)
    }

    /// Consume a link that arrived before any router existed. Returns the path
    /// as a single-element stack, or empty — which is exactly the shape
    /// `PyreonRouter.init(initialPath:)` wants, so it can be a default
    /// argument.
    ///
    /// Consuming CLEARS it: a deep link opens the app once. Leaving it set
    /// would re-navigate every router built later in the session.
    public static func takePendingPath() -> [String] {
        lock.lock()
        defer { lock.unlock() }
        guard let path = pending else { return [] }
        pending = nil
        return [path]
    }

    /// Register the live router as the one that receives links. Returns a
    /// release handle, which the router calls on deinit; links then go to the
    /// router registered before it, when that one is still live.
    public static func setListener(_ onLink: @escaping (String) -> Void) -> () -> Void {
        let token = register(onLink)

        return { release(token) }
    }

    static func register(_ onLink: @escaping (String) -> Void) -> UInt64 {
        lock.lock()
        defer { lock.unlock() }
        listenerToken &+= 1
        listeners.append((listenerToken, false, onLink))
        return listenerToken
    }

    /// By IDENTITY, not by position: routers are released in any order.
    static func release(_ token: UInt64) {
        lock.lock()
        defer { lock.unlock() }
        listeners.removeAll { $0.token == token }
    }

    /// The router registered as `token` is on screen: it receives links now.
    static func claim(_ token: UInt64) {
        lock.lock()
        defer { lock.unlock() }
        guard let at = listeners.firstIndex(where: { $0.token == token }) else { return }
        var entry = listeners.remove(at: at)
        entry.claimed = true
        listeners.append(entry)
    }

    /// Identifies each registration, so a release removes its own and no other.
    private static var listenerToken: UInt64 = 0

    /// Test seam — clears the pending link and the listeners so one test's link cannot leak into the
    /// next.
    public static func reset() {
        lock.lock()
        pending = nil
        listeners = []
        lock.unlock()
    }

    /// The route path a URL denotes.
    static func normalizedPath(from url: URL) -> String {
        pathFor(
            scheme: url.scheme, host: url.host, path: url.path,
            query: URLComponents(url: url, resolvingAgainstBaseURL: false)?.percentEncodedQuery
        )
    }

    /// The rule, on plain strings so it is testable without constructing a `URL`.
    ///
    /// - A CUSTOM scheme (`myapp://item/42`) puts the first route segment in the
    ///   HOST position, so the route is `/` + host + path → `/item/42`. A host-only
    ///   link (`myapp://about`) is the same rule with an empty path → `/about`.
    ///   An empty host (`myapp:///item/42`) simply contributes nothing.
    /// - A WEB link (`https://example.com/users/42`) has the domain in the host
    ///   position; that identifies the app, not the destination, so only the path
    ///   is used → `/users/42`.
    ///
    /// The query travels with the path, still percent-encoded: the router parses
    /// `?…` into its search params, which is what `useUrlState` reads, so
    /// `myapp://search?q=cat` opens the page with `q` set, as the web link does.
    /// The fragment is dropped, and a URL that yields nothing routes to `/`.
    static func pathFor(scheme: String?, host: String?, path: String?, query: String? = nil) -> String {
        let lowered = scheme?.lowercased()
        let isWeb = lowered == "http" || lowered == "https"
        let head = (!isWeb && !(host ?? "").isEmpty) ? "/\(host!)" : ""
        let raw = path ?? ""
        let tail: String
        if raw.isEmpty || raw == "/" {
            tail = ""
        } else {
            tail = raw.hasPrefix("/") ? raw : "/\(raw)"
        }
        let full = head + tail
        let route = full.isEmpty ? "/" : full
        guard let query, !query.isEmpty else { return route }
        return "\(route)?\(query)"
    }
}
