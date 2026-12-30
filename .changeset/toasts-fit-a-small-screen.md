---
"@pyreon/toast": patch
---

Toasts fit a small screen:

- A toast keeps the `offset` on both sides in every position. In the two center positions it now uses the whole width between them, and a long word breaks instead of leaving the screen.
- A long text is shown as a whole. It was cut at 200 pixels. A toast longer than the screen scrolls.
- The action and the close button are at least 24 pixels large, and 44 on a touch screen.
- With `viewport-fit=cover`, a toast keeps clear of a notch and of the bar at the bottom of a phone.
- A `width`, `max-width` or `margin` that your stylesheet gives to `.pyreon-toast-container` still wins.
