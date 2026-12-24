---
'@pyreon/styler': minor
'@pyreon/ui-core': patch
---

With `init({ cssVariables: true })`, the rule for the theme of a nested `PyreonUI` ends with its last user. In the browser it goes when the last provider with that theme is gone or has another theme. On the server it belongs to the request, and nothing of it stays in the process. Such a rule holds all variables of the theme, so it goes as soon as nobody uses it.

New: `sheet.hold(cssText)` does the same for your own CSS whose variants depend on the visitors. It returns `{ className, release }`.
