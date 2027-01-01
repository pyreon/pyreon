---
'@pyreon/http': patch
---

On Android a stream that is opened with a `POST` sends its request once

When a connection that was used before broke, Android sent the request of a `useStream` with a body a second time by itself. Now the request goes out once for each connection that the stream opens. An NDJSON stream ends with the error, and an SSE stream connects again as often as `reconnect` says.

Upgrade: none
