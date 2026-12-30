---
"@pyreon/runtime-dom": minor
"@pyreon/core": minor
"@pyreon/runtime-server": patch
"@pyreon/hooks": patch
---

`onMount` runs when the new content is in the page: first all its components are set up, then it is inserted, then the hooks run, children before their parents. Before, it ran when the elements of the component existed, often before a parent had put them into the page. There an element cannot take the focus, and its size is 0. Now both work directly:

```tsx
onMount(() => {
  input.current?.focus()
  width.set(box.current!.getBoundingClientRect().width)
})
```

This holds for `mount()` and `hydrateRoot()`, for content that appears later (a condition, `<Show>`, a row of a list, a text that becomes an element), and for async and lazy components.

- Content that is removed before its hooks have run gets no `onMount`, and its `onUnmount` runs. Content whose setup throws gets no `onMount` either.
- In `<Suspense>`, the hooks of the content run once, when the content is shown, and not while the fallback is there.
- When you mount into an element that is not in the document yet, the hooks run when the content is in that element.
- A fallback of `<Suspense>` that loads something itself does not hold back content that is ready. A `<Suspense>` around it waits for what loads in the fallback.
- An `onUnmount` that unmounts the page runs once, also when an update was ending its content.

Upgrade: manual — all components of the new content are set up before the first hook runs. The body of a component that reads what a component before it, or inside it, sets in `onMount` does not see it any more:

```tsx
const names: string[] = []

function Field(props: { name: string }) {
  onMount(() => {
    names.push(props.name)
  })

  return <input name={props.name} />
}

function Summary() {
  return <p>{names.length} fields</p> // it was 2 below two fields, and it is 0 now
}
```

Do it in the body of `Field` (`names.push(props.name)`), or keep the value in a signal and read it in the JSX. A `queueMicrotask` in `onMount` that waited for the page can go, but it does no harm.
