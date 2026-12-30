---
"@pyreon/rocketstyle": minor
---

A component that has a `hover`, `focus`, `active`, `disabled` or `readOnly` group in its theme and no `.styles()` now shows these styles; until now the groups gave no CSS there. Remove a group that you do not want to see.

`hover` becomes `:hover`, `focus` becomes `:focus-visible` (a ring for the keyboard, and none after a click on a button), `active` becomes `:active`, `disabled` becomes `:disabled` and `[aria-disabled="true"]`, and `readOnly` becomes `[readonly]`. `pressed` has no selector in CSS and applies with the `pressed` prop, or from a parent with `provider: true`. A state that comes as a prop (`<Button hover>`) or from such a parent applies in the same way.

A component with a `.styles()` of its own, or on a base with one, has the same CSS as before.

Upgrade: manual — look for `hover`, `focus`, `active`, `disabled` and `readOnly` groups in components without a `.styles()`. Remove a group whose look you do not want. If you wrote a `.styles()` only to write these groups, you can keep it: the result looks the same. When you remove it, everything else in it goes too.
