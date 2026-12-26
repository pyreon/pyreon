# @pyreon/sync

> **Status: Experimental.** Outside the semver promise: the API may change in a minor release. See the [stability policy](https://pyreon.dev/docs/stability-and-direction).

Local-first, CRDT-backed sync for signals — **a synced signal is just a signal**, so a remote change drives one fine-grained DOM update instead of a re-render.

When a collaborative or offline change arrives, a fine-grained signal framework can do `apply op → one signal.set → one surgical DOM update`. That is the whole bet of this package: bind a signal to a CRDT entry through `wrapSignal`, and the rest of Pyreon (compiled templates, effects, `<For>`) treats it like any other signal — no special render path, no diff.

> **What ships today.** `@pyreon/sync` ships the engine-independent reactive bridge (`syncedSignal` / `syncedStore`) + an in-memory `FakeCrdtAdapter` for tests, **plus the real Yjs engine adapter at the `@pyreon/sync/yjs` subpath** (`yjs` stays out of the core entry) with **IndexedDB offline persistence** (`persistViaIndexedDB`), **same-origin cross-tab sync** (`connectViaBroadcastChannel`), **collaborative text + lists** (`syncedText` / `syncedList` — Y.Text character-merge + Y.Array positional merge), a **pure-TS multiplatform engine** (`pyreonAdapter` / `createNativeSyncHost` — the same merge math + wire protocol PMTC lowers to a native peer), and **cross-device sync** — a **WebSocket transport** (`connectViaWebSocket`) + a **relay server with per-room/per-doc authz** (`createSyncServer`, server-only at `@pyreon/sync/server`). **Not yet**: a turnkey-platform adapter, and a `@pyreon/zero` adapter extension to mount the relay on its Node/Bun server. See the [roadmap](#roadmap). v1 binds **scalar** map fields + collaborative text + lists.

## Install

```bash
bun add @pyreon/sync @pyreon/reactivity
bun add ws # only for the relay, @pyreon/sync/server
```

## Quick start

```ts
import { syncedSignal, FakeCrdtAdapter } from '@pyreon/sync'

const doc = new FakeCrdtAdapter().createDoc()
const title = syncedSignal({ doc, key: 'title', initial: 'Untitled' })

// In a template:  <h1>{title()}</h1>
// Editing `title` anywhere — locally or from a peer — patches just that <h1>.
title.set('Roadmap')
title() // 'Roadmap'

title.dispose() // detach the CRDT observer (or rely on onCleanup in a scope)
```

A flat store of synced fields over one map:

```ts
import { syncedStore } from '@pyreon/sync'

const store = syncedStore({ title: 'Untitled', done: false }, { doc })
store.title.set('Ship it')
store.done() // false
store.dispose()
```

Two peers, in memory (the transport stand-in for tests):

```ts
import { FakeCrdtAdapter, connectFakeDocs, syncedSignal } from '@pyreon/sync'

const a = new FakeCrdtAdapter().createDoc()
const b = new FakeCrdtAdapter().createDoc()
const link = connectFakeDocs(a, b)

const ta = syncedSignal({ doc: a, key: 'title', initial: '' })
const tb = syncedSignal({ doc: b, key: 'title', initial: '' })

ta.set('hello') // relays to b under REMOTE origin — never echoed back to a
tb() // 'hello'

link.disconnect()
```

## Real engine: Yjs (`@pyreon/sync/yjs`)

The Yjs adapter lives at a subpath so `yjs` never enters the core `@pyreon/sync`
bundle. The bridge runs over it **unchanged** — the `CrdtAdapter` seam was shaped
to match Yjs (`doc.transact(fn, origin)` + `Y.Map.observe(event.keysChanged, txn.origin)`):

```ts
import { syncedSignal } from '@pyreon/sync'
import { createYjsDoc, connectYDocs } from '@pyreon/sync/yjs'

const a = createYjsDoc() // wraps a fresh Y.Doc (or pass your own: createYjsDoc(yDoc))
const b = createYjsDoc()
connectYDocs(a, b) // in-memory peer link (the transport stand-in)

const ta = syncedSignal({ doc: a, key: 'title', initial: '' })
const tb = syncedSignal({ doc: b, key: 'title', initial: '' })

ta.set('hello')
tb() // 'hello' — same bridge, real CRDT underneath
```

Because it is a real CRDT, `connectYDocs` also converges **offline** edits on
reconnect (it exchanges state vectors first) — two docs that diverged while
disconnected merge with no lost op.

`connectYDocs` is **pairwise**: it forwards edits made on either of its two docs
and never re-forwards an update a doc received over a link. A chain
`connectYDocs(device1, relay)` + `connectYDocs(relay, device2)` therefore does
NOT carry live edits from `device1` to `device2`; they stop at `relay` (and only
reach `device2` when that second link connects again and merges state). For
more than two documents, link every pair directly, or use a transport whose hub
relays: `connectViaWebSocket` against `createSyncServer`, or
`connectViaBroadcastChannel` for same-origin tabs.

For same-origin **tabs / windows**, `connectViaBroadcastChannel(doc, room)` syncs
over `BroadcastChannel` (zero network, the canonical local-first multi-tab
transport) with a minimal state-vector handshake so a late-joining tab converges,
not just live edits. The `examples/fixtures/sync-yjs` app + its real-Chromium
two-tab e2e (`e2e/sync-yjs-demo.spec.ts`) prove the headline end-to-end: an edit
in one tab patches exactly the bound text node in the other (compiled
`_bindText`), no re-render.

For **offline durability**, `persistViaIndexedDB(doc, dbName)` persists the doc
to IndexedDB so edits survive a reload and the app works offline. It uses the
database layout of `y-indexeddb`, so data stored by either is read by the other.
Await its `whenSynced` BEFORE creating `syncedSignal`s so create-if-missing
adopts the persisted value rather than racing a fresh seed against the async load
(it rejects when IndexedDB cannot be opened; the doc then stays in memory only):

```ts
const doc = createYjsDoc()
const persist = persistViaIndexedDB(doc, 'my-app-doc')
await persist.whenSynced
const title = syncedSignal({ doc, key: 'title', initial: 'Untitled' })
```

`createYjsDoc().yDoc` exposes the underlying `Y.Doc` so the WebSocket transport
([below](#cross-device-sync--websocket-transport--relay-pyreonsyncserver)) and
persistence layers can wire its update stream. Note CRDTs guarantee *convergence*,
not *intent*: a scalar last-writer-wins still picks one value when two peers edit
the same field concurrently — both peers agree, but the loser's value is dropped.

### Collaborative text — `syncedText`

For a string that two people edit at once, `syncedText(doc, key)` binds a
`Signal<string>` to a Yjs `Y.Text` — a **character-level CRDT**. Unlike a scalar
`syncedSignal` (last-writer-wins, which drops the loser's value), concurrent
edits to different regions are **both kept**, with no lost characters:

```ts
import { createYjsDoc, syncedText } from '@pyreon/sync/yjs'

const body = syncedText(doc, 'body')
body.insert(0, 'Hello ')      // positional ops Y.Text merges faithfully
body.delete(0, 6)
body.set(textareaEl.value)    // or a whole-text replace (minimal prefix/suffix diff)
// <textarea value={body()} onInput={e => body.set(e.currentTarget.value)} />
```

Two tabs typing concurrently converge to a string containing **both** their
edits (proven by the `examples/fixtures/sync-yjs` textarea + its real-Chromium
two-tab e2e). It is engine-specific (lives in `@pyreon/sync/yjs`) — collaborative
text is inherently coupled to the CRDT's text type, so it is not behind the
engine-neutral seam.

For **collaborative lists**, `syncedList(doc, key)` binds a `Signal<T[]>` to a
`Y.Array` — the same positional-merge story: concurrent `push` / `insert` /
`delete` from two peers are all kept, no item dropped. Render it with a keyed
`<For each={() => list()} by={…}>` so a remote change reconciles O(changed). Also
engine-specific (in `@pyreon/sync/yjs`).

## Cross-device sync — WebSocket transport + relay (`@pyreon/sync/server`)

`connectViaBroadcastChannel` only bridges same-origin tabs. For real
cross-device sync, point a doc at a relay over WebSocket:

```ts
// client (browser / Node 22+ / Bun / Deno — uses the global WebSocket)
import { connectViaWebSocket, createYjsDoc } from '@pyreon/sync/yjs'

const doc = createYjsDoc()
// The token goes in the query string: browser WebSockets can't set headers. URLs
// are commonly written to access logs, so never send your session token here.
// The function is called for every attempt: fetch a token that opens this room
// only and is valid for about a minute. A plain string works too; every attempt
// then uses that same URL. A function that throws or rejects is retried.
const transport = connectViaWebSocket(doc, async () => {
  const res = await fetch('/api/sync-token?room=my-room', { method: 'POST' })
  if (!res.ok) throw new Error(`no sync token: ${res.status}`)
  return `wss://sync.example.com/my-room?token=${encodeURIComponent(await res.text())}`
})
// reconnects with exponential backoff by default; a 4401 (authz) close is terminal.

// Attach the transport BEFORE creating synced signals — `syncedSignal`'s
// create-if-missing seed then DEFERS until the first sync round-trip, so a fresh
// peer's default never clobbers a peer's real value on Yjs's clientId tie-break.
const title = syncedSignal({ doc, key: 'title', initial: 'Untitled' })

// `synced` is a reactive signal (the y-websocket convention): false until the
// initial sync round-trip completes, resets on disconnect, re-true on reconnect.
transport.synced() // → false, then true
await transport.whenSynced() // gate your OWN default writes on this
```

> **No lost-update seed (#2380).** `syncedSignal` used to write `initial` into the
> CRDT the instant the key was locally absent — _before_ syncing. Two fresh peers
> both seeded, and a seed still concurrent with a peer's real `.set()` could
> clobber it on Yjs's **random-clientId** tie-break. The seed now defers until
> first sync when a transport is attached (immediate when alone). `initial` still
> shows optimistically; the CRDT write lands only if the key is still absent after
> sync. **Residual:** two _fresh_ peers seeding an _empty_ room with _different_
> defaults for the same key still tie-break — gate app-level defaults behind
> `await transport.whenSynced()`.

```ts
// relay (Node / Bun — server-only subpath, never enters a client bundle)
import { createSyncServer } from '@pyreon/sync/server'

const relay = await createSyncServer({
  port: 8787,
  // Required: who may join a room. Pass `'everyone'` for an open relay.
  // Reject → the socket is closed (code 4401) before any doc data flows.
  authorize: async ({ room, token, req }) => isMember(room, token),
})
```

`authorize` may also return `'read'` for a **read-only** client: it receives the
document, live updates and presence, and may publish its own presence, but every
document update it sends is dropped at the relay. The relay reads nothing from a
client until `authorize` has answered; what the client sends meanwhile waits on
the network, in order. A hook that throws, rejects or does not answer within
`authorizeTimeoutMs` has given no answer: that is logged and closed with 1013,
and the client tries again. Return `false` to refuse for good. `whenSynced()`
**rejects** on a 4401 refusal, after `disconnect()`, and when the connection ends
with `reconnect: false`, so an awaiter never hangs on a transport that cannot sync.

Operational limits (all optional):

```ts
await createSyncServer({
  port: 8787,
  authorize,
  heartbeatIntervalMs: 30_000, // default; ping each socket, terminate half-open ones. 0 = off
  authorizeTimeoutMs: 10_000,  // default; no answer by then → 1013. 0 = wait forever
  maxPayload: 16 * 1024 * 1024, // default; largest inbound frame (bytes) → 1009 past it
  maxBufferedBytes: 16 * 1024 * 1024, // default; live updates kept for a client that reads slowly
  maxRooms: 10_000,             // refuse a connection that would OPEN a room past the cap (1013)
})
```

Set `maxPayload` above your largest document, because a client that joins a room
which lacks its document sends all of it in one frame. In a public room keep it as
low as that allows: it is what one frame of one client can make the relay hold. A client past
`maxBufferedBytes` is dropped; it reconnects and receives the current state. The
document a client is sent when it joins does not count towards that limit.

The relay also refuses an awareness (presence) update that names a clientId
owned by another connection, so a client cannot overwrite a peer's cursor — or
get the peer's presence purged when it disconnects.

Each connection is handled on its own. A request target that is no URL closes
that socket with 1008, and an unexpected error while handling a socket closes it
with 1011 and is logged; every other client stays connected.

**Cross-site pages are refused.** WebSockets are not subject to CORS, and a
browser sends your relay domain's cookies with an upgrade that ANY site's page
opens. So a browser upgrade whose `Origin` is not the relay's own (same host as
the upgrade's `Host`) is closed with **4403** before `authorize` runs. Clients
that send no `Origin` (Node, Bun, native apps) are unaffected. If your app is
served from another origin, or a proxy rewrites `Host`, list it:

```ts
createSyncServer({
  allowedOrigins: ['https://app.example.com'], // or (origin) => boolean
  authorize,
})
```

A function lets an origin in by returning exactly `true`. It is not awaited: do
an async check in `authorize`, which gets the `origin` too.

`authorize` receives the checked `origin` too. If it reads cookies, keep that
list tight — a cookie alone does not prove the page is yours.

> **An open relay has to be asked for.** `createSyncServer` does not start
> without `authorize`. `authorize: 'everyone'` lets every client that can reach
> the port join any room and read and rewrite its document: use it for local
> development, or for a relay that is meant to be public.

One authoritative `Y.Doc` per room: a late-joiner catches up via the
state-vector handshake, each inbound update is applied + fanned out to the
room's other clients, and a room is GC'd when its last client leaves (the relay
is ephemeral — clients keep their own copy via `persistViaIndexedDB`).

To **share a port** with an existing HTTP app (or front the relay with a health
endpoint), attach it to a Node `http.Server` instead of opening its own port —
the caller owns `listen`, the relay only adds upgrade handling:

```ts
import { createServer } from 'node:http'
const http = createServer((_req, res) => res.end('ok'))
await createSyncServer({ server: http, authorize }) // shares http's port
http.listen(8787)
```

The wire protocol is the standard minimal y-protocols sync (state vector →
diff, then live updates), and the same single echo rule as every transport: a
`REMOTE`-origin update is never re-broadcast, so there is no loop. Proven by the
`@pyreon/sync` node integration suite (two clients converge over a real relay,
authz reject/allow, late-join, shared-server mode) **and** a real-Chromium e2e
where two **isolated browser contexts** — no shared BroadcastChannel, no shared
storage — converge purely via the relay.

## How the loop works (and why it can't echo)

A synced signal has a **single source of truth for updates**:

1. `synced.set(v)` writes **only** the CRDT — `doc.transact(() => map.set(key, v), LOCAL)`. It does **not** also write the base signal; doing both would double-apply.
2. `map.observe(...)` fires at every committed transaction — **local and remote alike** — and is the **one** writer of the base signal: `base.set(map.get(key))`.
3. The local echo is harmless: when the observer re-reports the value the base already holds, `base.set` is an `Object.is` no-op (true for scalar values).
4. The **network** loop is prevented in the **transport**, which never re-broadcasts a change it just received (a `REMOTE`-origin update). It is *never* prevented by gating the observer on origin — the observer always applies.

This is exactly how `y-websocket` handles it; `connectFakeDocs` models the same rule.

## The engine seam

The bridge is written against a small, engine-neutral interface and imports no CRDT engine:

```ts
interface CrdtAdapter {
  createDoc(): CrdtDoc
}
interface CrdtDoc {
  getMap(name: string): CrdtMap
  transact(fn: () => void, origin?: CrdtOrigin): void
  dispose(): void
}
interface CrdtMap {
  get(key: string): unknown
  set(key: string, value: unknown): void
  has(key: string): boolean
  keys(): string[]
  observe(cb: (changedKeys: ReadonlySet<string>, origin: CrdtOrigin) => void): () => void
}
```

Implement those three for an engine and the bridge runs unchanged over it. The
in-memory `FakeCrdtAdapter` is the reference implementation. Swapping engines
re-platforms the *infrastructure* (persistence / transport / relay) — **not**
this client bridge.

## Multiplatform engine

The Yjs engine (above) gives rich sequence CRDTs but is a web-only npm
**engine** — the Pyreon Multi-Target Compiler lowers your *source*, not npm
libraries. `@pyreon/sync` also ships a second, **pure-TS** engine that PMTC
CAN lower, so a web peer and a native (iOS/Android) peer run byte-identical
merge math and converge over one shared wire protocol.

```ts
import { pyreonAdapter, syncedSignal } from '@pyreon/sync'

const adapter = pyreonAdapter()          // dependency-free scalar-map CRDT
const doc = adapter.createDoc()
const title = syncedSignal({ doc, key: 'title', initial: 'Untitled' })
title.set('Roadmap')
```

`PyreonCrdtDoc` is a **state-based (CvRDT) LWW register map** — no `yjs`, only
`Map`, numbers, and comparisons. Each register carries a Lamport-clock
timestamp + the writing peer's `actor` id; a write bumps the doc's monotonic
clock, and a receive advances it to `max(local, incoming)` so a later local
write always out-ranks anything seen. Merge is deterministic (higher clock
wins; an equal clock is broken by the higher actor id), so merging full
states — any subset of ops, in any order, with duplicates — always converges.
`createActorId()` mints a peer id (`crypto.randomUUID`, falling back through
`getRandomValues` to a process-unique counter+random string); persist it for a
stable device identity, and never share one live id across two peers.

The client **transport** is pure JSON over any string duplex — no binary
framing — so it runs unchanged on web and inside a native JS runtime
(JavaScriptCore/V8 bridged to native signals):

```ts
import { connectPyreonSync, webSocketChannel } from '@pyreon/sync'

const channel = webSocketChannel('wss://sync.example.com/my-room')
const { disconnect } = connectPyreonSync(doc, channel)
```

`SyncChannel` is a 4-method duplex (`send` / `onMessage` / `onOpen` /
`close`), so any transport binding works — a WebSocket, a WebView
`postMessage` bridge, an in-memory pair for tests. `webSocketChannel` is the
WebSocket implementation of it; pass `WebSocketImpl` to inject `ws` (older
Node) or a native shim.

### `createNativeSyncHost` — the native runtime contract

`createNativeSyncHost` is the JS side of the bridge a native host (iOS
JavaScriptCore / an Android JS engine) drives: it evaluates the
`@pyreon/sync` bundle, injects a platform-socket-backed `WebSocketCtor`, and
for each synced key the native UI binds, calls `host.observe(map, key, cb)`
with a callback that sets the corresponding native signal (`@State` /
`mutableStateOf`); a native UI write calls `host.set(map, key, value)`.
Everything — engine, transport, this bridge — is pure JS, so identical code
runs on every target; the native host only owns JS↔native value marshalling.
v1 values crossing the boundary are scalars (string/number/boolean/null).

```ts
import { createNativeSyncHost } from '@pyreon/sync'

const host = createNativeSyncHost({
  actor: 'device-1',
  url: 'wss://sync.example.com/my-room', // omit for a local-only doc
})
const unobserve = host.observe('doc', 'title', (value) => { /* set native @State */ })
host.set('doc', 'title', 'Hello') // a native UI edit
host.dispose() // tears down the transport + document
```

The pure-TS engine and the Yjs engine are **not interchangeable on the wire**
— they're separate CRDT implementations behind the same `CrdtAdapter` seam,
for different jobs. Use the Yjs engine (`@pyreon/sync/yjs`) for rich web-only
collaborative text/lists; use `pyreonAdapter()` / `createNativeSyncHost` when
a native target needs to be a real peer in the sync graph.

## Roadmap

| Phase | Scope | Status |
| --- | --- | --- |
| Bridge | `syncedSignal` / `syncedStore` + `CrdtAdapter` seam + in-memory adapter | ✅ shipped |
| Yjs engine adapter | raw `Y.Doc` behind the seam (`@pyreon/sync/yjs`) + in-memory peer link | ✅ shipped |
| Multiplatform engine | pure-TS LWW register-map engine (`PyreonCrdtAdapter`) + JSON transport (`connectPyreonSync`) + native-host bridge (`createNativeSyncHost`) — one wire protocol for web AND native peers | ✅ shipped |
| Turnkey engine adapter | a managed platform (e.g. Jazz) behind the same seam, for the raw-vs-turnkey decision | planned |
| Persistence | IndexedDB offline durability (`persistViaIndexedDB`) | ✅ shipped |
| Cross-tab transport | same-origin `BroadcastChannel` sync (`connectViaBroadcastChannel`) | ✅ shipped |
| Cross-device transport | WebSocket channel (`connectViaWebSocket`, auto-reconnect) | ✅ shipped |
| Relay | standalone server (`createSyncServer`) with per-room/per-doc authz + attach-to-existing-http-server | ✅ shipped |
| Collaborative text | `Y.Text` via `syncedText` (character-level merge) | ✅ shipped |
| List collections | `Y.Array` via `syncedList` (positional merge) | ✅ shipped |
| Relay on `@pyreon/zero` | mount `createSyncServer({ server })` on zero's Node/Bun adapter | planned |

## Sign-out

`resetScope('user')` (from `@pyreon/reactivity`) ends the connections and the awareness of a document, deletes its database, and leaves an empty document, without sending a deletion to any peer. Connect it again for the next user, with a room, a channel and a database name of their own. `createYjsDoc({ perUser: false })` leaves a document alone.

## Honest limits

- **CRDTs prevent lost *updates*, not semantic conflicts.** A scalar last-writer-wins drops the loser's value; merged text can read nonsensically. Convergence ≠ sensible intent — real apps still want presence / conflict UX. This package never claims "never lose data."
- **Scalar fields only in v1.** Objects/arrays stored as whole values replace coarsely (correct, but a change re-fires the whole field).
- **The in-memory adapter is not a CRDT.** It's a last-writer-wins test double for exercising the bridge; it does not model logical clocks, tombstones, or offline merge.

## Native (iOS / Android)

`new PyreonCrdtDoc()` and `syncedSignal({ doc, key, initial })` lower to the CRDT doc and `PyreonSyncedSignal` facade on SwiftUI and Compose (scalar synced signals over one doc); a web `CrdtDoc` / `CrdtMap` member with no native counterpart (`transact`, `dispose`) draws a named warning. The compile-time half ships in this package (`src/native-plugin/`, declared in `package.json` as `pyreon.native.plugin` and discovered by `pyreon-native`), not in `@pyreon/native-compiler`. `--no-plugins` builds treat the package like any unclaimed library.

## License

MIT
