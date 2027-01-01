---
"@pyreon/runtime-dom": minor
---

`_selectWait` and `_bindSpread` are gone. The compiler has not written them since 0.60: it writes `trackSelectOptions` and `_liveSpread`. An app builds its own code again with every update, so only a library that publishes compiled code from before 0.60 has to do something.

Upgrade: manual — build your library again with 0.60 or newer.
