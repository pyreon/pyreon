---
title: "Role-based UI: permission checks in components and routes, and why hiding a button is not authorization"
description: "Show and hide UI by role and ownership, guard routes, and enforce the same rule on the server: one shared policy, deny by default, no leaky shortcuts."
date: 2027-01-08
slug: role-based-ui-permissions
tags: [security, javascript, authorization, webdev]
cover: /blog/covers/role-based-ui-permissions.png
---

Permission checks in the UI decide what a user **sees**; they protect nothing. Anyone can call your API without your UI: from the browser's devtools, with `curl`, or by replaying a request. So every action needs a check on the server, and the UI check exists to keep people from clicking buttons that will fail. The workable setup is one policy, written once, that the server enforces on every request and the client uses to shape the screen. Below: a shared policy module, reactive checks with `@pyreon/permissions`, server-side enforcement in an API route, and a hide, disable or explain table.

## Where does each check belong?

| Layer | Purpose | What happens without it |
| --- | --- | --- |
| Server (API route, server action, server loader) | **Authorization.** Refuse the request. | Data leaks or gets changed by anyone who finds the endpoint. |
| Route guard | Keep users out of pages they cannot use; redirect to login or a "no access" page. | A user lands on an admin page full of failing requests. |
| Component | Show only actions the user can take; explain the rest. | Buttons that return 403 when clicked. |

Only the first row is security, and only code that runs on the server counts: in `@pyreon/zero` a route's plain `loader` also runs in the browser on client-side navigations, so data that needs a permission check comes from a server loader (a `.server.ts` file next to the route) or an API route. The other two are user experience, allowed to be briefly wrong (a stale role in an open tab) because the server has the final word.

## One policy, used on both sides

Write the rules as a function from the user to a permission map. Static grants are booleans; rules that depend on the resource (ownership, status) are predicates that receive it:

```ts
// src/lib/policy.ts — imported by the server and by the client
import type { PermissionMap } from '@pyreon/permissions'

export type Role = 'admin' | 'editor' | 'viewer'
export type User = { id: string; role: Role }
export type Post = { id: string; authorId: string; status: 'draft' | 'published' }

export function policyFor(user: User): PermissionMap {
  const staff = user.role === 'admin' || user.role === 'editor'
  return {
    'posts.read': true,
    'posts.create': staff,
    'posts.update': (post: Post) => staff || post.authorId === user.id,
    'posts.delete': (post: Post) =>
      user.role === 'admin' || (post.authorId === user.id && post.status === 'draft'),
    'users.manage': user.role === 'admin',
  }
}
```

Predicates are functions, so they cannot travel over JSON. Do not send the client a permission map; send the user (`{ id, role }`) from a server loader or `/api/me` and let the client run the same `policyFor`. The client's copy then cannot drift from the server's.

## How do you check permissions in components?

```tsx
import { Show } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { watch } from '@pyreon/reactivity'
import { PermissionsProvider, createPermissions, usePermissions } from '@pyreon/permissions'
import { policyFor } from './lib/policy'
import type { Post, User } from './lib/policy'

export function PermissionsRoot(props: { user: User | null; children?: VNodeChild }) {
  // Deny by default: no user, empty map, every check is false.
  const can = createPermissions(props.user ? policyFor(props.user) : {})
  watch(
    () => props.user,
    (user) => (user ? can.set(policyFor(user)) : can.clear()),
  )
  return <PermissionsProvider value={can}>{props.children}</PermissionsProvider>
}

export function PostActions(props: { post: Post; onDelete: (post: Post) => void }) {
  const can = usePermissions()
  return (
    <div class="actions">
      <Show when={() => can('posts.update', props.post)}>
        <a href={`/posts/${props.post.id}/edit`}>Edit</a>
      </Show>
      <Show when={() => can('posts.delete', props.post)}>
        <button type="button" onClick={() => props.onDelete(props.post)}>
          Delete
        </button>
      </Show>
    </div>
  )
}
```

What makes this hold up:

- **`can()` is reactive.** It is a signal read, so a `<Show>` condition re-evaluates when the map changes: logout (`can.clear()`), a role change (`can.set(...)`), a plan upgrade (`can.patch({ 'billing.export': true })`). Read it where it renders. `const allowed = can('posts.read')` in the component body captures the answer at mount and never changes.
- **The map is seeded at creation**, so the server-rendered HTML already has the right buttons. `watch` handles later changes without running on the first pass.
- **The provider is per render.** On a server, a module-level `createPermissions()` is shared by every concurrent request, and one user's permissions show up in another's page. Create it inside the tree, per request, as above.
- **Unknown means no.** An empty map denies everything, a key with no entry is denied, and a predicate that throws (`post.authorId` on `undefined` because the caller forgot the context) is treated as denied rather than crashing the render.

