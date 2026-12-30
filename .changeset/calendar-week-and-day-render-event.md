---
"@pyreon/calendar": patch
---

`<Calendar>`, `<WeekView>` and `<DayView>` draw with the render props they have at that time, as `<TimeGridView>` does. A signal in `renderEvent`, `renderDay` or `renderMore` changes what is on the page, and `windowed` of `<Calendar>` can change too. Before, they kept the first ones. `class`, `toolbar` and `views` of `<Calendar>` and `<CalendarToolbar>` are still read once, when the component is created.

Upgrade: none
