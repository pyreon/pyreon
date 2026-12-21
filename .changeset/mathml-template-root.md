---
'@pyreon/compiler': patch
'@pyreon/runtime-dom': patch
---

A component whose root is a bare MathML element (`<mi>`, `<mrow>`, `<semantics>`, …) now renders MathML elements on the client. Before, its compiled template was parsed as HTML, so the root and everything below it were `HTMLUnknownElement`s in the XHTML namespace. That included an `<mi>` returned by an `ErrorBoundary` or `Suspense` fallback under `<math>`, and hydration re-mounted the server's correct nodes. The compiler now marks such a template from its root tag (`_tpl` flag 4), and the runtime parses it inside a `<math>` wrapper, as it does for bare SVG roots with an `<svg>` wrapper. Text integration points (`<mi>`, `<mtext>`, …) and an HTML-encoded `<annotation-xml>` keep their HTML children HTML. A JSX hole under a MathML-only element now follows its parent's namespace, as one under `<math>` already did. Server output is unchanged.
