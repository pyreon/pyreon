---
"@pyreon/charts": minor
"@pyreon/native-compiler": patch
"@pyreon/native-runtime-swift": patch
"@pyreon/native-runtime-kotlin": patch
---

Long names in a chart no longer lie over each other, and no longer push the bars out of it, on the web, iOS and Android.

- Two long names beside each other slant (or are left out, with `xLabels="thin"`), also when the other names are short. They were drawn over one another.
- Names beside a `horizontal` chart take 40 percent of its width at most, and slanted names 40 percent of the height. A longer name ends in `...`. The tooltip and the table for screen readers keep the whole name.
- Names of a boxplot and of `candlestickToSvg` slant as in every other chart.
- The same holds for the rows and columns of a heatmap.
- Task names of a Gantt chart end in `...` before the bars; they ran over them.
- A shortened label of a pie is no longer cut through an emoji.

Upgrade: nothing to change in your code. If you compare images of charts, take new ones of charts with long names.
