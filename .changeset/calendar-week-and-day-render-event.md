---
"@pyreon/calendar": patch
---

`<WeekView>` and `<DayView>` draw new events with the `renderEvent` they have at that time, as `<TimeGridView>` does. Before, they kept the first one.

Upgrade: none
