---
"@pyreon/zero": patch
---

The `404.html` of a static build is the not-found page in every app. Beside a page that has every address at its place, such as `routes/[slug].tsx` or `routes/[...all].tsx`, the build wrote that page into it, for an address that nobody opened. Now it asks for the not-found page itself, so no guard of a page is called for it, and `useRoute()` has the path `/404.html` in the layouts (`/de/404.html` for a language).

Upgrade: none.
