---
'@pyreon/primitives': minor
'@pyreon/hooks': minor
'@pyreon/native-cli': patch
---

An app that imports only `@pyreon/primitives` now builds `<WebView>`, `<Video>` and `<Audio>` on iOS and Android. Those primitives lower to `PyreonWebView`, `PyreonVideoPlayer` and `PyreonAudioPlayer`, which used to ship in `@pyreon/hooks`, a package such an app does not install, so the build failed with "cannot find 'PyreonWebView' in scope".

`@pyreon/primitives` now ships those hosts itself, and each one is compiled only into an app that uses it: `native/swift-webview` and `native/kotlin-webview-host` for `<WebView>` (and the Flow, Code and RichText web views), `native/swift-audio` and `native/kotlin-audio` for `<Audio>`, `native/swift-video` and `native/kotlin-video` for `<Video>`. The `androidx.webkit` document-start opt-in moved with them. An app that renders only text and layout compiles exactly the same Swift and Kotlin files as before. `@pyreon/primitives` does not depend on `@pyreon/hooks`, so a primitives app does not compile the hooks native code (Bluetooth, location, purchases and the rest) either.

**Breaking: `@pyreon/hooks` no longer ships these sources.** Migration:

- An app that wires native sources BY PATH (an Xcode `project.yml` source list or a Gradle `srcDir` list, as the native examples in this repo do) must add the new `@pyreon/primitives` dirs for what it uses: `native/swift-webview` + `native/kotlin-webview-host` + `native/kotlin-webview` for `<WebView>` (and Flow, Code and RichText web views), `native/swift-audio` + `native/kotlin-audio` for `<Audio>`, `native/swift-video` + `native/kotlin-video` for `<Video>`. Drop `@pyreon/hooks/native/kotlin-webview`, which no longer exists. Without this the build fails with "cannot find 'PyreonWebView' in scope" (Swift) or "unresolved reference 'PyreonWebView'" (Kotlin).
- Upgrade `@pyreon/hooks`, `@pyreon/primitives` and `@pyreon/native-cli` together. The Swift hosts are wired through the new `swiftOptIn`, which an older `pyreon-native` does not read, and an older `@pyreon/primitives` ships no hosts at all.
- An app built with `pyreon-native wire` (the `create-multiplatform` scaffold) needs no change beyond the upgrade. An app that added `@pyreon/hooks` only to make a WebView, Video or Audio build can remove it.
- The Swift and Kotlin type names (`PyreonWebView`, `PyreonVideoPlayer`, `PyreonAudioPlayer`, the `com.pyreon.runtime` package) are unchanged; only the package and directory that ship them moved.

`@pyreon/native-cli`: a package can declare use-gated Swift with `pyreon.native.swiftOptIn` (`{ dir, whenUses, module? }`), the Swift counterpart of `kotlinOptIn`. `pyreon-native wire` and `pyreon-native check --typecheck` include such a dir only when the app source uses one of its `whenUses` names, and `check --typecheck` now resolves co-located Swift through the same walk as `wire`, so it also finds sources that a dependency brings.
