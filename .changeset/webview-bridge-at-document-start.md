---
'@pyreon/hooks': patch
'@pyreon/primitives': patch
'@pyreon/create-multiplatform': patch
'@pyreon/mcp': patch
---

`<WebView>`: `window.pyreonPostMessage` now exists before the hosted page's first script, so a page that checks for it while it starts finds it on every load (#4958).

- Android defined it with `evaluateJavascript` from `onPageStarted`, which races the new document's scripts: some loads had no bridge at startup and the page's startup messages were lost. The host now registers it with androidx.webkit's `WebViewCompat.addDocumentStartJavaScript` before each load it starts, kept to the main frame of the load's origin as before. A message the page posts before the host has seen the page start is held and delivered once it has. Android apps need `implementation("androidx.webkit:webkit:1.18.0")` in `android/app/build.gradle.kts`; apps created by `create-multiplatform` from now on have it.
- The web host defined it on the iframe's `load` event, after every script of the page. An `html` page now gets it from a script at the start of its `srcdoc`.
- Where it can only appear after the page started (a web `src` page, an Android WebView without document-start scripts, the first page after a redirect to another origin), every host dispatches a `pyreonready` window event when it does. A page uses the bridge if it is a function and otherwise waits for that event. iOS, which always had the bridge at document start, dispatches it too.
- `connectWebHost().emit` (and the host-group calls) queue messages until the bridge exists (up to 256) and send them on `pyreonready`; the new `onReady(callback)` runs `callback` at that moment. `WEB_HOST_READY_EVENT` exports the event name.
