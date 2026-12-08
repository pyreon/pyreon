---
'@pyreon/format': patch
'@pyreon/time': patch
---

A relative time under a second keeps its direction. `formatRelativeTo` (and `relativeFormatter`, `createFormatter().relativeTo`, `useRelativeTime` and `<RelativeTime>`) with `numeric: 'always'` now says "0 seconds ago" for a target less than a second in the past, instead of "in 0 seconds": the `-0` that carries the direction is no longer normalised away. `relativeDistance` in `@pyreon/time` returns `{ value: -0, unit: 'second' }` for the same case, so `Intl.RelativeTimeFormat` gives the same words. Exactly `base`, and the same calendar day, have no direction and stay `+0` ("in 0 seconds", "in 0 days"). With `numeric: 'auto'` (the default) all of these still read "now" or "today".
