---
'@pyreon/compiler': patch
'@pyreon/runtime-dom': patch
'@pyreon/core': patch
---

A compiled element rooted at a tag HTML shares with SVG (`<a>`, `<title>`, `<script>`, `<style>`, `<font>`) now builds in the namespace of the parent it is inserted into, as `h()` and the browser's parse of the server markup do. Before, its template was always HTML: an SVG tooltip component rooted at `<title>` and used inside `<circle>` mounted an HTML `<title>` that shows no tooltip, a `<title>` passed to an icon component that renders `<svg>` did the same, and hydration reported a `title` mismatch and kept the HTML node. When the JSX around the element decides its namespace the compiler uses it; otherwise (a component's root, a child passed to a component) the template is placed when it is mounted or hydrated, so the same component is HTML under a `<div>` and SVG under an `<svg>`, and it keeps the template fast path. A placed element whose content cannot live in SVG (an HTML `<span>` inside the `<a>`) is HTML. Inside one template a shared tag now keeps the SVG context of its parent, so `<svg><a href="#"><span>x</span></a></svg>` no longer drops the `<span>`, and in development `_tpl` warns when a template rooted at a literal `<svg>` or `<math>` lost an element to the parser. `NativeItem` gains an optional `ns` method that insertion boundaries call. Server output is unchanged.
