// The name of an element for a screen reader, when it can be missing: `aria-label={props.label}`.

import SwiftUI

extension View {
    /// The name that VoiceOver reads while there is one. Without it the element keeps the name it has by itself, as on the web.
    public func pyreonAccessibilityLabel<T>(_ label: T?) -> some View {
        pyreonName(label.map { "\($0)" })
    }

    /// A number reads `7`, not `7.0`.
    public func pyreonAccessibilityLabel(_ label: Double?) -> some View {
        pyreonName(label.map(pyreonNumberString))
    }

    // From iOS 18 on the label can be switched off. Before it, an element that gets a name, or loses it, is a new one to
    // SwiftUI, and state inside of it starts again.
    @ViewBuilder
    private func pyreonName(_ name: String?) -> some View {
        if #available(iOS 18.0, macOS 15.0, tvOS 18.0, watchOS 11.0, *) {
            accessibilityLabel(Text(verbatim: name ?? ""), isEnabled: name != nil)
        } else if let name {
            accessibilityLabel(Text(verbatim: name))
        } else {
            self
        }
    }
}
