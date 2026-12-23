---
'@pyreon/runtime-dom': patch
---

An async or `lazy()` component that is removed before the browser has hydrated it takes its content from the server with it. The content stayed on the page: next to the fallback when its request failed below an `<ErrorBoundary>`, or after a `<Show>` around it had closed.
