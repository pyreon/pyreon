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
- A `<For>` deeper in the `<Scroll>`, such as in a `<Stack>` or a condition, and one in a row of another `<For>` no longer end the app. Their rows are laid out where the `<For>` is, all at once. In a `<Scroll>` the compiler says so with a warning: written directly in the `<Scroll>`, only the visible rows are built.
- A component or a view helper that renders a `<For>` does not know what is around it. In a `<Scroll>`, beside its list, or in a row of a `<For>`, such a screen still ends the app on Android, so it now stops the build with an error that says what to write. So does a `<For>` in the content that you give a component of a package inside a `<Scroll>`.

Upgrade: manual — only where the build for Android stops at a component or view helper that renders a `<For>`, or at a `<For>` given to a component of a package. In a `<Scroll>`, put the `<Scroll>` into that component, with the `<For>` directly in it, or write the `<For>` directly in the `<Scroll>`. In a row of a `<For>`, write the inner `<For>` in the row itself. In both places a fixed height works too: `<Stack style={{ height: 240 }}>` around the list. So does `<List data={rows} component={Row} by="id" />` from `@pyreon/elements`, which builds all its rows at once: a component that renders itself, such as a tree or a thread of comments, needs that one. And a component that puts its children into a `<Scroll>` in one case and into a `<Stack>` in the other: a `<For>` among them no longer scrolls by itself in the `<Stack>`. Put a `<Scroll>` around the children there too.
