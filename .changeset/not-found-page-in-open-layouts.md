---
"@pyreon/router": patch
---

The not-found page stands in the layouts that let it. When a layout around it refuses the visitor, the `notFoundComponent` (in zero the `_404.tsx`) above that layout is shown.

- **A route group with a not-found page of its own**, for example `(app)/_404.tsx` beside `_404.tsx`: when the group's guard throws `notFound()`, the page above the group is shown. Until now the server answered 404 without a page, and the browser showed nothing.
- **A guard or middleware of such a layout that says `false`** to an address without a page, when it is the first one the browser opens: the page above that layout is shown. A `beforeEach` that says `false` stands around every layout, so only a not-found page without a layout is shown then. Until now the place stayed empty.

A server still answers `403` for a `false`, and a later navigation that a guard refuses still stays on the page the visitor is on.

Upgrade: none.
