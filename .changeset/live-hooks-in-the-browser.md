---
'@pyreon/query': patch
---

`useSubscription`, `useSSE` and `useStream` connect in the browser only. The server renders the status the browser starts with: `connecting`, or while `enabled` is false `disconnected` (`idle` for `useStream`). `useSSE().readyState()` is the same on both sides too, and `useSSE().close()` works during a server render.
