---
"@pyreon/styler": patch
"@pyreon/zero": patch
---

The styler works under `style-src 'self'` without a nonce. The browser refuses the empty `<style>` that the styler creates there, so a page that only the browser renders had no styles, and a component that was not on a prerendered page had none. The styler now writes its rules into the linked CSS file of a static page (`ssg: { cssMode: 'asset' }`), and otherwise into a sheet in `document.adoptedStyleSheets`. The order of the layers and a global style that sets a theme variable work as before.

Three things differ in a sheet of `document.adoptedStyleSheets`. A rule without a layer comes after your own CSS files. The theme variables are in a layer, so a `:root { --px-… }` in your own CSS file wins over them. And `@import` in `createGlobalStyle` does not work: use a `<link>`.
