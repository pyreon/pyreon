---
'@pyreon/native-compiler': minor
'@pyreon/primitives': patch
'@pyreon/virtual': patch
'@pyreon/mcp': patch
---

A `<Scroll>` with a `<For>` beside other children is one list on Android

```tsx
<Scroll>
  <Heading level={1}>Orders</Heading>
  <For each={orders()} by={(o) => o.id}>{(o) => <Text>{o.title}</Text>}</For>
  <Text>That is all.</Text>
</Scroll>
```

On Android this is one `LazyColumn`: each `<For>` is `items(…)` and each other child an `item(…) { … }`, in their order. The header, the rows and the footer scroll together, as on the web and iOS. Before, the screen ended the app when it was shown, and the compiler only warned.

- Several `<For>` in one `<Scroll>` work too, also when their rows have the same keys.
- A `<For>` that is not directly in the `<Scroll>`, such as one in a `<Stack>`, in a condition or in a component, still cannot be shown on Android. It now stops the build with an error that says what to write.

Upgrade: manual — where the build stops, write the `<For>` directly in the `<Scroll>` and put a condition around it into the list: `each={show() ? rows() : []}`. Or give the list a fixed height: `<Stack style={{ height: 240 }}>` around it.
