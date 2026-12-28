---
"@pyreon/charts": patch
"@pyreon/native-runtime-swift": patch
"@pyreon/native-runtime-kotlin": patch
---

`<GraphChart graph={{ showLabels: true }}>` and `graphToSvg` no longer cut the names of nodes near the right edge, on the web, iOS and Android. A name stands on the right of its node, and on the left where the right side has no room for it. A name that fits on neither side goes to the side with more room.

Upgrade: none.
