---
'@pyreon/preact-compat': minor
---

`useErrorBoundary()` works as in Preact: it returns `[error, resetError]`, calls its optional callback once per error, and takes what a component below throws in a render, an effect or a cleanup.

The callback's return value has no meaning any more. If you returned `true` to mark an error as handled, remove it.

When an effect cleanup throws, the other cleanups of the component still run.
