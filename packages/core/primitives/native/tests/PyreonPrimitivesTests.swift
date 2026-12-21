// The single entry point of this directory's Swift checks: the co-source verify gate compiles every
// `native/swift` file with every `native/tests` file into ONE program, which may have one `@main`.
// The suites it drives cover the runtime the canonical primitives lower to (`<WebView>`, `<Audio>`).

import Foundation

@main
struct PyreonPrimitivesTests {
    static func main() {
        if #available(iOS 17.0, macOS 14.0, *) {
            PyreonAudioPlayerTests.runAll()
        }
        PyreonWebViewTests.runAll()
        print("[PyreonPrimitivesTests] all assertions passed")
    }
}
