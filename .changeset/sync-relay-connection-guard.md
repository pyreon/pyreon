---
'@pyreon/sync': patch
---

The relay (`createSyncServer`) handles every connection on its own and limits what it keeps for one client.

- The upgrade's request target is read as a path and a query only, so `//notes` is the room `notes`, and a target that is no URL closes that socket with 1008. Any unexpected error while a socket is handled closes that socket with 1011 and is logged; the relay and every other client keep running.
- `authorize` that gives no answer within `authorizeTimeoutMs` (new, 10 s) closes the connection with 1013 and is logged; the client tries again. `0` waits forever.
- The relay reads nothing from a client until `authorize` has answered, and at most 1 MiB from one it refused (on Bun: one frame up to `maxPayload`, until the timer ends it). A client it dropped is not served any more.
- New `maxBufferedBytes` (16 MiB): a client that reads slower than the room writes is dropped once that much waits for it, and syncs again when it reconnects.
- An `allowedOrigins` function lets an origin in by returning exactly `true`. One that throws or returns a promise refuses it (4403); do an async check in `authorize`.
- An attached relay (`server`) takes only the server's upgrades. The server's `error` event stays the app's to handle.
- The relay checks the owner of every entry in a presence update.
- The delay before `connectViaWebSocket` reconnects starts over after a sync, not as soon as a socket opens, and keeps growing while the relay closes the connection for a frame that is too large (1009).
