---
"@pyreon/router": minor
"@pyreon/zero": minor
"@pyreon/create-zero": patch
"@pyreon/compiler": patch
---

The address of a folder that has a `_layout.tsx` and no `index.tsx` is not found: status 404 and the not-found page, on the server, in the browser, in a static build and in development. Until now it showed the empty layout with status 200, and with a layout at `[lang]/_layout.tsx` so did every unknown address of one part. An address that only such a layout had goes to another route now that matches it, for example `[page].tsx`, or the `index.tsx` of another route group. In development the console names the missing file once.

The not-found page of a folder that has only a `_layout.tsx` and a `_404.tsx` stands in that layout now, as in any other folder.

A route table you write by hand works as before: a record with a `component` and `children` is a page at its own address. New is `layout: true` on a record, which says that the component is only the frame of its children.

`createServer({ notFoundComponent })`, for an app without a `_404.tsx`, asks the router which addresses are pages. It answered 404 for a page below a layout, such as `docs/start.tsx`, and at an address without its optional parameter.

The dashboard template of `create-zero` sends `/app` to its overview.

Upgrade: manual — a folder with a layout needs an `index.tsx` for its own address; an empty one is enough. In a route table by hand nothing changes.
