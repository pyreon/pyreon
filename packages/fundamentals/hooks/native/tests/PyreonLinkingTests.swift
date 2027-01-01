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
        // The `schemes` option: "url|the schemes the call names|what happens". The same rows as the web hook's test and
        // PyreonLinkingTest.kt (`linking-schemes-parity.test.ts` compares them).
        let schemeRows = [
            "myapp://orders/42|myapp|opened",
            "MyApp://orders/42|myapp|opened",
            "myapp://orders/42|MYAPP|opened",
            "myapp://orders/42|other,myapp|opened",
            "https://pyreon.dev|myapp|opened",
            "myapp://orders/42||refused",
            "myapp://orders/42|other|refused",
            "myapp://orders/42|myapp:|refused",
            "javascript:void(0)|javascript|refused",
            " JavaScript:void(0)|JavaScript|refused",
            "data:text/html,x|data|refused",
            "file:///x|file|refused",
            "content://x/y|content|refused",
            "intent:#Intent;end|intent|refused",
        ]
        for row in schemeRows {
            let parts = row.split(separator: "|", omittingEmptySubsequences: false).map(String.init)
            let schemes = parts[1].split(separator: ",").map(String.init)
            expect((PyreonLinking.openable(parts[0], schemes) != nil) == (parts[2] == "opened"), row)
        }
        // The option left out, and given as nothing: the default schemes.
        expect(PyreonOpenUrlOptions().schemes == nil, "no schemes by default")
        expect(PyreonLinking.openable("https://pyreon.dev", nil) != nil, "nothing given opens the default schemes")
        // The system gets the address as it was given.
        expect(PyreonLinking.openable("MyApp://orders/42", ["myapp"])?.absoluteString == "MyApp://orders/42", "the address is kept")
        // Both forms the compiler emits.
        PyreonLinking().openUrl("javascript:void(0)")
        PyreonLinking().openUrl("javascript:void(0)", PyreonOpenUrlOptions(schemes: ["javascript"]))
        print("[PyreonLinkingTests] all assertions passed")
    }
}
