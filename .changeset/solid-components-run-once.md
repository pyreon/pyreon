---
"@pyreon/solid-compat": minor
"@pyreon/vite-plugin": minor
"@pyreon/lint": patch
"@pyreon/kinetic": patch
"@pyreon/styler": patch
"@pyreon/core": patch
"@pyreon/create-zero": patch
"@pyreon/reactivity": patch
---

A component of `@pyreon/solid-compat` runs once, as in Solid, and each place on the page follows the signals it reads. The elements around that place stay, with their focus, their selection and what is typed into them. It holds for every signal, memo and store, also for one that is made in a module. `pyreon({ compat: 'solid' })` compiles the JSX for it by Solid's own rule; nothing changes in the config.

The layer is compared with Solid 1.9 by pages that run in both. With that, more of it is as in Solid:

- `createEffect` runs when the page is right, the first time and after every update, so it finds the elements and their new values.
- The page of a server shows the data of its resources, and `hydrate` keeps the elements.
- `startTransition` and `useTransition` keep the page while a resource asks.
- `setState` writes into the objects of a store, so a row of a `<For>` stays when one of its fields changes, and `state.users.indexOf(user)` finds it.
- An element takes `onClick={[select, row]}`, `ref={box}`, `on:`, `oncapture:`, `prop:`, `attr:`, `bool:` and `use:`, also in TypeScript. They work in a spread too: `<Button on:click={save}>` reaches the element behind `<button {...props} />`. An element with a `ref` of its own and one in a spread gives itself to both.
- A small app is about 0.7 KB (gzip) smaller than with 0.61, a larger one 1.9 KB.

What stays different is listed in [Key Differences from SolidJS](https://pyreon.dev/docs/solid-compat#key-differences-from-solidjs).

Upgrade: manual — what stands in the body of a component is read once. Make a function of a value that has to follow a signal:

```tsx
// before
const label = `${count()} items`
return <p>{label}</p>
// after
const label = () => `${count()} items`
return <p>{label()}</p>
```

An early `return` that depends on a signal becomes `<Show>`, and a row takes `props` as a whole. Code that was written for Solid has these forms already.

```tsx
// before
function Row({ name }) {
  if (loading()) return <Spinner />
  return <li>{name}</li>
}
// after
function Row(props) {
  return (
    <Show when={!loading()} fallback={<Spinner />}>
      <li>{props.name}</li>
    </Show>
  )
}
```

In a store, three things are as in Solid now:

- The store writes into the object you give it. Pass a copy when you need the old one.
- `unwrap(state)` is the data itself, not a copy.
- A function in `setState` returns the new value. One that writes into its argument goes into `produce()`.

```tsx
// before
const [state, setState] = createStore(defaults)
const saved = unwrap(state)
setState((draft) => { draft.name = 'Ann' })
// after
const [state, setState] = createStore(structuredClone(defaults))
const saved = structuredClone(unwrap(state))
setState(produce((draft) => { draft.name = 'Ann' }))
```

With TypeScript, set `"jsxImportSource": "@pyreon/solid-compat"`, if `tsconfig.json` does not have it.
