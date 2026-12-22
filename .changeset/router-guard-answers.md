---
'@pyreon/router': patch
'@pyreon/compiler': patch
---

A navigation guard or route `middleware` answers with `true` or nothing to continue, `false` to cancel, or a string to redirect. From this version on, a guard that returns another value, for example `null` from `() => session()`, cancels the navigation. Write the answer instead: `beforeEnter: async () => ((await session()) ? true : '/login')`.

- `onError` receives an `Error` for such a value, in production too (without an `onError`, the console). Development also prints a warning, once per guard and route, with the route's pattern and the type of the value.
- A leave guard (`beforeLeave`, `onBeforeRouteLeave`) decides nothing about access: there another value lets the navigation continue, with the warning.
- The rule is the same on a navigation, on the first navigation, in a server render and on a data request.
- `pyreon doctor diagnose` explains the messages, and warnings name guards from `onBeforeRouteLeave` and `onBeforeRouteUpdate` by their own name.
