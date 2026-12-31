---
"@pyreon/charts": patch
---

A chart no longer stands still while its data changes in every frame, or while it is dragged and zoomed.

A new drawing glides from the one before. With a new drawing in every frame, each glide started again at its first step, so the chart did not move until the changes stopped, and then glided to the end. This was so in 0.62.0 for live data, for a map under the wheel or the mouse, and for a dragged plot.

What a finger, the mouse or the wheel moves is now shown at once, also in a chart that shares its zoom by a link. A change of data still glides, and it goes on when the next change comes before the end.

Upgrade: nothing to change in your code.
