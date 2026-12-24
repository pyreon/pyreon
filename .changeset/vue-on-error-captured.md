---
'@pyreon/vue-compat': minor
'@pyreon/core': patch
---

- `onErrorCaptured()` is called: for an error in the setup, render function, lifecycle hooks, watchers and event handlers of a component below, and for an async component that does not load. The nearest component is asked first, `false` stops the error, and a component whose error was stopped shows nothing until its next render succeeds. It was stored and never called.
- An error in an update of a component reaches the `<ErrorBoundary>` around it. It was only logged, and the old content stayed.
