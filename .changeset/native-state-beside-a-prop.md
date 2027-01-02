---
"@pyreon/native-compiler": patch
---

What a component declares may have the name of one of its props on iOS and Android too:

```tsx
function Name(props: { value: string }) {
  const value = signal(props.value)
```

On iOS a signal, a computed, a function, a `let` with a first value or the result of a hook beside such a prop did not build. It has another name there now (`value_`), and the prop keeps the one that other files pass. The warning that asked to rename it is gone on both platforms.

Beside `const { id } = useParams()`, a prop `id` keeps its own value on iOS and Android: `props.id` is the prop, and `id` is the part of the route.
