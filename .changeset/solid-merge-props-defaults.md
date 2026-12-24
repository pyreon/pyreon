---
'@pyreon/solid-compat': minor
---

**Breaking:** `mergeProps()` keeps a default when a later source has the prop as `undefined`, as Solid does: `mergeProps({ size: 'm' }, props)` gives `'m'` for `<Button size={undefined} />`, also when `props.size` is live and turns `undefined` later. It gave `undefined`. A source may be a function that returns props, or `null` and `undefined`, which used to throw. The result's type has the default's type where the prop is optional.
