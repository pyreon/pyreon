---
'@pyreon/hooks': patch
'@pyreon/primitives': patch
'@pyreon/native-cli': patch
'@pyreon/mcp': patch
---

`<WebView>`: `window.pyreonPostMessage` now exists before the hosted page's first script, so a page that checks for it while it starts finds it on every load (#4958).

- Android defined it with `evaluateJavascript` from `onPageStarted`, which races the new document's scripts: some loads had no bridge at startup and the page's startup messages were lost. The host now registers it with androidx.webkit's `WebViewCompat.addDocumentStartJavaScript` before each load it starts, kept to the main frame of the load's origin as before. A message the page posts before the host has seen the page start is held and delivered once it has; a message from a page the host has replaced (for example from its `pagehide` handler) is dropped.
- androidx.webkit is use-gated, so **an app that does not use `<WebView>` changes nothing and needs no new dependency**. For an app that does, `pyreon-native wire` adds the `native/kotlin-webview` sources, `androidx.webkit:webkit:1.18.0` and an R8 keep rule through `pyreon-native.dependencies` and `pyreon-native-rules.pro`. An app module from before `wire` wrote those files makes `wire` exit 2 with the exact lines to add (`implementation("androidx.webkit:webkit:1.18.0")` in `dependencies { }`, `proguardFile("pyreon-native-rules.pro")` in the release build type). An Android build without the artifact still works: the bridge is defined after the page started and announced with `pyreonready`.
- The web host defined it on the iframe's `load` event, after every script of the page. An `html` page now gets it from a script inserted at the start of its `srcdoc` (after the doctype), so the iframe's `srcdoc` attribute is no longer equal to the `html` prop. Under an app Content-Security-Policy without `'unsafe-inline'` that script is blocked like the page's own inline scripts; the bridge then arrives on load and is announced with `pyreonready`.
- Where it can only appear after the page started, every host dispatches a `pyreonready` window event when it does. A page uses the bridge if it is a function and otherwise waits for that event. iOS, which always had the bridge at document start, dispatches it too.
- `connectWebHost().emit` (and the host-group calls) queue messages until the bridge exists (the last 256) and send them in order on `pyreonready`, or, for a host from before that event, on the page's DOMContentLoaded / load or the next `emit`. The new `onReady(callback)` runs `callback` right after. `WEB_HOST_READY_EVENT` exports the event name.
