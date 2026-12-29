---
"@pyreon/flow": patch
---

Each `<Background>` paints its own pattern. Two flows on one page, or two backgrounds in one flow, with the same `variant` were all painted with the gap, size and color of the first one.

Upgrade: manual — only if a style of yours selects the pattern by its id (`#flow-bg-dots`). The id is now a different one for each background: set `gap`, `size` and `color`, or the variable `--pyreon-flow-bg-pattern`, instead.
