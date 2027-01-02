import SwiftUI

/// A page of a navigation stack. SwiftUI keeps a page that another one covers, where the web and Android have let go of it:
/// what belongs to the page asks `isOnTop`, and gives the same answer on all three.
@available(iOS 17.0, macOS 14.0, *)
public final class PyreonPage {
    private var stack: () -> [String] = { [] }
    /// How long the stack is while this page is on top of it.
    private var depth: Int?

    public init() {}

    /// Whether no other page of its stack covers it. A sheet over the page, or another tab, changes nothing.
    public var isOnTop: Bool { depth.map { $0 == stack().count } ?? true }

    /// `path` is the entry of the stack that shows this page, `nil` for the page the stack stands on.
    public func appears(as path: String?, in stack: @escaping () -> [String]) {
        self.stack = stack
        guard depth == nil else { return }
        let now = stack()
        depth = path.map { (now.lastIndex(of: $0) ?? now.count - 1) + 1 } ?? 0
    }
}

@available(iOS 17.0, macOS 14.0, *)
private struct PyreonPageKey: EnvironmentKey {
    static let defaultValue: PyreonPage? = nil
}

@available(iOS 17.0, macOS 14.0, *)
extension EnvironmentValues {
    /// The page that shows this view. `nil` in an app without a router.
    public var pyreonPage: PyreonPage? {
        get { self[PyreonPageKey.self] }
        set { self[PyreonPageKey.self] = newValue }
    }
}

@available(iOS 17.0, macOS 14.0, *)
private struct PyreonPageMark: ViewModifier {
    let path: String?
    let stack: () -> [String]
    @State private var page = PyreonPage()

    func body(content: Content) -> some View {
        content
            .environment(\.pyreonPage, page)
            .onAppear { page.appears(as: path, in: stack) }
    }
}

@available(iOS 17.0, macOS 14.0, *)
extension View {
    /// Marks a page of the router: what is in it can ask whether another page covers it.
    public func pyreonPage(_ path: String? = nil, in stack: @escaping () -> [String]) -> some View {
        modifier(PyreonPageMark(path: path, stack: stack))
    }
}
