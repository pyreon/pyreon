---
'@pyreon/compiler': patch
'@pyreon/runtime-dom': patch
---

A component rooted at a tag HTML shares with SVG (`<a>`, `<title>`, `<script>`, `<style>`, `<font>`) now builds the namespace its place gives it. Before, its compiled template was always HTML, so an SVG tooltip component rooted at `<title>` and used inside `<circle>` mounted an HTML `<title>` that shows no tooltip, and hydration reported a `title` mismatch and rebuilt it. The compiler now decides such a root from the JSX around it when that is known, otherwise from its content (an SVG element in it makes it SVG, an HTML element HTML). When neither decides (a `<title>` or `<a>` holding only text, holes or components), it is built with `h()`, which follows the parent it is mounted in; those roots lose the template fast path, and their children still use templates. Inside one template a shared tag now keeps the SVG context of its parent, so `<svg><a href="#"><span>x</span></a></svg>` no longer drops the `<span>`, and in development `_tpl` warns when a template rooted at a literal `<svg>` or `<math>` lost an element to the parser. Server output is unchanged.
