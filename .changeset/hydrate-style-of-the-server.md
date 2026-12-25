---
"@pyreon/runtime-dom": patch
---

When the server and the browser give an element a different `style`, the element ends with the browser's. Hydration only added to what the server had sent: with `style={isOpen() ? undefined : 'display: none'}` and an `isOpen` that is already true in the browser, the element stayed hidden, and a property that only the server's object had stayed too. What the browser renders replaces the whole declaration, also a part that a script of the page set before hydration. What `onMount` or a `ref` sets beside a style object stays, and an element for which the browser renders no `style` at all keeps the one of the server, as before.

Two faults of a style object are gone too, on every page. A change from `{ margin: 9 }` to `{ marginTop: 4 }` left no margin at all, and the same with `background`, `border`, `overflow`, `transition`, `inset` and `flex`: what goes is removed first now. And `{ color: 'red !important' }` works; before, the browser ignored it. In `{ margin: 9, marginTop: null }` the top margin stays 9, as in the markup of the server: a `null` means that the object does not set it.

`style={on() && { color: 'red' }}` and `style={{ color: on() && 'red' }}` take the color away again when `on` becomes false. Before, only `null` and `undefined` did.
