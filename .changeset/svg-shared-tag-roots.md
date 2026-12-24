---
'@pyreon/compiler': patch
'@pyreon/runtime-dom': patch
'@pyreon/core': patch
---

A compiled element whose root tag HTML shares with SVG (`<a>`, `<title>`, `<script>`, `<style>`, `<font>`) is now built in the namespace of the parent it goes into, as `h()` builds it and as the browser reads the server markup. Before, it was always HTML. An SVG tooltip component that returns `<title>` and is used in a `<circle>` showed no tooltip, a link component in an `<svg>` was not drawn, and hydration reported a `title` mismatch and built the node again.

- One component can now be used in a `<div>` and in an `<svg>`. This holds for components, child functions, `<For>` rows, keyed `.map()` rows, conditions, fragments, `<Show>` content that is shown again, collapsed rocketstyle links, and for hydration.
- A link or a `<title>` that you hand over in a prop or keep in a `const`, and that shows a value, from props for example, is still built where its JSX stands: outside an `<svg>`, or when every use of that `const` is in a `<foreignObject>`, it is an HTML element, and the development build warns when it goes into an `<svg>`. Pass a function: `<Icon title={() => <title>{props.label}</title>} />`.
- An element with content that cannot be in SVG (`<a><span>`) is HTML.
- `<svg><a href="#"><span>x</span></a></svg>` no longer loses the `<span>`.
- Content that is mounted in an `<svg>` while a `<Suspense>` holds it off the screen is SVG.
- The development build warns when a component is called as a function, kept in a variable and then put under a parent of the other kind. It also warns when a template with a literal `<svg>` or `<math>` root lost an element to the parser.
