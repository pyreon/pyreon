---
'@pyreon/ambient': patch
---

`useNow` with a function-valued `every` (what `useRelative` and `useRelativeTime` use) no longer moves a reader back and forth between two tickers. A reader that moved to a coarser ticker (seconds to minutes) saw that ticker's older instant, so its cadence moved it back, and the next tick moved it forward again. With many relative-time labels this ran up to the reactive flush limit every tick, dropped effects and logged `MAX_PASSES exceeded`, and a label's instant could go backwards. A reader now keeps the instant it already saw until the new ticker publishes a newer one.
