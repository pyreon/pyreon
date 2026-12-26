---
'@pyreon/elements': patch
'@pyreon/hooks': patch
'@pyreon/core': patch
---

In an open `Overlay` with `type="modal"`, Tab and Shift+Tab end inside the dialog also after a click on its text: Tab goes to the first control, Shift+Tab to the last. The same from a control of the page behind, and with `useFocusTrap` (#5473).

- Two dialogs on top of each other, of `Overlay` and `useFocusTrap` in any order: only the one on top answers Tab. An `Overlay` over a dialog with `useFocusTrap` takes the focus and keeps it.
- A dropdown that was opened in a dialog keeps its own Tab order. At its ends Tab goes on from the button that opened it.
- Tab does not leave an `Overlay` dialog whose last control is hidden, `inert` or disabled by its `<fieldset>`: it goes round at the last one that can be reached.
- A group of radio buttons at an end of the dialog counts as one control, as Tab does in the browser.
- A Tab that a control uses itself, as a code editor does to indent, moves nothing.

Upgrade: none
