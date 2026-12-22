---
'@pyreon/form': minor
'@pyreon/zero': minor
---

Keep what was typed after a failed form post made without JavaScript, safely by default.

- `@pyreon/zero`: a failed no-JS post (status 400 or above) keeps its posted text fields on the server, for that request only (files skipped, 64 KiB cap). `useSubmission(action).echo(name)` reads one of them while the page re-renders; only the values read reach the page and its hydration template. The re-rendered answer is now `Cache-Control: private, no-store` (was `no-store`).
- `@pyreon/form`: `useForm({ echo: useSubmission(action) })` puts a posted value back only into fields registered with `register(field, { echo: true })`. A password or sensitive field cannot take `echo` (a type error, ignored at run time), and checkboxes and files are never echoed.

Upgrade: none
