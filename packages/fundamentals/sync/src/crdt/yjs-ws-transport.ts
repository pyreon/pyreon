import { signal } from '@pyreon/reactivity'
import * as Y from 'yjs'
import {
  type Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness'
import { type DocTransportSyncState, registerDocTransport } from './doc-sync'
import { REMOTE_ORIGIN } from './types'
import { onDocAwareness } from './yjs-awareness'
import { linkTo } from './user-doc'
import type { YjsCrdtDoc } from './yjs-adapter'
import {
  MSG_AWARENESS,
  MSG_STATE_VECTOR,
  MSG_UPDATE,
  decodeSyncMessage,
  encodeSyncMessage,
  toBytes,
  toBytesSync,
} from './ws-protocol'

/** The `{ added, updated, removed }` clientId lists a y-protocols awareness event carries. */
interface AwarenessChange {
  added: number[]
  updated: number[]
  removed: number[]
}

type WebSocketCtor = new (url: string) => WebSocket

/**
 * Where {@link connectViaWebSocket} connects: one URL for every attempt, or a
 * function called anew for each attempt (the first one and every reconnect),
 * so the token in the URL can be short-lived.
 */
export type WebSocketTransportUrl = string | (() => string | Promise<string>)

export interface WebSocketTransportOptions {
  /** Reconnect with exponential backoff after an unexpected close. Default `true`. */
  reconnect?: boolean
  /** Cap on the reconnect backoff, in ms. Default `10_000`. */
  maxReconnectDelayMs?: number
  /**
   * WebSocket implementation. Defaults to `globalThis.WebSocket` (browsers,
   * Node 22+, Bun, Deno). Pass one explicitly on older Node (e.g. the `ws`
   * package's `WebSocket`).
   */
  WebSocketImpl?: WebSocketCtor
  /** Fired after the socket opens and the sync handshake is sent. */
  onConnect?: () => void
  /** Fired on close / error, and when the `url` function of an attempt fails. */
  onDisconnect?: () => void
}

export interface WebSocketTransport {
  /** Close the socket and stop reconnecting. Idempotent. */
  disconnect(): void
  /** Whether the socket is currently open. */
  readonly connected: boolean
  /**
   * Whether the INITIAL sync round-trip has completed — we sent our state vector
   * and received the relay/peer's response to it (the y-websocket
   * `provider.on('synced')` convention). A REACTIVE signal read: use it in an
   * effect/JSX (`effect(() => transport.synced() && …)`) to gate app-level
   * defaults until it is safe to write them. `false` before the first sync,
   * resets to `false` across a disconnect, and becomes `true` again after each
   * reconnect's round-trip.
   *
   * `syncedSignal`'s create-if-missing seed already defers on this internally, so
   * a fresh peer's default cannot clobber a peer's real value — you only need to
   * read `synced` for YOUR OWN post-load default writes.
   */
  readonly synced: () => boolean
  /**
   * Resolves once {@link synced} first becomes `true` (or immediately if it
   * already is). Handy to `await transport.whenSynced()` before writing app-level
   * defaults. REJECTS if the transport can never sync: the relay refused the
   * connection (close code 4401 — `authorize` returned false), the only attempt
   * failed and `reconnect` is `false`, or {@link disconnect} was called first. A
   * caller arriving after any of them is rejected immediately.
   */
  whenSynced(): Promise<void>
}

/**
 * Sync a {@link YjsCrdtDoc} to a relay over WebSocket — the cross-DEVICE
 * transport (vs `connectViaBroadcastChannel`, which is same-origin tabs only).
 * The wire protocol is the same minimal sync handshake (state vector → diff,
 * then live updates) as the other transports:
 *
 * - on open, send our state vector — the relay replies with whatever we're missing;
 * - on receiving a state vector, reply with `encodeStateAsUpdate(doc, theirSv)`;
 * - on receiving an update, `applyUpdate(..., REMOTE)` so it is NOT echoed back;
 * - on a local (non-REMOTE) update, send it.
 *
 * Same echo rule as the other transports — a `REMOTE`-origin update is never
 * re-sent, so there is no loop. Reconnects with exponential backoff by default.
 * Browser-only-safe to IMPORT under Node/SSR (it touches `WebSocket` only when
 * called); pass `WebSocketImpl` where there is no global `WebSocket`.
 *
 * Point it at a {@link createSyncServer} relay (`@pyreon/sync/server`), or any
 * server speaking this protocol. Auth: browser WebSockets can't set headers, so
 * the token goes into the URL's query, where the relay's `authorize` hook reads
 * it. URLs end up in access logs: pass a function that fetches a short-lived
 * token for the room, and it is called for every attempt. A function that throws
 * or rejects is a failed attempt, retried with the same backoff. The transport
 * waits for it as long as it takes: give a request in it a time limit.
 *
 * @example
 * connectViaWebSocket(doc, async () => {
 *   const res = await fetch('/api/sync-token?room=my-room', { method: 'POST' })
 *   if (!res.ok) throw new Error(`no sync token: ${res.status}`)
 *   return `wss://sync.example.com/my-room?token=${encodeURIComponent(await res.text())}`
 * })
 */
export function connectViaWebSocket(
  doc: YjsCrdtDoc,
  url: WebSocketTransportUrl,
  options: WebSocketTransportOptions = {},
): WebSocketTransport {
  // Resolve the WebSocket constructor: an explicit impl, else the global one
  // (browsers / Node 22+ / Bun / Deno). The `typeof` guard keeps this SSR-safe
  // — the function is import-safe under Node/SSR and only touches `WebSocket`
  // when actually called, and only where the global exists.
  const resolved =
    options.WebSocketImpl ?? (typeof WebSocket !== 'undefined' ? WebSocket : undefined)
  if (!resolved) {
    throw new Error(
      '[Pyreon] connectViaWebSocket: no WebSocket implementation found. Pass `WebSocketImpl` (e.g. the `ws` package) on a runtime without a global WebSocket.',
    )
  }
  const WS: WebSocketCtor = resolved
  const reconnect = options.reconnect ?? true
  const maxBackoff = options.maxReconnectDelayMs ?? 10_000

  let ws: WebSocket | null = null
  let closed = false
  let connected = false
  let attempt = 0
  /** `attempt` when the last connection synced: see 1009 in `onclose`. */
  let attemptBeforeSync = 0
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null

  // Initial-sync state (the y-websocket `synced` convention). `synced` flips true
  // on the FIRST inbound MSG_UPDATE after `open` — that is the relay/peer's reply
  // to the state vector we sent on open, so it means the sync round-trip is done.
  // In this protocol the relay ALWAYS answers a MSG_STATE_VECTOR with a MSG_UPDATE
  // (even for an empty room — see `server.ts`), so this marker is sound and never
  // hangs even when alone in an empty room. `firstSyncPending` is armed on open
  // and cleared on the first update; it re-arms on each reconnect.
  const syncedSig = signal(false)
  let firstSyncPending = false
  const markSynced = () => {
    if (!firstSyncPending) return
    firstSyncPending = false
    // The relay let us in and answered: only now is the next delay short again. A
    // socket that opens and is closed right after (1013) is one more failure.
    attemptBeforeSync = attempt
    attempt = 0
    syncedSig.set(true)
  }
  // The doc-owned sync state the create-if-missing seed consults (issue #2380).
  // `onSynced` is a ONE-SHOT: fires on the first `synced === true` (or now, if
  // already synced), never re-firing on a later reconnect.
  const syncState: DocTransportSyncState = {
    get synced() {
      return syncedSig.peek()
    },
    onSynced(cb) {
      if (syncedSig.peek()) {
        cb()
        return () => {}
      }
      const unsub = syncedSig.subscribe(() => {
        if (syncedSig.peek()) {
          unsub()
          cb()
        }
      })

      return unsub
    },
  }
  const detachSyncState = registerDocTransport(doc, syncState)

  // Terminal state for `whenSynced()`: once set, the transport will never sync,
  // so every pending AND future awaiter is rejected rather than left hanging.
  let terminalError: Error | null = null
  const syncWaiters = new Set<{ reject: (err: Error) => void }>()
  const failSyncWaiters = (err: Error) => {
    if (terminalError) return
    terminalError = err
    for (const w of syncWaiters) w.reject(err)
    syncWaiters.clear()
  }

  const onUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === REMOTE_ORIGIN) return
    if (ws && ws.readyState === 1 /* WebSocket.OPEN */) {
      ws.send(encodeSyncMessage(MSG_UPDATE, update))
    }
  }
  doc.yDoc.on('update', onUpdate)

  // Awareness (ephemeral presence) rides the SAME socket on a separate message
  // type. Wired ONLY when the app opts in by creating a `syncedAwareness` for
  // this doc — whether BEFORE this transport connected or at any point AFTER
  // (`onDocAwareness` waits without creating, so doc-only apps pay nothing).
  // Reuse the SHARED REMOTE_ORIGIN doc-update tag so a received awareness is
  // applied but NOT re-sent by this OR a sibling transport — the
  // cross-transport (WS↔BroadcastChannel) loop guard.
  let aw: Awareness | undefined
  const onAwarenessUpdate = (
    { added, updated, removed }: AwarenessChange,
    origin: unknown,
  ) => {
    if (origin === REMOTE_ORIGIN || !aw) return
    if (ws && ws.readyState === 1) {
      const changed = [...added, ...updated, ...removed]
      ws.send(encodeSyncMessage(MSG_AWARENESS, encodeAwarenessUpdate(aw, changed)))
    }
  }
  const cancelAwarenessWait = onDocAwareness(doc, (created) => {
    aw = created
    created.on('update', onAwarenessUpdate)
    // Created mid-connection: announce ourselves now. The relay answers a
    // socket's FIRST presence with the room roster, so we also learn the peers
    // whose presence arrived (and was dropped) before we had an awareness.
    if (ws && ws.readyState === 1) {
      ws.send(encodeSyncMessage(MSG_AWARENESS, encodeAwarenessUpdate(created, [created.clientID])))
    }
  })

  const scheduleReconnect = () => {
    attempt++
    const delay = Math.min(maxBackoff, 100 * 2 ** attempt)
    // Track the timer so `disconnect()` can cancel a pending reconnect — without
    // this the closure (and the doc reference it captures) is pinned for up to
    // `maxBackoff` ms after disconnect (a leak; Class I — orphaned setTimeout).
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      /* v8 ignore next — reconnect-after-close race: the backoff timer firing while the
         socket is still open is real-network timing, exercised by the zero e2e not unit tests. */
      if (!closed) open()
    }, delay)
  }

  // One attempt is over without a connection to keep: try again, or say that
  // this transport will never sync.
  const attemptOver = () => {
    if (closed) return
    if (reconnect) scheduleReconnect()
    else {
      failSyncWaiters(
        new Error(
          '[Pyreon] connectViaWebSocket: the connection ended and `reconnect` is off, so this transport will never sync. Remove `reconnect: false`, or call connectViaWebSocket again.',
        ),
      )
    }
  }

  // Consecutive attempts whose `url` function failed say so once.
  let urlFailing = false

  function open(): void {
    /* v8 ignore next — defensive: open() is only scheduled while not closed; a closed-state
       call would need a reconnect timer to outrace disconnect() — integration-only (e2e). */
    if (closed) return
    if (typeof url === 'string') {
      connect(url)
      return
    }
    // Inside the promise a function that throws is a rejection, and so is a
    // value `WebSocket` refuses as a URL.
    void Promise.resolve()
      .then(url)
      .then((target) => {
        // `disconnect()` ran while the function was pending: open nothing.
        if (closed) return
        connect(target)
        urlFailing = false
      })
      .catch((err: unknown) => {
        if (closed) return
        if (process.env.NODE_ENV !== 'production' && !urlFailing) {
          console.warn(
            `[Pyreon] connectViaWebSocket: the \`url\` function gave no URL to connect to, so this attempt failed${reconnect ? ' and is retried' : ''}. Return the relay's ws:// or wss:// URL:`,
            err,
          )
        }
        urlFailing = true
        options.onDisconnect?.()
        attemptOver()
      })
  }

  function connect(target: string): void {
    ws = new WS(target)
    ws.binaryType = 'arraybuffer'
    ws.onopen = () => {
      connected = true
      // Arm the first-sync marker: the reply to the SV we send below flips
      // `synced` true once the round-trip completes.
      firstSyncPending = true
      ws?.send(encodeSyncMessage(MSG_STATE_VECTOR, Y.encodeStateVector(doc.yDoc)))
      // Publish our full local presence so the relay + peers learn us — also
      // re-runs on every reconnect, re-establishing presence after a drop.
      if (aw) ws?.send(encodeSyncMessage(MSG_AWARENESS, encodeAwarenessUpdate(aw, [aw.clientID])))
      options.onConnect?.()
    }
    const handleFrame = (bytes: Uint8Array): void => {
      /* v8 ignore next — closed/empty-frame guard: a frame arriving after close, or an
         empty frame from a buggy relay, is integration-only timing (covered by the e2e). */
      if (closed || bytes.length === 0) return
      // Defensive: a buggy / hostile relay can send a garbage frame, and Yjs
      // THROWS on a malformed update / state vector (even an empty one). Without
      // this guard the throw would escape as an UNHANDLED rejection on the async
      // path (which can hard-crash a Node host) or straight into the WS event
      // dispatcher on the sync path. Drop the bad frame instead.
      try {
        const { type, payload } = decodeSyncMessage(bytes)
        if (type === MSG_STATE_VECTOR) {
          ws?.send(encodeSyncMessage(MSG_UPDATE, Y.encodeStateAsUpdate(doc.yDoc, payload)))
        } else if (type === MSG_AWARENESS) {
          // Apply under REMOTE_ORIGIN so our send-listener doesn't echo it back.
          /* v8 ignore next — false arm unreachable: a peer only sends MSG_AWARENESS frames
             when awareness is in use, in which case `aw` is always set on this transport. */
          if (aw) applyAwarenessUpdate(aw, payload, REMOTE_ORIGIN)
        } else {
          // The first inbound update after open is the relay's reply to our
          // state vector — the sync round-trip is complete. Apply first, THEN
          // mark synced, so a create-if-missing seed re-checking on `synced`
          // sees any peer value the relay just delivered.
          Y.applyUpdate(doc.yDoc, payload, REMOTE_ORIGIN)
          markSynced()
        }
      } catch (err) {
        if (process.env.NODE_ENV !== 'production') {
          console.warn(
            '[Pyreon] connectViaWebSocket: dropped a malformed frame from the relay:',
            err,
          )
        }
      }
    }
    ws.onmessage = (event: MessageEvent) => {
      // Sync fast path: `binaryType = 'arraybuffer'` means binary frames
      // arrive as an ArrayBuffer (or a Buffer — a Uint8Array subclass — under
      // Node `ws`), so they are decoded + applied BEFORE `onmessage` returns —
      // no per-frame promise allocation + microtask hop on the remote-op hot
      // path. Ordering across the two branches cannot break: for every shape
      // `toBytesSync` rejects OTHER than Blob / fragmented Buffer[] (e.g. a
      // text frame's string), `toBytes` resolves to an EMPTY Uint8Array that
      // `handleFrame` drops — a no-op that cannot reorder anything — and
      // Blob / Buffer[] occur only on an impl that ignores binaryType, where
      // ALL binary frames take the async branch and stay mutually ordered.
      const syncBytes = toBytesSync(event.data)
      if (syncBytes !== null) handleFrame(syncBytes)
      else void toBytes(event.data).then(handleFrame)
    }
    ws.onclose = (event: CloseEvent) => {
      connected = false
      // Reset sync state: a reconnect must complete a fresh round-trip before
      // `synced` is true again.
      firstSyncPending = false
      syncedSig.set(false)
      options.onDisconnect?.()
      // 4401 = the relay's `authorize` rejection. Terminal — don't hammer it,
      // and tell every `whenSynced()` awaiter instead of leaving it hanging.
      if (event.code === 4401) {
        closed = true
        failSyncWaiters(
          new Error(
            '[Pyreon] connectViaWebSocket: the relay refused the connection (4401 unauthorized) — this transport will never sync. Check the token your `authorize` hook reads.',
          ),
        )
      }
      if (event.code === 1009) {
        // Our frame was too large. The next connection sends it again, so
        // syncing was no success: the delay goes on growing.
        attempt = Math.max(attempt, attemptBeforeSync)
        if (process.env.NODE_ENV !== 'production') {
          console.warn(
            "[Pyreon] connectViaWebSocket: the relay closed the connection because a frame was too large (1009). A document larger than the relay's `maxPayload` cannot be sent: raise it in createSyncServer.",
          )
        }
      }
      attemptOver()
    }
    ws.onerror = () => {
      // `onclose` always follows an error — reconnect is handled there.
    }
  }

  open()

  return {
    get connected() {
      return connected
    },
    synced: () => syncedSig(),
    whenSynced() {
      if (terminalError) return Promise.reject(terminalError)
      return new Promise<void>((resolve, reject) => {
        let settled = false
        const waiter = {
          reject: (err: Error) => {
            off()
            reject(err)
          },
        }
        // Fires synchronously when already synced (then `off` is a no-op).
        const off = syncState.onSynced(() => {
          settled = true
          syncWaiters.delete(waiter)
          resolve()
        })
        if (settled) off()
        else syncWaiters.add(waiter)
      })
    },
    // It signed in as the user of the document, and ends with them.
    disconnect: linkTo([doc], () => {
      closed = true
      failSyncWaiters(
        new Error('[Pyreon] connectViaWebSocket: the transport was disconnected before it synced.'),
      )
      cancelAwarenessWait()
      detachSyncState()
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
      doc.yDoc.off('update', onUpdate)
      if (aw) {
        // Announce our departure WHILE the socket is still open (the listener
        // is still attached, so the removal broadcasts), THEN detach. The
        // relay's socket-close cleanup is the real guarantee — this is the fast
        // path (and the only path on a relay-less direct link).
        try {
          removeAwarenessStates(aw, [aw.clientID], 'local')
        } catch {
          // awareness already destroyed (primitive disposed first) — nothing to announce
        }
        aw.off('update', onAwarenessUpdate)
      }
      ws?.close()
      ws = null
    }),
  }
}
