---
'@pyreon/calendar': patch
---

`<Calendar>`, its toolbar and its views follow their props. `class`, `toolbar`, `views`, `windowed`, `renderEvent`, `renderDay` and `renderMore` were read once, when the calendar was made, so `<Calendar toolbar={wide()} />` kept its first toolbar. The `calendar` itself is read once, as before.

Upgrade: none
