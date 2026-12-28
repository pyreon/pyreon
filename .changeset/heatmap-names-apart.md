---
"@pyreon/charts": patch
"@pyreon/native-compiler": patch
"@pyreon/native-runtime-swift": patch
"@pyreon/native-runtime-kotlin": patch
---

The names of a `<HeatmapChart>` and of `heatmapToSvg` no longer lie on top of each other, on the web, iOS and Android. Column names that are wider than their columns slant by 45 degrees, and where they still have too little room some are left out. Row names that have no line of their own are left out in the same way. This is what the names of a `<Chart>` do. The cells are a little lower when names slant, to make room for them.

Upgrade: none.
