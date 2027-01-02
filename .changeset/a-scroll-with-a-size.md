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

- A `<Scroll>` with a height may stand in another `<Scroll>` or in a row of a `<For>`, and one with a width in a horizontal `<Scroll>`. The warning about a scroller without an end stays away there.
- A `<For>` deeper in such a `<Scroll>`, such as in a `<Stack>`, builds all its rows at once, as in every `<Scroll>`, and the compiler says so. Write it directly in the `<Scroll>` and only the visible rows are built.

Upgrade: manual — only where the build for Android now stops at a `<For>` in a `<Scroll>` with a height: a component or a view helper that renders the `<For>`, or a component of a package that gets it. The error says what to write.
