---
'@pyreon/runtime-dom': patch
---

Content that unmounts the page while an update builds it ends with the page. When a component inside a `<Show>`, `<Match>`, `{() => …}`, `<KeepAlive>` or a `<For>` row, in content that replaces a text, or in the result of an async or `lazy()` component (mounted or hydrated), unmounted the page during its own setup, the new content stayed alive: its effects kept running and its `onUnmount()` never ran. An async component whose result throws halfway now also ends the parts it had already built.
