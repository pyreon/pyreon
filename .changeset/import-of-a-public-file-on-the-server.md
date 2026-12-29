---
"@pyreon/zero": patch
---

A route of an app with `mode: 'ssg'`, `'ssr'` or `'isr'` can import a file of the `public` folder: `import logo from '/logo.svg'` gives its address in the browser and on the server. An address of such a file in a stylesheet (`url(/logo.svg)`) is the same in both builds.

Upgrade: none.
