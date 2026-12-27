---
'@pyreon/solid-compat': patch
---

A list or an object of a store goes on with its key when you hand it on as it is, as Solid code does:

```tsx
<For each={state.items}>{(item) => <li>{item.name}</li>}</For>
<Card user={state.user} />

setState('items', await load()) // the page shows the new rows
setState({ user: other }) // and the new user
```

The same is true for `<Index>`, for a component that reads `props.items` in a function, and behind `mergeProps` and `splitProps`. Two keys that hold the same list stay apart: `setState('a', other)` leaves what shows `state.b` as it is.

So a list that you hold in your code has the new rows as well. To go back to the old ones, keep a copy: `const before = [...state.items]`. An object at two places, such as a row that is also `state.picked`, has the same values at both, but is not the same object: compare by id.
