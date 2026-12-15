---
'@pyreon/feature': minor
'@pyreon/mcp': patch
---

Remove `useStore()` and the `FeatureStore` type. The store's `items` and `loading` signals were never filled by the feature, so the documented client-side cache was always empty and `select(id)` never found a record unless the rows were copied in by hand. The rows already live in the query cache, and `@pyreon/store` is no longer a dependency.

Use `useList()` / `useById()` for data and a plain signal holding the selected id for selection:

```tsx
// before
const { store } = Posts.useStore()
store.select(id)
store.selected()?.title
store.clear()

// after
const selectedId = signal<string | null>(null)
const selected = Posts.useById(selectedId) // idle while null
selectedId.set(id)
selected.data()?.title
selectedId.set(null)
```

`store.items()` becomes `Posts.useList().data()` and `store.loading()` becomes `Posts.useList().isPending()`. To share the selection across components, keep the id signal in your own `defineStore` or a context.
