---
"@pyreon/charts": patch
"@pyreon/native-compiler": patch
"@pyreon/native-runtime-swift": patch
"@pyreon/native-runtime-kotlin": patch
---

The names of graph nodes and of points on a map no longer leave the chart on the right, on the web, iOS and Android.

- `<GraphChart graph={{ showLabels: true }}>` and `graphToSvg`: a name stands on the right of its node, and on the left where the right side has no room for it. A name that fits on neither side goes to the side with more room.
- `<MapChart points={…} overlayOptions={{ showLabels: true }}>` and `geoToSvg`: the names of points follow the same rule.

Upgrade: none.
