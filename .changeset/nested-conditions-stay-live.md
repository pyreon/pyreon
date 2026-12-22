---
'@pyreon/runtime-dom': patch
'@pyreon/reactivity': patch
---

A condition inside another condition keeps updating. In `{user() ? <p>{user().admin ? <A /> : <B />}</p> : null}`, once `user` was replaced by another user, the inner condition no longer followed its signal and the page kept showing the old branch, with no error (0.57.0 to 0.59.0; `&&` was affected too). An `onCleanup()` registered in a ref inside a condition no longer runs while its element is still on the page.

Unmounting the page in the middle of a condition's change (from a cleanup, a ref or `onUnmount`) runs each `onUnmount` once and leaves nothing mounted.

A cleanup that disposes its own effect runs once; it used to call itself until the stack overflowed. A cleanup that writes a signal its own effect reads no longer runs the disposed effect again.
