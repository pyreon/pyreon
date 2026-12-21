---
'@pyreon/primitives': patch
'@pyreon/hooks': patch
'@pyreon/native-cli': patch
---

An app that imports only `@pyreon/primitives` now builds `<WebView>`, `<Video>` and `<Audio>` on iOS and Android. Those primitives lower to `PyreonWebView`, `PyreonVideoPlayer` and `PyreonAudioPlayer`, which used to ship in `@pyreon/hooks`, a package such an app does not install, so the build failed with "cannot find 'PyreonWebView' in scope".

`@pyreon/primitives` now ships those hosts itself, and each one is compiled only into an app that uses it: `native/swift-webview` and `native/kotlin-webview-host` for `<WebView>` (and the Flow, Code and RichText web views), `native/swift-audio` and `native/kotlin-audio` for `<Audio>`, `native/swift-video` and `native/kotlin-video` for `<Video>`. The `androidx.webkit` document-start opt-in moved with them. An app that renders only text and layout compiles exactly the same Swift and Kotlin files as before. `@pyreon/primitives` does not depend on `@pyreon/hooks`, so a primitives app does not compile the hooks native code (Bluetooth, location, purchases and the rest) either.

`@pyreon/hooks` no longer ships these sources. An app that added `@pyreon/hooks` only to make a WebView, Video or Audio build can remove it. An app that wires native sources by hand (an Xcode `project.yml` or a Gradle `srcDir` list rather than `pyreon-native wire`) must point at the new `@pyreon/primitives/native/*` dirs.

`@pyreon/native-cli`: a package can declare use-gated Swift with `pyreon.native.swiftOptIn` (`{ dir, whenUses, module? }`), the Swift counterpart of `kotlinOptIn`. `pyreon-native wire` and `pyreon-native check --typecheck` include such a dir only when the app source uses one of its `whenUses` names, and `check --typecheck` now resolves co-located Swift through the same walk as `wire`, so it also finds sources that a dependency brings.
