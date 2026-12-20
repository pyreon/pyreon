---
'@pyreon/primitives': patch
'@pyreon/native-cli': patch
---

An app that imports only `@pyreon/primitives` now builds `<WebView>`, `<Video>` and `<Audio>` on iOS and Android without adding `@pyreon/hooks` by hand. Those primitives lower to `PyreonWebView`, `PyreonVideoPlayer` and `PyreonAudioPlayer`, which ship in `@pyreon/hooks`; `@pyreon/primitives` now depends on it, so the install brings the sources and `pyreon-native wire` finds them. Before, the build failed with "cannot find 'PyreonWebView' in scope", and an app that declared `@pyreon/hooks` to fix it was told by `pyreon doctor` that the dependency was unused. Such an app can now remove it.

`pyreon-native check --typecheck` resolves the app's co-located Swift through the same walk as `wire`, so it also finds sources that a dependency brings.
