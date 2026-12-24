---
'@pyreon/solid-compat': patch
---

`<Portal>` works as in Solid:

- With `useShadow` or `isSVG` it has one host. Each render of the component around it used to add another one, which stayed until the component was removed.
- A click on something inside `useShadow` calls its handler. It never did.
- A page with a portal can be rendered on a server, which leaves the portal out. It used to throw.
- `ref` gets the host, and content without `useShadow` and `isSVG` has a `<div>` as its host too. It was put into `mount` itself.
