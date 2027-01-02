---
"@pyreon/router": minor
---

A tab of `routerTabs()` shows the not-found page too, when a guard or a loader of its page answers `notFound()`. The page of a tab loads when the tab is opened: for the first time, and again after `resetScope()`. A tab whose opening is refused is empty until it is opened. `<Tabs>` already draws a tab when it is opened. A tab bar of your own (`router.withTab()`) that draws all tabs at the start shows an empty panel until then.

Upgrade: manual — A tab is empty until it is opened: `router.selectTab(name)`.
