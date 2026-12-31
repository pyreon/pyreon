---
"@pyreon/runtime-dom": patch
---

A part of a page that fails while the page hydrates no longer stands there twice when it works again.

```tsx
<main>{tab() === 'a' ? <p>{user().name}</p> : <Settings />}</main>
```

When `user()` was not there yet while the page hydrated, and no `<ErrorBoundary>` was around it, the server's `<p>` stayed for good: next to `<Settings />` after a change of `tab`, next to the new `<p>` after that, and on the page after the unmount. Now it stays until the expression shows something else, and leaves with it. The same holds for a row of a `<For>` or a `.map()`, for one of several elements, and for the whole page: `hydrateRoot(el, () => <App />)`.

Upgrade: none
