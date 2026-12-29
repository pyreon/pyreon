---
"@pyreon/kinetic": patch
"@pyreon/runtime-dom": patch
---

A number, a custom property and `!important` in a kinetic style work in the browser as they do on the server: `enterToStyle={{ width: 200 }}` sets `200px`, `{ '--shift': 2 }` sets the property, and `{ color: 'red !important' }` sets the colour. The browser ignored all three, so such a value never changed when the element opened or closed. A `style` that is a function keeps its `!important` as well when it changes.

Upgrade: none
