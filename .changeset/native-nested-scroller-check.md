---
'@pyreon/native-compiler': patch
---

`pyreon-native check` now names a `<For>` or a vertical `<Scroll>` rendered inside a `<Scroll>` (or inside another `<For>`'s row) wherever it sits — inside a render-prop callback, a conditional, a slot, or a same-file component or view helper — not only as a nested element. On Android each emits a scrollable measured with an unbounded height, which throws at measure time. A fixed-size element between them bounds the inner scroller and is not named.
