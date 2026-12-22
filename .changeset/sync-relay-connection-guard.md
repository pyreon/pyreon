---
'@pyreon/sync': patch
---

The relay (`createSyncServer`) handles every connection on its own and limits what it keeps for one client.

- The upgrade's request target is read as a path and a query only, so `//notes` is the room `notes`, and a target that is no URL closes that socket with 1008. Any unexpected error while a socket is handled closes that socket with 1011 and is logged; the relay and every other client keep running.
- **`maxPayload` now defaults to 16 MiB** (`ws` allows 100 MiB). A client that joins a room which lacks its document sends the whole document in one frame, so set `maxPayload` when your documents are larger. The client warns in development when the relay closes it for this.
- **`authorize` that throws or rejects closes the connection with 1013, and the client tries again.** So does one that gives no answer within `authorizeTimeoutMs` (new, 10 s). Both are logged. Return `false` to refuse for good (4401).
- The relay reads nothing from a client until `authorize` has answered.
- New `maxBufferedBytes` (16 MiB): a client that reads slower than the room writes is dropped once that much waits for it, and syncs again when it reconnects.
- An `allowedOrigins` function lets an origin in by returning exactly `true`. One that throws or returns a promise refuses it (4403); do an async check in `authorize`.
- An attached relay (`server`) takes only the server's upgrades. The server's `error` event stays the app's to handle.
- The relay checks the owner of every entry in a presence update.
- The delay before `connectViaWebSocket` reconnects starts over after a sync, not as soon as a socket opens.
