---
"@pyreon/router": minor
---

**Breaking, for routers with `tabs`.** `beforeLeave` and `onBeforeRouteLeave` are asked when another page replaces theirs, in whichever tab it is:

- Another tab that opens asks nobody: the page is not left, it is only hidden, with what was typed into it.
- A navigation that replaces the page of another tab asks that page: `router.push('/feed')` from the tab of `/me`, while the tab of `/feed` shows `/feed/post/1`. The guard's `from` is the route that its page shows.
- When the layout around the tab bar goes, the pages of all tabs are asked.

Upgrade: manual — a leave guard that kept the visitor in the tab becomes a blocker, `useBlocker((to, from) => from.path === '/me' && isUnsaved())`. A blocker is asked before every navigation, also while its page is hidden, so it looks at `from`. The leave guard stays for the page that is replaced. What only has to run when another tab opens moves to a global `beforeEach` or `afterEach`. A tab bar of your own (`router.withTab()`) keeps the panel of a tab that is not selected and hides it, as `<Tabs>` does.
