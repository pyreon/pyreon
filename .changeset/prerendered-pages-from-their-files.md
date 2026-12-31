---
"@pyreon/zero": minor
---

A prerendered page (`renderMode: 'ssg'` in an app with a server) comes from its file on every host. `vercelAdapter()`, `netlifyAdapter({ edge: true })` and `denoAdapter()` send the file now, as the servers for Node and Bun, Cloudflare and Netlify's Node function do. The loader of the page runs in the build and not at each request, so it may read what only the build has.

- What a form posts to the page goes to the server.
- With `ssg.format: 'file'`, the servers for Node and Bun send the file too (`/about.html` for `/about`), and a slash at the end of the address makes no difference. Nor does it in `ssg.paths`: `/about/` is the page `/about`, also in a `sitemap.xml` with `useSsgPaths`. For addresses with the slash there, set `trailingSlash: 'always'` of the sitemap.
- An address with an encoded slash or an empty part (`/a%2Fb`, `//`) is for the server.
- On Vercel the file has the same security headers as an answer of the server.

Middleware runs for a request, and a prerendered page is sent from its file. So the build stops at a prerendered page with a `middleware` in its own file or in a `_layout` above it, with every adapter, and names both. It also stops at an address in `ssg.paths` that has such a `_layout` and no page. The new option `ssg.withoutMiddleware` takes the pages that need none: `zero({ ssg: { withoutMiddleware: ['/docs/**'] } })`.

Upgrade: manual — when the build stops at a prerendered page with middleware, export `renderMode = 'ssr'` from the page, or name the page in `ssg.withoutMiddleware`.
