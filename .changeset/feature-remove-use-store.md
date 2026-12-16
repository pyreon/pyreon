---
'@pyreon/feature': minor
'@pyreon/mcp': patch
---

Remove `useStore()` and the `FeatureStore` type. The store's `items` and `loading` signals were never filled by the feature, so the documented client-side cache was always empty and `select(id)` never found a record unless the rows were copied in by hand. The rows already live in the query cache, and `@pyreon/store` is no longer a dependency.

Use `useList()` for data and a plain signal holding the selected id for selection:

```tsx
// before
const { store } = Posts.useStore()
store.select(id)
store.selected()?.title
store.clear()

// after
const list = Posts.useList()
const selectedId = signal<string | null>(null)
const selected = computed(() => list.data()?.find((p) => p.id === selectedId()))
selectedId.set(id)
selected()?.title
selectedId.set(null)
```

For the full record use `Posts.useById(selectedId)`: it takes the signal as an accessor and stays idle while it is `null`, but it is its own query and sends `GET <api>/:id`; it does not read the rows `useList()` loaded.

`store.items()` becomes `Posts.useList().data()` and `store.loading()` becomes `Posts.useList().isPending()`. To share the selection across components, keep the id signal in your own `defineStore` or a context.
