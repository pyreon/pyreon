---
'@pyreon/native-runtime-kotlin': patch
---

On Android a request that may change something is sent once

One `mutate()` could reach the server as two requests on Android: OkHttp repeats a request by itself when a connection that was used before breaks, after a `408`, and after a `503` with `Retry-After: 0`. A `POST`, `PUT`, `PATCH` or `DELETE` is now sent once, as on iOS, with a text body, a file or a form. The app gets the error or the status, and `retry` of `@pyreon/http` decides about a repeat.

- A `GET` is repeated as before.
- A `307` or `308` is still followed with the method and the body: 20 redirects at most, and no `Authorization` header to another origin.
- Another address of the host is still tried while the connection is being opened, because nothing was sent yet.
- An HTTP/2 request that the server refuses before it reads it (`REFUSED_STREAM`) ends with the error too.

An executor of your own that you installed only for this is no longer needed.

Upgrade: none
