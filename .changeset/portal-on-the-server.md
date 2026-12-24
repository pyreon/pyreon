---
'@pyreon/core': minor
'@pyreon/runtime-server': patch
'@pyreon/runtime-dom': patch
'@pyreon/compiler': patch
'@pyreon/command': patch
'@pyreon/elements': patch
'@pyreon/solid-compat': patch
'@pyreon/vue-compat': patch
'@pyreon/lint': patch
---

A page with an open `<Portal>` renders on the server. It used to throw "Cannot convert a symbol to a string". The server now writes nothing for a Portal and does not run its content; hydration mounts it into its target and keeps the server's nodes. The target may be inside the hydrating page: the Portal's content comes after the target's own, where it used to be swept away as leftover server nodes.

- `target` is optional and defaults to `document.body`, and it may be a function, called when the Portal mounts. Use one of the two in code that renders on the server, where `target={document.body}` throws before the Portal is created.
- `createUniqueId()` inside a Portal uses its own namespace (`pyreon-p1-…`). It used to count on the page, so every id after an open Portal differed from the server's.
- A `target` function that finds no element mounts nothing in production too, instead of throwing.
- Solid's `<Portal>` and Vue's `<Teleport>` no longer read `document` on the server. A `<Teleport>` that finds no target renders nothing and warns in development, as in Vue; it used to render its children in place.
- The wrapper element of the `<Portal>` in `@pyreon/elements`, and the host of Solid's `isSVG` and `useShadow`, are part of the Portal's content, so hydration keeps them too.
- `<Portal>` brings the code that mounts it, so an app without one does not bundle it. Such an app keeps its size, or grows by about 0.05 KB gzipped when it hydrates. With a Portal it is about 0.4 KB, or 0.5 KB with hydration.
- **Breaking:** `import { PortalSymbol } from '@pyreon/core'` now fails, because the export is gone. Use `<Portal>`, or `Portal({ target, children })` where there is no JSX.
- `no-window-in-ssr` and `no-dom-in-setup` accept `document` in a Portal's `target` function, and `no-dom-in-setup` in event handlers and refs. A Portal imported under another name counts too.
- `pyreon doctor diagnose` explains the warning about a Portal without a target.
