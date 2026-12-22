---
'@pyreon/runtime-dom': patch
'@pyreon/reactivity': patch
---

A condition inside another condition keeps updating. In `{user() ? <p>{user().admin ? <A /> : <B />}</p> : null}`, once `user` was replaced by another user, the inner condition no longer followed its signal and the page kept showing the old branch, with no error (0.57.0 to 0.59.0; `&&` was affected too). An `effect()` or `onCleanup()` registered in a ref inside a condition now also lives exactly as long as the element.
