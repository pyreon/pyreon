---
'@pyreon/primitives': patch
---

A tab of `<Tabs>` can come and go on the web: `{admin() ? <Tab value="admin" label="Admin">…</Tab> : null}` between other tabs stayed as it was on the first render.

A tab is known by its `value`. The other tabs keep their button, focus, panel and typed text, and the arrow keys go through the tabs that are there. When the selected tab goes, no tab is selected until your `value` names one, and the first tab stays reachable by keyboard. When it comes back, its panel is new. A tab that is replaced at once by another one with the same `value` keeps its first label and content. A label that reads a signal follows it.

Two tabs with the same `value` now count as one, as they already do on iOS and Android. There nothing changes: the tab bar is built when the app is compiled.
