---
"@pyreon/runtime-dom": minor
---

`_selectWait` and `_bindSpread` are gone. The compiler has not written them since 0.60: it writes `trackSelectOptions` and `_liveSpread`. An app builds its own code again with every update, so two cases are left: an app that calls `_selectWait()` itself, because it builds `<select>` with `h()` and no compiler, and a library that publishes compiled code from before 0.60.

Upgrade: manual — an app that calls `_selectWait()` itself writes `trackSelectOptions()`, which does the same. A library that was compiled before 0.60 is built again with 0.60 or newer.
