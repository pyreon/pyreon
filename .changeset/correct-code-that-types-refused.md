---
'@pyreon/core': patch
---

TypeScript accepts three things that already worked at run time:

- `mergeProps(defaults, props)` when `props` is an `interface`, or has props that are not in the defaults. The result has the props of all sources, and a prop with a default is not `undefined` in it. `mergeProps<TagProps>(defaults, props)` takes defaults for some of the props.
- `lazy(() => import('./charts').then((m) => ({ default: m.Chart })))`, and the lazy component keeps the props of `Chart`.
- `<div ref={box.set}>` with `box = signal<HTMLDivElement | null>(null)`: `ref` and the events of every HTML tag have the class of that element.
