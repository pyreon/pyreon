---
'@pyreon/calendar': patch
---

`<Calendar>`, its toolbar and its views follow their props. `class`, `toolbar` and `views` were read once, when the calendar was made, so `<Calendar toolbar={wide()} />` kept its first toolbar. The `calendar` itself is read once, as before; a view on its own no longer mixes two calendars when it gets another one.

The "+N more" button of a day keeps the focus while events come and go. Before, each change in its week made a new button.

In an app that comes from React or Preact, the views keep their elements when the app renders again, and so does what your app draws in an event, a day or the "+N more" button: the focus, a typed text and the state stay.

Upgrade: none
