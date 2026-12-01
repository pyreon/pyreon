---
'@pyreon/native-compiler': patch
---

`pyreon-native check` now names a scrollable nested in an unbounded scroller of its own axis wherever it sits: a `<For>` or a vertical `<Scroll>` inside a `<Scroll>` that keeps its scroll modifier or inside a `<For>` row, and a horizontal `<Scroll>` inside a horizontal one, reached through a nested element, a render-prop callback, a conditional, a slot, or a same-file component or view helper. On Android each throws at measure time. A component or helper is judged by the same rule as the inline shape, so a horizontal carousel in a list row, an eager `<List>`, a list under `style={{ height }}` or `maxHeight`, and the content of a `<Modal open>` are not named; a `<For>` under a fixed-height `<Stack>` directly inside a `<Scroll>`, which was named before, no longer is. The advice depends on the shape: a list in a `<For>` row is told to take a fixed height or `<List>`, not to drop a `<Scroll>`.
