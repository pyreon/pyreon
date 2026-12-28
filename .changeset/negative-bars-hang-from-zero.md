---
"@pyreon/charts": patch
"@pyreon/native-runtime-swift": patch
"@pyreon/native-runtime-kotlin": patch
---

A bar chart with only negative values is no longer upside down, on the web, iOS and Android. Plain and grouped bars stood on the lowest value of the axis, so the largest loss had no bar and the smallest one the longest. Now each bar hangs from zero and is as long as its value. On an axis that you set by hand and that ends below zero, the bars hang from its upper end.

An `<Area>` with only negative values is filled from its line up to zero in the same way, and no longer down to the lowest value of the axis.

Charts with a positive value, and stacked bars, are the same as before.

Upgrade: none.
