---
'@pyreon/http': patch
---

On Android a stream that is opened with a `POST` sends its request once, and follows a redirect as on the web

When a connection that was used before broke, Android sent the request of a `useStream` with a body a second time by itself. Now the request goes out once for each connection that the stream opens. An NDJSON stream ends with the error, and an SSE stream connects again as often as `reconnect` says.

Redirects follow the rules of `fetch`. After a `307` or `308` a `POST` goes to the new address with its body; before, the stream ended with the error `HTTP 307`. After a `301`, `302` or `303` a `POST` becomes a `GET`. After a `302` a `PUT` keeps its method and its body; before, it became a `GET` without a body. Another origin does not get the `Authorization` header.

Upgrade: none
