---
"@pyreon/native-compiler": patch
---

On iOS and Android a name means the nearest binding, as it does on the web. A parameter, a loop variable or a local may have the name of a prop, a constant, a signal, a store member or a function of the file:

```tsx
function Card(props: { id: number }) {
  const add = (id: number): number => id + props.id
```

`add(1)` is `1 + props.id`, where it was `1 + 1` without a message. The same goes for a constant of the component beside a parameter of its name, `const size = props.n * 2` and `const grow = (size: number): number => size + 1`, for the row of a `<For>`, for a `const` in a handler, for `self.count` in a model whose action takes a `count`, and for a signal beside a local of its name. A view or an action of a model that reads a constant, a signal or a function of the file gets that one, also where the model has a member of its name.

A component that starts a signal from a prop (`const first = signal<number>(props.id)`) and also takes a function builds on iOS.
