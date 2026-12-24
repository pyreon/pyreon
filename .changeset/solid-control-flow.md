---
'@pyreon/solid-compat': minor
---

`<For>`, `<Show>`, `<Switch>`, `classList` and `splitProps` take what they take in Solid.

- `<For>` needs no `by`. An item keeps its row while it is in the list, a value that is there twice has two rows, and `fallback` shows while the list is empty. A child function gets the index as a function.
- `<Show>` and `<Match>` give a function child the value: as a function, or itself with `keyed`.
- `classList` adds its names to `class`.
- `splitProps(props, ['a'], ['b'])` returns one object for each list, then the rest.
- The JSX types of the package know `classList`, and `JSX` can be imported as in Solid.

What to check when you update:

- `splitProps(props, 'a', 'b')` is now `splitProps(props, ['a', 'b'])`, as in Solid. The old form is a type error, and an error in development.
- Keep `by` on a `<For>` whose items are new objects each time, for example those of a `createStore` list. Without it their rows are made again after every change.
- `Show`, `For` and `Switch` are no longer the same functions as in `@pyreon/core`. Those still work in a Solid app.
