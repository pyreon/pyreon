---
"@pyreon/styler": patch
"@pyreon/zero": patch
---

The styler works under `style-src 'self'` without a nonce. The browser refuses the empty `<style>` that the styler creates there, so a page that only the browser renders had no styles, and a component that was not on a prerendered page had none. The styler now writes its rules into the linked CSS file of a static page (`ssg: { cssMode: 'asset' }`), and otherwise into a sheet in `document.adoptedStyleSheets`. The order of the layers and a global style that sets a theme variable work as before. In a sheet of `document.adoptedStyleSheets` a rule without a layer comes after your own CSS files.
