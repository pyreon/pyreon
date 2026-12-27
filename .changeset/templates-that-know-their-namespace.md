---
"@pyreon/compiler": minor
"@pyreon/runtime-dom": minor
---

An app is about 0.2 KB (gzip) smaller when its templates are HTML and whole icons (`<svg>` with fixed content). The code for a component that is a part of a drawing (`<g>`, `<path>`, `<mi>`), for one that is a link or a `<title>`, and for content that is shown in an `<svg>` comes only with a component like that.

Upgrade: manual — for authors of component libraries. If your package publishes compiled Pyreon output, build it with `@pyreon/compiler` of this release and publish a new version. Older output of such a component throws "Compiled by an older @pyreon/compiler" and names the step. In an `<svg>` of older output, a component that is a link becomes an HTML element; the development build warns and names the step. Apps, and libraries that publish their JSX source or go through the JSX runtime, need no step.
