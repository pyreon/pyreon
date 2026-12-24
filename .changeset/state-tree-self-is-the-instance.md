---
'@pyreon/state-tree': minor
---

`self` in `.volatile()`, `.views()`, `.actions()` and `.lifecycle()` is the instance itself. Every function that takes an instance accepts it: `getSnapshot(self)`, `applyPatch(self, …)`, `onPatch(self, …)`, `getParent(self)`, `destroy(self)` and the others. A `reference()` field accepts it too:

```ts
const Todo = model({ state: { id: identifier(), title: '' } }).actions((self) => ({
  select: () => getRoot<{ selected: ReferenceField<object> }>(self).selected.set(self),
}))
const List = model({ state: { todos: arrayOf(Todo), selected: reference(Todo) } })
```
