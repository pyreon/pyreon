---
"@pyreon/charts": patch
"@pyreon/native-runtime-swift": patch
"@pyreon/native-runtime-kotlin": patch
---

`showValues` on grouped bars, on the web, iOS and Android: in a horizontal chart a value stands past the end of its bar, as in a chart with plain bars. It stood above the middle of the bar, where it lay on the bar before it. A gap in the data no longer prints "0".

On a log, `sqrt()` or `symlog()` axis, grouped bars, stacked bars and stacked areas print their values. They printed the place on the axis, for example "2" for 1,000 on a log axis that begins at 10.

On a reversed axis the value of a bar stands at the free end of the bar. It stood at the zero line, at the other end.

Upgrade: none.