`set` replaces the whole map; `patch` merges into it. Calling `set({ 'billing.export': true })` for an upgrade silently removes every other permission.

## How do you enforce the same rule on the server?

The check that matters, in a `@pyreon/zero` API route using its signed-cookie session (`sessionMiddleware` from `@pyreon/zero/session` in your server's middleware). `findPost` and `removePost` stand for your data layer:

```ts
// src/routes/api/posts/[id].ts
import { createPermissions } from '@pyreon/permissions'
import type { ApiContext } from '@pyreon/zero/api-routes'
import { getSession } from '@pyreon/zero/session'
import { policyFor } from '../../../lib/policy'
import type { Role } from '../../../lib/policy'
import { findPost, removePost } from '../../../lib/posts'

export async function DELETE(ctx: ApiContext) {
  const session = getSession<{ userId?: string; role?: Role }>(ctx)
  const userId = session.get('userId')
  const role = session.get('role')
  if (!userId || !role) return new Response(null, { status: 401 })

  const post = await findPost(ctx.params.id)
  if (!post) return new Response(null, { status: 404 })

  const can = createPermissions(policyFor({ id: userId, role }))
  if (!can('posts.delete', post)) return new Response(null, { status: 403 })

  await removePost(post.id)
  return new Response(null, { status: 204 })
}
```

The rules that keep it honest:

- **Identity comes from the server's session, never from the request body.** A `role` field in JSON, a header the client sets, or a JWT you decode without verifying are all things the caller controls.
- **Load the resource from your database before checking ownership.** Checking `authorId` from the request body checks what the caller claims.
- **401 for "who are you?", 403 for "not allowed", 404 when the user may not even know it exists.** Returning 403 for another tenant's record confirms the record exists; many apps return 404 there.
- **A role stored in the session can be stale.** If an admin demotes someone, their cookie still says `editor` until it is re-issued. For sensitive operations, read the current role from the database.

When the client gets a 403 anyway (the role changed elsewhere), reload the user, `can.set(...)` the fresh policy, and say what happened.

## How should routes use permissions?

A route guard keeps people out of pages they cannot use. In `@pyreon/router`, a `beforeEnter` guard that returns a path redirects there, and guards run on the server for the first request as well as on client navigations, so guarded content never reaches the DOM. Return `'/login'` when there is no user and a "no access" page when there is one without the permission. Treat the guard as convenience as well: the page's data still comes from server loaders and API routes that check on their own. On the server a guard can only use what the request carries; one that reads browser state cannot protect the server-rendered HTML.

## Should you hide, disable or explain?

| Situation | Do | Why |
| --- | --- | --- |
| The user can never have this (another role's admin tools) | Hide it | Showing it adds noise and invites support tickets. |
| The user could get it (higher plan, request access) | Show it with an explanation or an upgrade path | Hiding it hides the product. |
| Temporarily unavailable (record locked, quota reached) | Disable it with the reason next to it | The user needs to know it exists and why it is off. |
| Destructive actions on others' content | Hide unless permitted | Fewer chances for a mistaken click. |

A note on "disable": a native `disabled` button is skipped by Tab and its reason is easy to miss for screen-reader users. If the explanation matters, keep the button focusable with `aria-disabled="true"`, ignore its clicks, and link the reason with `aria-describedby`.

## Common mistakes and their symptoms

| Mistake | Symptom |
| --- | --- |
| Hiding the button, no server check | Anyone with the endpoint URL can perform the action. |
| Role or user id read from the request body | A user edits the request and becomes admin. |
| A module-level permissions instance during SSR | Occasional pages rendered with another user's buttons. |
| `const allowed = can('x')` in the body | Buttons do not change after login, logout or an upgrade. |
| `set` used for an incremental change | Every other permission disappears. |
| `admin.*` meant to cover `admin.users.list` | Denied: `*` matches one segment; use `admin.**` for a subtree. |
| No handling for 403 | A button that fails on every click until reload. |

## Checklist

- [ ] Every mutating endpoint checks permission on the server with server-side identity.
- [ ] One policy module is shared by server and client; the client receives the user, not the map.
- [ ] Deny by default; the client starts with an empty map until the user is known.
- [ ] Permission instances are per request on the server.
- [ ] `can()` is read inside JSX, `<Show>`, `computed` or `effect`.
- [ ] Route guards redirect to login or a no-access page; page data is checked again in server loaders and API routes.
- [ ] Hide, disable or explain is a deliberate choice per control.
- [ ] A 403 refreshes the user's permissions and explains itself.

Wildcards (`posts.*`, `billing.**`), `can.all` / `can.any`, `can.assert` for imperative guards and the full API are on the [permissions docs page](https://pyreon.dev/docs/permissions). Start a project to try it: `npm create @pyreon/zero@latest`.
