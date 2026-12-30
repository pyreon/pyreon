---
"@pyreon/reactivity": minor
"@pyreon/core": minor
"@pyreon/runtime-dom": minor
"@pyreon/a11y": minor
"@pyreon/auth": minor
"@pyreon/code": minor
"@pyreon/command": minor
"@pyreon/dnd": minor
"@pyreon/feature": minor
"@pyreon/flow": minor
"@pyreon/form": minor
"@pyreon/hooks": minor
"@pyreon/hotkeys": minor
"@pyreon/query": minor
"@pyreon/router": minor
"@pyreon/table": minor
"@pyreon/upload": minor
"@pyreon/virtual": minor
"@pyreon/zero": minor
"@pyreon/zero-content": minor
---

fix: in an app that comes from React or Preact, a form, a query and every other `use…` of Pyreon lasts as long as its component

The body of a component runs again there with every state change, and a hook of Pyreon that it calls used to start over each time. A form lost what was typed, a table its sorting, a drag ended. **A body that read `useQuery()`, such as `data()` or `isFetching()`, asked the server again and again, without end.** If your app has one, update.

Now what such a hook makes lasts, as with the hooks of React:

- **`useQuery`, `useInfiniteQuery`, `useQueries`, `useMutation`, `useStream`** ask once for each key, and show what they got.
- **`useForm`, `useFieldArray`, `useTable`, `useFlow`, `useVirtualizer`, `useUploader`**, the hooks of `@pyreon/dnd` and those of a feature keep their state.
- **`useHotkey`** knows the first key of `g d` when the second one comes, and `once` is once. **`useCommand`** stays in its place in the list. **`useScript`** loads its script once, `useImage` keeps an image that is there, and a file dialog may stay open.
- **`useUpdateEffect`** no longer cancels a delayed save at the next render, and **`useEditorSignal`** no longer writes over a text that is not finished.
- The options are those of the last run: another `queryKey` asks for that one, and `onSubmit` sees the state on the screen. What a hook starts with counts once, such as `initialValues`.

The same holds in the layers for Vue, Solid and Svelte. A component of Pyreon itself runs once, as before.

Upgrade: manual — only in an app with a compat layer: a form whose `initialValues` come from state that changes keeps the first ones. Give the component a `key`, or call `form.reset(values)`. The edit form of a feature does it by itself: another `id` is another form. A bare `signal()` in such a body still starts over with each run; keep state in `useState()`.
