---
'@pyreon/calendar': patch
---

Keyboard focus stays in the calendar when a change replaces the focused cell, in the month, week, day and year views and also inside a shadow root. The calendar no longer takes the focus back from a control your app focuses right after the change, or after it was unmounted.
