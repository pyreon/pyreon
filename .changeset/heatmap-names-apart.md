---
"@pyreon/charts": patch
"@pyreon/native-runtime-swift": patch
"@pyreon/native-runtime-kotlin": patch
---

The names of a `<HeatmapChart>` and of `heatmapToSvg` no longer lie on top of each other, on the web, iOS and Android. Column names that are wider than their columns slant by 45 degrees, and where they still have too little room some are left out. This is what the names under a `<Chart>` do. The cells are a little lower then, to make room for the slant.

Upgrade: none.
