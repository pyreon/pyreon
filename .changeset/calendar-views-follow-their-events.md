---
'@pyreon/calendar': patch
---

The views of the calendar follow their events:

- An event that stays on the page shows its new title, colour, end, place and `editable` as soon as it changes, in every view and in the "+N more" list. When one more event comes beside it, it makes room.
- The names of the days, the names of the resources and the days outside the month follow a change of the language, of the `resources` and of the month.
- A short event ends where the next one starts, in the time grid and in the timeline, so it no longer covers it. `TimedBlock` and `TimelineBlock` have `room` for that: how much space there is until the next one.
- One cell of the grid can always be reached with Tab: also after the calendar went to other dates, and in a time grid that starts at `dayStart`.
