---
'@pyreon/runtime-server': patch
---

A streamed page hands over the closing comment of a `<For>` list in one piece, so a `redirect()` in a component after a long list takes effect.
