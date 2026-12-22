// PyreonLinking behaviour, run by the co-source verify gate against
// ../swift/PyreonLinking.swift.
//
// NOT @main: this directory's single @main (PyreonBluetoothTests) calls `runAll()`.
//
// The same table as PyreonLinkingTest.kt and the web hook's tests. That the
// system opens the URL is the device lane's (PyreonCounterUITests).

import Foundation

struct PyreonLinkingTests {
    static func expect(_ condition: Bool, _ message: String) {
        if !condition { fatalError("PyreonLinkingTests: \(message)") }
    }

    static func runAll() {
        let opened: [(String, String)] = [
            ("https://pyreon.dev", "https://pyreon.dev"),
            ("http://pyreon.dev/a?b=c#d", "http://pyreon.dev/a?b=c#d"),
            ("mailto:hi@pyreon.dev", "mailto:hi@pyreon.dev"),
            ("tel:+420123456789", "tel:+420123456789"),
            ("sms:+420123456789", "sms:+420123456789"),
            ("HTTPS://pyreon.dev/Path", "HTTPS://pyreon.dev/Path"),
            ("  https://pyreon.dev\n", "https://pyreon.dev"),
            ("ht\ntps://pyreon.dev", "https://pyreon.dev"),
        ]
        for (url, target) in opened {
            expect(PyreonLinking.openable(url)?.absoluteString == target, "\(url) opens \(target)")
        }
        let refused = ["", ":", "/docs", "pyreon.dev", "javascript:void(0)", " JavaScript:void(0)", "data:text/html,x", "file:///x", "intent:#Intent;end", "content://x/y", "myapp://home"]
        for url in refused {
            expect(PyreonLinking.openable(url) == nil, "\(url) is not opened")
        }
        print("[PyreonLinkingTests] all assertions passed")
    }
}
