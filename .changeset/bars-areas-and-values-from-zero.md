---
"@pyreon/charts": minor
"@pyreon/native-runtime-swift": patch
"@pyreon/native-runtime-kotlin": patch
---

Bars and areas start at zero, and `showValues` prints each value at the free end of its bar, on the web, iOS and Android.

- A bar chart with only negative values is no longer upside down. Each bar hangs from zero and is as long as its value. On an axis that you set by hand and that ends below zero, the bars hang from its upper end.
- An `<Area>` is filled between its line and zero, and no longer down to the lowest value of the axis. This moves every area on an axis with negative values.
- The value of a horizontal grouped bar stands past the end of its bar, and no longer on the bar before it. A gap in the data no longer prints "0".
- Grouped bars, stacked bars and stacked areas print their values on a log, `sqrt()` or `symlog()` axis. They printed the place on the axis, for example "2" for 1,000 on a log axis that begins at 10.
- On a reversed axis the value of a bar stands at the free end of the bar, and no longer at the zero line.

Upgrade: nothing to change in your code. If you compare images of charts, take new ones of areas with negative values, of bars with only negative values, and of bars with `showValues`.
