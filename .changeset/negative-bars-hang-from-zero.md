---
"@pyreon/charts": minor
"@pyreon/native-runtime-swift": patch
"@pyreon/native-runtime-kotlin": patch
---

A bar chart with only negative values is no longer upside down, on the web, iOS and Android. Plain and grouped bars stood on the lowest value of the axis, so the largest loss had no bar and the smallest one the longest. Now each bar hangs from zero and is as long as its value. On an axis that you set by hand and that ends below zero, the bars hang from its upper end.

An `<Area>` is filled between its line and zero in the same way, and no longer down to the lowest value of the axis. This moves every area on an axis with negative values.

Upgrade: nothing to change in your code. If you compare images of charts, take new ones of areas with negative values and of bars with only negative values.
