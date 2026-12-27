---
"@pyreon/virtual": patch
---

`useVirtualizer` asks again for a scroll element that is missing when the list mounts, for 60 frames (about a second). It is there a moment later when a parent's `ref` hands it over: the list then shows its rows, also when the `ref` writes a plain variable and not a signal, and nothing is reported. The warning that a list shows no rows now comes only for a scroll element that has not come by then.

Upgrade: none
