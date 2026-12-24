---
'@pyreon/router': minor
'@pyreon/zero': minor
'@pyreon/cli': minor
'@pyreon/compiler': patch
'@pyreon/native-compiler': minor
'@pyreon/lint': patch
'@pyreon/zero-content': patch
'@pyreon/create-zero': patch
---

One navigation link. `Link` and `useLink` live in `@pyreon/router`, and `@pyreon/zero` re-exports them. The router's `RouterLink` is now `Link`, and zero's own `<Link href>` is gone: the prop is `to` everywhere.

- `prefetch` is `'intent'` (default: hover, focus, touch start), `'viewport'` or `'none'`. `'hover'` is gone.
- A link is active by whole path segments: `/users` is active on `/users/1`, not on `/users-admin`.
- `classifyHref` has a new kind, `'unsafe'`, for an address that may not be a link: `<Link>` renders an `<a>` without an `href` for it and never navigates, whatever `external` says. An address on another host is external.
- `useLink(props)` returns everything `<Link>` puts on its `<a>`, for your own link component. It replaces zero's `createLink` and `LinkRenderProps`.
- Removed from zero: `createLink`, `LinkRenderProps`, `prefetchRoute`. Use `useLink` and `router.preloadComponents(path)`.
- The native compiler lowers the router's `<Link>`; the `<RouterLink>` tag is gone there too.

Upgrade: codemod link-unify

The by-hand steps (`createLink`, `prefetchRoute`) are in the upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-link
