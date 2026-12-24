---
'@pyreon/router': minor
---

`safeRedirectLocation(target, base)` takes the base path of the app and puts it in front of a path of the app, as the router does in the browser: `/login` is `/app/login`, and a refused target is `/app/`. A path that has the base already and another origin stay as they are. Without `base` nothing changes.
