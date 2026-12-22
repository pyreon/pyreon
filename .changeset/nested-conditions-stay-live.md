---
'@pyreon/runtime-dom': patch
'@pyreon/reactivity': patch
---

A condition inside another condition keeps updating. In `{user() ? <p>{user().admin ? <A /> : <B />}</p> : null}`, once `user` was replaced by another user, the inner condition no longer followed its signal and the page kept showing the old branch, with no error (0.57.0 to 0.59.0; `&&` was affected too). An `onCleanup()` registered in a ref inside a condition no longer runs while its element is still on the page.

A cleanup that disposes its own effect (for example one that unmounts the app) runs once. It used to call itself until the stack overflowed.
