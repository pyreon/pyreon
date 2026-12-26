---
'@pyreon/zero': patch
---

The Node server answers the next request on a connection also when a handler passed the request body on and nothing reads it to the end, for example with `request.clone()`, `new Request(request)` or a `fetch` to a server that answers early. When nothing was taken from such a body for as long as Node keeps an idle connection (about 5 seconds), the rest of it is received and dropped. A slow reader has as much time as before, and code that comes back to a dropped body gets an error, never a shortened body.
