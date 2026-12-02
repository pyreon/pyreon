---
'@pyreon/compiler': patch
---

An `await` (or `yield`) in JSX is now compiled as a value evaluated once, where the async component body runs. `<List items={await load()} />` inside an async component used to become `_rp(() => await load())`, which does not parse, so the build failed; DOM attributes, children, `<Show when>`, class and style objects, text fusion and both SSR emits had the same problem. The awaited expression is no longer wrapped, and an element tree holding one stays on the `h()` path. A signal read inside the awaited expression is read once with it; an `await` inside a nested function (an async handler) is unchanged. The `<Defer>` inline rewrite skips a child holding an `await`, with a `defer-inline/suspending-child` warning.
