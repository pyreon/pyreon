// PyreonLinking — the SwiftUI side of Pyreon's external-URL service
// (M3.2b). Mirrors the core `@pyreon/hooks` `useLinking` shape and the
// Kotlin `PyreonLinking` one-for-one.
//
// Surface:
//
//     linking.openUrl("https://pyreon.dev")   // hand the URL to the OS
//
// `UIApplication.shared.open(_:)` asks the system to open the URL in the
// app registered for its scheme (Safari for http/https), backgrounding the
// current app. No presenting view controller and no permission needed —
// simpler than PyreonShare's UIActivityViewController.
//
// The schemes are the web hook's (`useLinking.ts`): http, https, mailto,
// tel and sms. One shared source opens the same URLs on every platform.
//
// UIKit-only: the SPM package targets iOS 17 AND macOS 14, so the UIKit
// call is guarded (`#if canImport(UIKit)`); macOS/Linux builds compile to a
// no-op (matching how PyreonShare / PyreonClipboard branch). No third-party
// dependency.

import Foundation

#if canImport(UIKit)
import UIKit
#endif

/// External-URL opener — the SwiftUI half of `useLinking`.
public final class PyreonLinking {
    public init() {}

    /// The schemes `openUrl` opens. The same list as the web hook and the
    /// Kotlin `PyreonLinking` (locked by `linking-schemes-parity.test.ts`).
    static let schemes: Set<String> = ["http", "https", "mailto", "tel", "sms"]

    /// The URL `openUrl` hands to the system, or `nil` when its scheme is not
    /// one of `schemes`. Read as the web's URL parser reads it: surrounding
    /// spaces and control characters and any tab or newline are ignored, and
    /// the scheme's case does not matter. A URL without a scheme has no page
    /// to resolve against here, so it is not opened.
    static func openable(_ url: String) -> URL? {
        let ignored = CharacterSet(charactersIn: "\u{0}"..."\u{20}")
        let cleaned = String(url.trimmingCharacters(in: ignored).unicodeScalars.filter { !["\t", "\n", "\r"].contains($0) })
        guard let parsed = URL(string: cleaned), let scheme = parsed.scheme?.lowercased(), schemes.contains(scheme) else { return nil }
        return parsed
    }

    /// Open an http, https, mailto, tel or sms `url` in the platform browser / the
    /// app registered for its scheme. Any other URL is not opened.
    public func openUrl(_ url: String) {
        guard let target = Self.openable(url) else {
            #if DEBUG
            print("[Pyreon] useLinking: this URL was not opened. Pass an http, https, mailto, tel or sms URL.")
            #endif
            return
        }
        #if canImport(UIKit)
        UIApplication.shared.open(target, options: [:], completionHandler: nil)
        #else
        _ = target
        #endif
    }
}
