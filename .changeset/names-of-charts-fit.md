---
"@pyreon/charts": minor
"@pyreon/native-compiler": patch
"@pyreon/native-runtime-swift": patch
"@pyreon/native-runtime-kotlin": patch
---

The names in a chart are no longer cut at its edge or drawn on top of each other, on the web, iOS and Android.

- Graph: with `showLabels: true` the name of a node stands on its right, and on its left where the right side has no room for it.
- Map: the names of points (`overlayOptions={{ showLabels: true }}`) do the same.
- Heatmap: column names that are wider than their columns slant by 45 degrees, and names that still have too little room are left out, as on the axis of a `<Chart>`.
- Slanted names, in every chart with an axis of names and in a heatmap: a name near the left edge keeps its beginning. The plot begins further to the right when a name needs that room, by half of its width at most. Charts in which no name was cut do not move.

Upgrade: nothing to change in your code. If you compare images of charts, take new ones of heatmaps, of charts with slanted names, and of graphs and maps with names.
