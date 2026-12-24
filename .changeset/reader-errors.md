---
'@pyreon/reactivity': minor
'@pyreon/core': patch
'@pyreon/router': patch
'@pyreon/runtime-dom': minor
'@pyreon/testing': minor
'@pyreon/atlas': patch
---

An error in something that reads a signal no longer throws at the code that writes the signal. When a DOM binding, a `renderEffect()`, a `subscribe()` listener, a direct updater or the `equals` of a computed throws during an update, the error goes to the error handler, as an error in an `effect()` always did, and `count.set(1)` returns. Every other reader still updates. Before, the write threw the first such error, so a form reported a submit that had worked as failed, a stream ended, and a machine dropped its queued events, because a text on the page could not render.

Two things still throw at the writer: the code inside `batch()`, and an error handler that throws itself. The first run of a binding throws where it is mounted, as before.

In a browser, such an error is now reported with `reportError()` when no `setErrorHandler()` takes it, so `window.onerror`, error monitoring and test runners see it. That is new for an error in an `effect()`, which was only printed: your monitoring may show errors that were always there. With the setup file `@pyreon/testing/vitest`, such an error fails the test run in happy-dom too. A server and an old browser print, as before. `registerErrorHandler()` hears of these errors and does not take them, so `window.onerror` gets them as well. An error that ends a mount, with no boundary around it, is printed and given to `registerErrorHandler()`, as before.

A `redirect()` or `notFound()` that nothing takes is no error of the page: it is printed, as before, and never reported.

`bindRichTextToSignal`'s `onError` gets the errors of the conversion and the editor, no longer those of other readers of your signal.

Upgrade: manual — a `try`/`catch` around a write, and a test with `expect(() => count.set(1)).toThrow()`, no longer get the error of a reader. Use `setErrorHandler()` or `registerErrorHandler()`.
