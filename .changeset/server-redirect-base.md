---
'@pyreon/server': minor
'@pyreon/zero': minor
---

In an app with a `base`, `redirect('/login')` leads to the same page on the server as in the browser. Under `/app` the server answered `Location: /login`, a path outside the app; now it answers `/app/login`. That holds for a loader, a guard, a component, a route's `redirect` field and a form action, for a redirect in a stream that has started, and in `vite dev`.

- `requireUser({ redirectTo: '/login' })` and the `redirect` of `createPreviewHandler` follow the same rule. A sign-in page outside the app needs its full address, `https://…`.
- A path that has the base already stays as it is, also when the browser gets it as the result of an action or from a server loader. So `redirect(next)` leads back to the page after `requireUser`; called through JavaScript it led to `/app/app/dashboard`.
- In a loader or a guard that runs in the browser, `/login` is the form that is right.

Upgrade: manual — in an app with a `base`, write `redirect()` and `redirectTo` targets without it (`/login`), give a sign-in page outside the app its full address, and do not put the base into the `Location` header yourself.
