---
"@pyreon/zero": patch
"@pyreon/router": patch
---

The `404.html` of a static build is the not-found page in every app. Beside a page that has every address at its place, such as `routes/[slug].tsx` or `routes/[...all].tsx`, the build wrote that page into it, for an address that nobody opened. Now it asks for the not-found page itself, so no guard of a page is called for it, and `useRoute()` has the path `/404.html` in the layouts (`/de/404.html` for a language). The `guard` of the layouts around the page is asked: when one refuses or redirects, the file has the page without layouts. A `guard` that returns `false` made an empty file until now.

When every `_404.tsx` stands in a folder below, the file has no content, and the build says so.

Upgrade: none.
