---
"@pyreon/kinetic": patch
---

A number and a custom property in a kinetic style work in the browser as they do on the server: `enterToStyle={{ width: 200 }}` sets `200px`, and `{ '--shift': 2 }` sets the property. The browser ignored both, so such a value never changed when the element opened or closed.
