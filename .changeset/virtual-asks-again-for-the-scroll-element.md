---
"@pyreon/virtual": patch
---

`useVirtualizer` asks again for a scroll element that is missing when the list mounts, for 60 frames (about a second). When the element comes in that time, the list shows its rows, also when a plain variable holds it and not a signal, and nothing is reported. The warning that a list shows no rows now comes only for a scroll element that has not come by then.

Upgrade: none
