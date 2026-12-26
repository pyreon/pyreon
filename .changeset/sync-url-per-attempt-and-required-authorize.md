---
'@pyreon/sync': minor
---

`connectViaWebSocket(doc, url)` also accepts a function for `url`, returning a string or a promise of one. It is called for the first attempt and for every reconnect, so the token in the URL can be short-lived. A function that throws or rejects is a failed attempt, retried with the same backoff, and `disconnect()` while it is pending opens no socket. With `reconnect: false`, `whenSynced()` now rejects when the one attempt ends before it synced.

**Breaking:** `createSyncServer` does not start without `authorize`. Pass the function that decides who may join a room, or `authorize: 'everyone'` when every client that can reach the relay may join every room.

```ts
// before
await createSyncServer({ port: 1234 })
// after, for local development or a relay that is meant to be public
await createSyncServer({ port: 1234, authorize: 'everyone' })
```

**Breaking:** `maxPayload` defaults to 16 MiB (before: 100 MiB). A client that joins a room which lacks its document sends the whole document in one frame, so set `maxPayload` when your documents are larger. The client warns in development when the relay closes it for this (1009).

**Breaking:** `authorize` that throws or rejects closes the connection with 1013 (before: 4401) and is logged, and the client tries again. Return `false` to refuse for good.

Upgrade: manual — pass `authorize` to `createSyncServer`, where `authorize: 'everyone'` keeps a relay open to everybody. Return `false` where your `authorize` throws to refuse somebody. Set `maxPayload` if a document can be larger than 16 MiB. With `reconnect: false`, handle the rejection of `whenSynced()`.
