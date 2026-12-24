---
'@pyreon/core': patch
'@pyreon/runtime-dom': patch
'@pyreon/react-compat': patch
'@pyreon/preact-compat': patch
'@pyreon/solid-compat': patch
'@pyreon/svelte-compat': patch
---

`disabled={error}` with an empty text, `0` or `NaN` is off in the React, Preact, Solid and Svelte layers, also in the HTML that a server writes. The same holds for `checked`, `readOnly`, `required`, `hidden` and the other boolean attributes. Before, the server wrote `disabled=""`, and the button worked only once the page was hydrated.

- In Pyreon's own JSX and in `@pyreon/vue-compat` nothing changes: an empty text still means that the attribute is there, as in HTML and in Vue.
- Preact's and Svelte's own servers write the attribute, and their client takes it away again. The layers write what the client shows. `hidden=""` hides in Svelte, and does so in the layer.
- In the Solid and Svelte layers a literal `disabled=""` in JSX is off too, because it looks the same as an expression that gives an empty text. Write `disabled` instead.
