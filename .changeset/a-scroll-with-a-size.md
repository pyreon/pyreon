---
'@pyreon/native-compiler': minor
---

A `<Scroll>` with a size is a window of that size on Android

```tsx
<Scroll style={{ height: 300, padding: 16, backgroundColor: '#f4f4f5' }}>
  <Text>{terms}</Text>
</Scroll>
```

The `<Scroll>` is 300 high and its content scrolls in it, as on the web and iOS. Before, on Android the height was the one of the content: what did not fit was cut off, and nothing scrolled. The same holds for `maxHeight`, `minHeight`, `width` and `maxWidth`, and for `axis="horizontal"`. The background fills the window, and the padding scrolls with the content.

- A `<Scroll>` with a height may stand in another `<Scroll>` or in a row of a `<For>`, and one with a width in a horizontal `<Scroll>`. They scroll by themselves there, and the warning is gone.
- A `<Scroll>` without a size in another one of its direction, or in a row of a `<For>`, no longer ends the app. It is as long as its content and the outer one scrolls it. For a vertical one that is so on the web and iOS too. A horizontal one is as wide as the outer one on the web, and scrolls by itself there. A component or a view helper that renders a `<Scroll>` without a size does not know what is around it, so there the warning stays: give that `<Scroll>` a size, or drop it.
- A `<For>` deeper in a `<Scroll>` with a height, such as in a `<Stack>`, builds all its rows at once, as in every `<Scroll>`, and the compiler says so. Write it directly in the `<Scroll>` and only the visible rows are built.

Upgrade: manual — for Android, in two cases. The build now stops at a `<For>` in a `<Scroll>` with a height when a component or a view helper renders the `<For>`, or a component of a package gets it. The error says what to write. And a `<Scroll>` without a size, given to a component that puts it into a `<Scroll>` in one place and not in another, scrolled by itself in the other place and no longer does. A warning names the component: give that `<Scroll>` a height.
