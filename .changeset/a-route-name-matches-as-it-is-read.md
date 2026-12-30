---
"@pyreon/router": patch
"@pyreon/server": patch
"@pyreon/compiler": patch
---

A page whose name has an accent, a space or a sign answers every way to write its address, on the server, after a reload and after a click: `routes/café.tsx` is `/café` and `/caf%C3%A9`, and `/docs/@acme` is also `/docs/%40acme`. Links, `useIsActive()`, `matchPath()`, `base`, tabs and the not-found page of a layout compare the same way.

A slash or a percent sign that belongs to a name is written `%2F` or `%25` in the path of a route. Params keep the text that was sent.
