---
'@pyreon/solid-compat': minor
---

- A component shown by `<Dynamic>` updates when its own signals change, and keeps its state when the component around it renders again. It showed its first state only.
- `createDynamic()` and `createComponent()` are there.
- Types: `ValidComponent`, `ComponentProps`, `DynamicProps`, `ParentProps`, `FlowProps`, `VoidProps`, `PropsWithChildren`, `Ref` and `JSXElement`. `FlowComponent` has the `children` it needs, and `VoidComponent` takes none.
