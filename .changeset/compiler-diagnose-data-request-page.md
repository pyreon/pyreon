---
"@pyreon/compiler": patch
---

`diagnose` explains a data request answered with a page (#5084): the router's refusal to load it as a document (the URL already on screen, a hash or memory router, a path that is not a plain same-origin path) and the `data endpoint returned HTTP 401` / `403` an older router threw for a refusing gate, with what to check in front of `/_pyreon/data`; and a `hasServerLoader` route on a router without the `serverData()` client.

Upgrade: none
