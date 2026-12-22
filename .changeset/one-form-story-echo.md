---
'@pyreon/form': minor
'@pyreon/zero': minor
---

Keep what was typed after a failed form post made without JavaScript, safely by default.

- `@pyreon/zero`: a failed no-JS post (status 400 or above) keeps its posted text fields on the server, for that request only (files skipped, 64 KiB cap). `useSubmission(action).echo(name)` reads one of them while the page re-renders; only the values read reach the page and its hydration template. The re-rendered answer is now `Cache-Control: private, no-store` (was `no-store`).
- `@pyreon/form`: new subpath `@pyreon/form/echo`. `formEcho(form, useSubmission(action))` returns a binder like `form.register` that puts the posted value back only into the fields bound through it. It never reads a field bound with `registerSensitive`, `registerSensitive` throws for a field it already filled, and checkboxes and files are never echoed. An app that does not import the subpath pays nothing for it.

Upgrade: none
