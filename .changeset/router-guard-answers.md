---
'@pyreon/router': patch
'@pyreon/compiler': patch
---

A navigation guard or route `middleware` lets a navigation continue only when it returns `true` or nothing. A string redirects and `false` cancels, as before. Any other value (`null`, a number, an object) cancels too, with a development warning that names the route and the value. A guard gives an answer, not a value: `beforeEnter: async () => ((await session()) ? true : '/login')`. The rule is the same on a navigation, on the first navigation, in a server render and on a data request. `pyreon doctor diagnose` explains the new warning.
