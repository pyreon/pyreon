---
"@pyreon/native-compiler": patch
---

On iOS and Android a name means the nearest binding, as it does on the web. A parameter, a loop variable or a local may have the name of a prop, a constant, a signal, a store member or a function of the file:

```tsx
function Card(props: { id: number }) {
  const add = (id: number): number => id + props.id
```

`add(1)` is `1 + props.id`. The same goes for a constant of the component beside a parameter of its name, for what the value of a constant reads (`const k = props.id + 1` in `(id: number) => id + k`), for the row of a `<For>`, for a `const` in a handler, for `self.count` in a model whose action takes a `count`, and for a signal beside a local of its name. A view or an action of a model that reads a constant, a signal or a function of the file gets that one, also where the model has a member of its name.

Two locals of one function may have one name and different types: each has the type of its own declaration, also a parameter beside a `const` in an inner block, a caught error and the parameter of a callback.

A default value sees the parameters of its function: in `(a: number, b: number = a) => a + b` it is the first one. On iOS such a default, and one that reads a prop or a signal, builds.

A component that starts a signal from a prop (`const first = signal<number>(props.id)`) and also takes a function builds on iOS.

Upgrade: manual — a function whose parameter may be `null` and has a default that reads another parameter or the component (`b: number | null = a`) stops the iOS build with a message. Take the `null` out of the type, or choose the value in the body. Nothing else to do: where two things had one name, the native app now gives the value that the web gives.
