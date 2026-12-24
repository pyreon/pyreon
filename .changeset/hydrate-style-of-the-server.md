---
"@pyreon/runtime-dom": patch
---

When the server and the browser give an element a different `style`, the element ends with the browser's. Hydration only added to what the server had sent: with `style={isOpen() ? undefined : 'display: none'}` and an `isOpen` that is already true in the browser, the element stayed hidden, and a property that only the server's object had stayed too. An element for which the browser renders no `style` at all keeps the one of the server, as before.
