# @pyreon/sync

## API

- `syncedSignal({ doc, key, initial })` binds a scalar CRDT entry (create-if-missing); `syncedStore(initial, { doc })` builds a flat store of synced fields. A synced signal is a normal signal (`wrapSignal`); write with `.set(v)`.
- Engine seam: `CrdtAdapter`/`CrdtDoc`/`CrdtMap`, with `FakeCrdtAdapter` as the test double.
- `PyreonCrdtAdapter`/`PyreonCrdtDoc` (main entry): a dependency-free last-writer-wins scalar-map engine (Lamport clock, actor-id tie-break) that PMTC can lower to native. `connectPyreonSync` is its JSON transport; `createNativeSyncHost` bridges it to a native runtime. Rich text/lists stay on Yjs.
- `@pyreon/sync/yjs`: `createYjsDoc`, `syncedText` (Y.Text), `syncedList` (Y.Array, render with keyed `<For>`), `syncedAwareness` (ephemeral presence/cursors), `persistViaIndexedDB`, `connectViaBroadcastChannel`, `connectViaWebSocket`.
- `@pyreon/sync/server`: `createSyncServer({ authorize, allowedOrigins? })` with a per-room authoritative Y.Doc. `authorize` is required (a hook, or `'everyone'` for an open relay); the relay rejects with a `[Pyreon]` error without it. A browser upgrade whose `Origin` is not same-origin with `Host` (or listed in `allowedOrigins`) is closed 4403 BEFORE `authorize` (cross-site WebSocket hijacking guard); no `Origin` = non-browser client, unaffected. `AuthorizeContext.origin` carries the header.
- What the relay keeps for one client is bounded. The socket is PAUSED until `authorize` has answered (no buffer of its own; never add one), so anything that closes such a socket must also `resume()` it (`refuse`, `close()`), or the closing handshake is never read. A refused socket is read for 1 MiB and 5 s at most, counted on `req.socket` because `ws` shows a frame only when it is complete. Bun reports no `data` there, so on Bun the limit is one frame of `maxPayload` and 1 s. Frames that were parsed before `terminate()` still arrive: check `readyState` before any work. Frames go out through `makeSender` only: past `maxBufferedBytes` it terminates the socket, and only the one document state a client joins with is exempt. `authorize` that throws or times out is 1013 (retry), a returned "no" is 4401 (final). Attached mode uses `noServer` plus our own `upgrade` listener, because `ws` given a `server` also re-emits that server's `error`.
- The client's backoff starts over in `markSynced`, not in `onopen`: a relay that accepts and then closes is still a failure. A 1009 takes that reset back, because the next connection sends the same frame.
- The relay is the last caller of its own socket listeners, so it catches for them: the connection handler is one async function (`accept`) whose rejection goes to `closeFailed`, and `message` / `close` run through `guarded`. A failure closes that ONE socket with 1011. A new listener on a socket goes through `guarded` too. The request target is read by `parseTarget` only (path and query, never a host; `null` closes with 1008).

## Update loop

- `.set(v)` writes only the CRDT. The map `observe` callback is the single writer of the base signal, for local and remote changes alike.
- Loops are prevented in the transport (it re-broadcasts `LOCAL_ORIGIN` and applies inbound updates as `REMOTE_ORIGIN`), never by gating the observer.

## Seeding and ordering

- The create-if-missing seed defers until first sync when a transport is attached; it is immediate when there is no transport or the doc has already synced. Writing a default before sync lets it tie-break against a peer's real value on Yjs's random client id — a permanent lost update.
- `initial` is shown as the optimistic local value; the CRDT write lands only if the key is still absent after sync. The deferral is cancelled on dispose.
- The seam is doc-owned and engine-neutral: `src/crdt/doc-sync.ts` (`registerDocTransport`, `docHasUnsyncedTransport`, `whenDocSynced`).
- `connectViaWebSocket(doc, url)`: `url` may be a function, called for every attempt. It runs inside a promise, so a throw, a rejection and a value `WebSocket` refuses are all one failed attempt (`attemptOver`: backoff, or the final rejection of `whenSynced()` without `reconnect`). Check `closed` after every await.
- `WebSocketTransport` exposes a reactive `synced` signal and `whenSynced()` (true after the initial state-vector round trip; resets on disconnect).
- Attach the transport and persistence before creating synced signals. Create `syncedAwareness` before connecting.
- Limitation: two fresh peers seeding an empty room with different `initial` values still tie-break. Gate app-level defaults behind `await transport.whenSynced()`.
- Awareness lifecycle is owned by the doc. A view's `dispose()` only detaches its own listener; `doc.destroy()` tears the awareness down.

## Limits

- CRDTs prevent lost updates, not semantic conflicts. A synced app ships roughly 60 KB+ gzipped (Yjs).
