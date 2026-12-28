---
"@pyreon/zero": minor
---

`mode: 'auto'` and the favicon by convention (`src/favicon.svg`, `src/favicon.png`) look for their files below Vite's `root`. `vite build apps/web` in the root of a monorepo writes the same app as `vite build` inside `apps/web`.

`mode: 'auto'` builds a server also when every page is static, if something in `src/` needs one: an API route, a server action or a server island. The line that announces the mode names the file. With `adapter: 'static'` the pages alone decide, as before.

Upgrade: manual. An app with `mode: 'auto'`, static pages only, and an API route, a server action or a server island was built as files and is now built with a server, so its output has a server to start or to deploy. To keep the static output, write `mode: 'ssg'`.
