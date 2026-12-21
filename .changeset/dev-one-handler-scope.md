---
'@pyreon/zero': patch
---

`zero dev` runs the request pipeline and the page render as one request, as production does (#5135). The pipeline's handler scope stays open across the dev page render (and the dev 404 page) and the page response leaves through it, so an error handler a middleware registered with `registerErrorHandler` hears the page render's errors in dev too, and a per-visitor mark the render sets makes the dev page response private. A request nothing in dev renders releases the scope when its response closes.
