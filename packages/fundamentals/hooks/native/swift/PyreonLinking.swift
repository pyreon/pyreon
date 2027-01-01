// PyreonLinking — the SwiftUI side of Pyreon's external-URL service
// (M3.2b). Mirrors the core `@pyreon/hooks` `useLinking` shape and the
// Kotlin `PyreonLinking` one-for-one.
//
// Surface:
//
//     linking.openUrl("https://pyreon.dev")   // hand the URL to the OS
//     linking.openUrl("myapp://orders/42", PyreonOpenUrlOptions(schemes: ["myapp"]))
//
// `UIApplication.shared.open(_:)` asks the system to open the URL in the
// app registered for its scheme (Safari for http/https), backgrounding the
// current app. No presenting view controller and no permission needed —
// simpler than PyreonShare's UIActivityViewController.
//
// The schemes are the web hook's (`useLinking.ts`): http, https, mailto,
// tel and sms, and what a call names in `schemes`. One shared source opens the
// same URLs on every platform. `open(_:)` needs no entry in Info.plist
// (`LSApplicationQueriesSchemes` is for `canOpenURL`, which is not used here).
//
// UIKit-only: the SPM package targets iOS 17 AND macOS 14, so the UIKit
// call is guarded (`#if canImport(UIKit)`); macOS/Linux builds compile to a
// no-op (matching how PyreonShare / PyreonClipboard branch). No third-party
// dependency.

import Foundation

#if canImport(UIKit)
import UIKit
#endif

/// What one `openUrl` call allows besides the default schemes.
public struct PyreonOpenUrlOptions {
    /// Schemes without the colon (`["myapp"]`); the case does not matter.
    public let schemes: [String]?
    public init(schemes: [String]? = nil) {
        self.schemes = schemes
    }
}

/// External-URL opener — the SwiftUI half of `useLinking`.
public final class PyreonLinking {
    public init() {}

    /// The schemes `openUrl` opens without being told to. The same list as the web
    /// hook and the Kotlin `PyreonLinking` (locked by `linking-schemes-parity.test.ts`).
    static let schemes: Set<String> = ["http", "https", "mailto", "tel", "sms"]

    /// The schemes no call opens, also when it names them. The same list on every platform.
    static let refusedSchemes: Set<String> = ["javascript", "data", "file", "content", "intent"]

    /// The URL `openUrl` hands to the system, or `nil` when its scheme is neither
    /// one of `schemes` nor `allowed`. Read as the web's URL parser reads it: surrounding
    /// spaces and control characters and any tab or newline are ignored, and
    /// the scheme's case does not matter. A URL without a scheme has no page
    /// to resolve against here, so it is not opened.
    static func openable(_ url: String, _ allowed: [String]? = nil) -> URL? {
        let ignored = CharacterSet(charactersIn: "\u{0}"..."\u{20}")
        let cleaned = String(url.trimmingCharacters(in: ignored).unicodeScalars.filter { !["\t", "\n", "\r"].contains($0) })
        guard let parsed = URL(string: cleaned), let scheme = parsed.scheme?.lowercased(), !refusedSchemes.contains(scheme) else { return nil }
        return schemes.contains(scheme) || (allowed ?? []).contains { $0.lowercased() == scheme } ? parsed : nil
    }

    /// Open an http, https, mailto, tel or sms `url` in the platform browser / the
    /// app registered for its scheme. Any other URL is not opened.
    public func openUrl(_ url: String) {
        openUrl(url, PyreonOpenUrlOptions())
    }

    /// Open `url` as `openUrl(_:)` does, and also when its scheme is one `options` names.
    public func openUrl(_ url: String, _ options: PyreonOpenUrlOptions) {
        guard let target = Self.openable(url, options.schemes) else {
            #if DEBUG
            print("[Pyreon] useLinking: this URL was not opened. It opens http, https, mailto, tel and sms URLs, and a scheme the call names (`openUrl(url, { schemes: ['myapp'] })`), but never javascript, data, file, content or intent.")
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
