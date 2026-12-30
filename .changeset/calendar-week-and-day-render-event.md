---
"@pyreon/calendar": patch
---

`<Calendar>`, `<WeekView>` and `<DayView>` draw with the render props they have at that time, as `<TimeGridView>` does. A signal in `renderEvent`, `renderDay` or `renderMore` changes what is on the page. Before, they kept the first ones. A `windowed` that changes keeps the timeline on the page; before, `<Calendar>` built a new one. `class`, `toolbar` and `views` of `<Calendar>` and `<CalendarToolbar>` are still read once, when the component is created.

Upgrade: none
