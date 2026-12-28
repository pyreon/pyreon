---
"@pyreon/charts": minor
"@pyreon/native-compiler": patch
"@pyreon/native-runtime-swift": patch
"@pyreon/native-runtime-kotlin": patch
---

A slanted name near the left edge of a chart keeps its beginning, on the web, iOS and Android. "Customer retention" under the first bar of a chart 320 px wide was "er retention". Now the plot begins further to the right when a name needs that room, by as much as the name was cut and by half of its width at most. This holds for every chart with an axis of names and for `<HeatmapChart>`. Charts in which no name was cut do not move.

Upgrade: nothing to change in your code. If you compare images of charts, take new ones of those with slanted names.
