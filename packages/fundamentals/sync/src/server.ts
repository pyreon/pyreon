import type { IncomingMessage, Server as HttpServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Duplex } from 'node:stream'
import { type RawData, type ServerOptions, type WebSocket as WsSocket, WebSocketServer } from 'ws'
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness'
import * as Y from 'yjs'
import {
  MSG_AWARENESS,
  MSG_STATE_VECTOR,
  MSG_UPDATE,
  decodeSyncMessage,
  encodeSyncMessage,
} from './crdt/ws-protocol'

/** The `{ added, updated, removed }` clientId lists a y-protocols awareness event carries. */
interface AwarenessChange {
  added: number[]
  updated: number[]
  removed: number[]
}

// `@pyreon/sync/server` — a Node/Bun WebSocket relay for the Yjs sync protocol.
// Server-only (imports `ws` + `node:http`); kept at this subpath so it never
// enters a client bundle.

/** Context passed to the {@link SyncServerOptions.authorize} hook. */
export interface AuthorizeContext {
  /** Room id parsed from the URL path (e.g. `wss://host/my-room` → `my-room`). */
  room: string
  /** The `token` query-string param, or `null`. (Browser WebSockets can't set headers.) */
  token: string | null
  /**
   * The upgrade's `Origin` header, or `null` when it carried none (non-browser
   * clients). By the time `authorize` runs it has already passed the
   * {@link SyncServerOptions.allowedOrigins} check.
   */
  origin: string | null
  /**
   * The raw HTTP upgrade request — read cookies / headers here if you prefer.
   *
   * **Cookie auth and cross-site pages.** A browser attaches cookies to a
   * WebSocket upgrade that ANOTHER site's page opens (WebSockets are not
   * subject to CORS), so a cookie alone does not prove the page is yours —
   * that is cross-site WebSocket hijacking. The relay rejects a cross-origin
   * browser upgrade before `authorize` runs unless the origin is listed in
   * {@link SyncServerOptions.allowedOrigins}; keep that list tight when you
   * authorize by cookie, and prefer the `token` param where you can.
   */
  req: IncomingMessage
}

type AuthorizeHook = (ctx: AuthorizeContext) => AuthorizeResult | Promise<AuthorizeResult>

export interface SyncServerOptions {
  /**
   * Port to listen on. Use `0` for an OS-assigned port (handy in tests).
   * Ignored when {@link SyncServerOptions.server} is given (the relay then
   * shares that server's port).
   */
  port?: number
  /** Host/interface to bind. Default: `ws`'s default (all interfaces). */
  host?: string
  /**
   * Attach the relay to an EXISTING Node `http.Server` (upgrade handling)
   * instead of opening its own port. Use this to share a port with an HTTP app
   * — e.g. mount the relay on a framework's Node/Bun server, or front it with a
   * plain-HTTP health endpoint. The caller owns `server.listen()`; the relay
   * only adds WebSocket upgrade handling. Mutually exclusive with `port`.
   */
  server?: HttpServer
  /**
   * Per-connection authorization — the per-room/per-doc access gate. Return
   * `false` (or throw) to REJECT the connection: the socket is closed with code
   * 4401 before any document data is sent or received, and the client stops.
   * Receives the room + token parsed from the URL. **Default: allow every
   * connection** — suitable only for local/dev; a real deployment MUST supply this.
   */
  authorize?: AuthorizeHook
  /**
   * How long `authorize` may take, in ms. A hook that has not answered by then
   * gave no answer: that is logged, the connection is closed with 1013, and the
   * client tries again. Default `10_000`.
   *
   * `0` waits forever. A client that sent something before it left then stays
   * connected until `authorize` answers, because the relay does not read it.
   */
  authorizeTimeoutMs?: number
  /**
   * Browser origins allowed to connect, in ADDITION to the relay's own origin.
   *
   * WebSockets are not subject to CORS: any page on any site can open
   * `wss://your-relay/room`, and the browser sends that site's visitors'
   * cookies for your relay's domain along with it. So an upgrade whose
   * `Origin` header names a DIFFERENT origin than the relay's own `Host` is
   * closed with **4403** before `authorize` runs, unless it is allowed here.
   *
   * - An upgrade with NO `Origin` header (Node, Bun, native apps, server-to-server)
   *   is not a browser page and is unaffected — authenticate it in `authorize`.
   * - Same-origin pages (Origin host === the upgrade's `Host`) are always allowed.
   * - An array lists exact origins (`'https://app.example.com'`); a function
   *   decides per origin and lets it in by returning exactly `true`, right away:
   *   a promise is no answer. Look something up in `authorize`, which gets the
   *   `origin` too. `() => true` restores allow-all.
   *
   * Behind a proxy that REWRITES `Host`, same-origin cannot be recognised —
   * list your app's origin here.
   */
  allowedOrigins?: readonly string[] | ((origin: string) => boolean)
  /**
   * Liveness heartbeat, in ms. Every interval the relay pings each socket and
   * TERMINATES one that did not answer the previous ping — a half-open
   * connection (a suspended laptop, a dropped NAT mapping, a killed tab whose FIN
   * never arrived) otherwise stays in its room forever: its presence never
   * purges and the room is never GC'd. Default `30_000`; `0` disables.
   */
  heartbeatIntervalMs?: number
  /**
   * Largest inbound frame accepted, in bytes (the `ws` `maxPayload` option). A
   * larger frame closes the socket with 1009. Default: `ws`'s own default
   * (100 MiB). Set it lower for a public room: it is what one frame of one client
   * can make the relay hold. A client that joins a room which lacks its document
   * sends the whole document in one frame, so keep it above your largest one.
   */
  maxPayload?: number
  /**
   * How many bytes of live updates and presence the relay keeps for a client that
   * reads slower than the room writes. Past it the connection is dropped; the
   * client reconnects and receives the current state instead of the backlog. The
   * document a client is sent when it joins does not count. Default 16 MiB.
   */
  maxBufferedBytes?: number
  /**
   * Maximum number of live rooms. A connection that would OPEN a new room past
   * the cap is closed with 1013 ("try again later"); joining an existing room is
   * never capped. Default: unlimited. Bounds what a client can make the relay
   * allocate by inventing room names.
   */
  maxRooms?: number
}

/**
 * What {@link SyncServerOptions.authorize} may return. `true` / `'write'` = full
 * access; `'read'` = a READ-ONLY client — it receives the document and live
 * updates and may publish presence, but every document update it sends is
 * dropped; `false` = reject (close 4401).
 */
export type AuthorizeResult = boolean | 'read' | 'write'

export interface SyncServer {
  /** The actual listening port (resolved even when `port: 0` was requested). */
  readonly port: number
  /** Number of rooms currently holding ≥1 client. */
  readonly rooms: number
  /** Close all connections and stop the server. */
  close(): Promise<void>
}

interface Room {
  doc: Y.Doc
  clients: Set<WsSocket>
  // Ephemeral presence for the room (who's here + cursors). The relay tracks it
  // so a NEW client sees existing peers INSTANTLY (a stateless relay can't — no
  // one to pull from). NEVER persisted; a peer's state is purged on disconnect.
  awareness: Awareness
  // Which awareness clientIds each socket has announced — so a socket's states
  // can be removed when it disconnects (mirrors y-websocket's server).
  socketClients: Map<WsSocket, Set<number>>
  // Reverse index: which socket OWNS each awareness clientId. First-come; held
  // until that socket closes. A frame touching an id owned by ANOTHER socket is
  // rejected, so a client cannot impersonate a peer's presence — nor, by being
  // recorded as its owner, get that peer's presence purged when IT disconnects.
  owners: Map<number, WsSocket>
}

const MIB = 1024 * 1024

/** How long a socket the relay turned away may take to finish the closing handshake. */
const REFUSED_GRACE_MS = process.versions.bun === undefined ? 5000 : 1000
/** How much such a socket may still send: a frame it had begun, and its own close frame. */
const REFUSED_MAX_BYTES = MIB
/** The longest delay a timer can hold; a longer one fires at once. */
const MAX_TIMER_MS = 2 ** 31 - 1

/** Instead of an answer, when `authorize` took too long. */
const NO_ANSWER = Symbol('no answer')

/**
 * Read the clientIds an encoded `y-protocols` awareness update touches, WITHOUT
 * applying it (the ownership check has to run first). Format: `varUint count`,
 * then per entry `varUint clientID, varUint clock, varString state`. Throws on a
 * truncated / malformed payload.
 */
function awarenessClientIds(payload: Uint8Array): number[] {
  let pos = 0
  const varUint = (): number => {
    let num = 0
    let mult = 1
    for (;;) {
      const byte = payload[pos++]
      if (byte === undefined || mult > 2 ** 49) throw new Error('[Pyreon] sync server: malformed awareness varUint')
      num += (byte & 0x7f) * mult
      if (byte < 0x80) return num
      mult *= 0x80
    }
  }
  const count = varUint()
  const ids: number[] = []
  for (let i = 0; i < count; i++) {
    ids.push(varUint())
    varUint() // clock
    // Read the length first: `varUint` moves `pos` itself.
    const stateBytes = varUint()
    pos += stateBytes
    if (pos > payload.length) throw new Error('[Pyreon] sync server: truncated awareness update')
  }
  return ids
}

/** Normalize a `ws` RawData frame (Buffer | ArrayBuffer | Buffer[]) to a Uint8Array — synchronous so message order is preserved. */
function rawToBytes(data: RawData): Uint8Array {
  /* v8 ignore start — `ws` delivers a Buffer (Uint8Array) frame by default; the
     fragmented `Buffer[]` and raw `ArrayBuffer` shapes are config-dependent and never
     occur in this server's setup. Defensive RawData normalization. */
  if (data instanceof Uint8Array) return data // Buffer is a Uint8Array
  if (Array.isArray(data)) return Buffer.concat(data)
  return new Uint8Array(data as ArrayBuffer)
  /* v8 ignore stop */
}

const IS_DEV = process.env.NODE_ENV !== 'production'

/** Sends the relay's frames. */
interface Sender {
  /** A live frame (an update, presence, the relay's state vector). */
  live: (socket: WsSocket, frame: Uint8Array) => void
  /** The document state `socket` asked for. */
  state: (socket: WsSocket, frame: Uint8Array) => void
}

/**
 * A {@link Sender} that keeps at most `maxBuffered` unread bytes per socket and
 * drops one that has more. The document a client joins with is not part of that:
 * a large document must reach a slow client while others go on editing. Only one
 * is exempt at a time, so asking for it again and again without reading counts.
 */
function makeSender(maxBuffered: number): Sender {
  // Bytes of the document state on its way to a socket. Weak: gone with the socket.
  const joining = new WeakMap<WsSocket, number>()
  const write = (socket: WsSocket, frame: Uint8Array, sent?: () => void): void => {
    if (socket.readyState !== 1 /* OPEN */) return
    if (socket.bufferedAmount - (joining.get(socket) ?? 0) > maxBuffered) {
      if (IS_DEV) {
        console.warn(
          `[Pyreon] sync relay: dropped a client that reads too slowly (more than ${maxBuffered} unread bytes). It syncs again when it reconnects; raise \`maxBufferedBytes\` if this happens to healthy clients.`,
        )
      }
      // Not `close()`: its frame would wait behind everything unread.
      socket.terminate()
      return
    }
    try {
      socket.send(frame, sent)
    } catch {
      // The socket went from OPEN to CLOSING between the check and the send. A
      // relay never throws on a peer that vanished.
    }
  }

  return {
    live: (socket, frame) => write(socket, frame),
    state: (socket, frame) => {
      if (joining.has(socket)) {
        write(socket, frame)
        return
      }
      joining.set(socket, frame.length)
      write(socket, frame, () => joining.delete(socket))
    },
  }
}

/**
 * Send `socket` the room's current presence roster. Excludes the relay's OWN
 * clientId (a fresh Awareness carries an empty `{}` entry for its local client —
 * the joiner would render a phantom presence for the relay itself) and the
 * socket's own ids (it already has them).
 */
function sendRoster(send: Sender, r: Room, socket: WsSocket): void {
  const own = r.socketClients.get(socket)
  const present = [...r.awareness.getStates().keys()].filter(
    (id) => id !== r.awareness.clientID && !own?.has(id),
  )
  if (present.length > 0) {
    send.live(socket, encodeSyncMessage(MSG_AWARENESS, encodeAwarenessUpdate(r.awareness, present)))
  }
}

/**
 * The room and token an upgrade's request target names, or `null` when the
 * target is not one a client may send. Never throws. The target only ever
 * contributes a PATH and a QUERY: it is appended to a fixed origin, never
 * resolved against one (`new URL('//name', base)` reads `name` as a HOST). An
 * absolute target (`http://host/room`, what a proxy may forward) gives its path
 * and query.
 */
function parseTarget(target: string | undefined): { room: string; token: string | null } | null {
  try {
    /* v8 ignore next — `target ?? '/'`: the `ws` upgrade always sets req.url. */
    const t = target ?? '/'
    const url = new URL(t.startsWith('/') ? `http://localhost${t}` : t)
    return { room: url.pathname.replace(/^\/+/, '') || 'default', token: url.searchParams.get('token') }
  } catch {
    return null
  }
}

/** Serialized origin of an `Origin` value (`'null'` for an opaque or unparsable one). */
function normalizeOrigin(origin: string): string {
  try {
    return new URL(origin).origin
  } catch {
    return 'null'
  }
}

/** Host (`name[:port]`, lower-cased) of an `Origin` value, or `null` for an opaque one. */
function originHost(origin: string): string | null {
  try {
    return new URL(origin).host || null
  } catch {
    return null
  }
}

/**
 * The `allowedOrigins` predicate. Same-origin (the Origin's host equals the
 * upgrade's `Host`) always passes; anything else — including an opaque
 * `Origin: null` (sandboxed iframe, `file:`) — passes only when listed.
 */
function makeOriginCheck(
  allowed: SyncServerOptions['allowedOrigins'],
): (origin: string, host: string | undefined) => boolean {
  const listed = typeof allowed === 'function' ? allowed : undefined
  const list = new Set(typeof allowed === 'function' ? [] : (allowed ?? []).map(normalizeOrigin))
  return (origin, host) => {
    const oh = originHost(origin)
    if (oh !== null && host !== undefined && oh === host.toLowerCase()) return true
    if (!listed) return list.has(normalizeOrigin(origin))
    let verdict: unknown
    try {
      verdict = listed(origin)
    } catch (err) {
      if (IS_DEV) console.warn(`[Pyreon] sync relay: \`allowedOrigins\` threw for ${JSON.stringify(origin)}, so the connection was rejected:`, err)
      return false
    }
    // Only a plain `true` lets an origin in: a promise is truthy whatever it
    // resolves to.
    if (verdict === true) return true
    if (verdict !== false) {
      // Nobody else listens to a promise that rejects.
      Promise.resolve(verdict).catch(() => {})
      if (IS_DEV) {
        console.warn(
          `[Pyreon] sync relay: \`allowedOrigins\` returned ${verdict instanceof Promise ? 'a promise' : `a value of type ${typeof verdict}`} for ${JSON.stringify(origin)}, so the connection was rejected. Return \`true\` or \`false\`. For an async check, allow the origin here and decide in \`authorize\`, which gets \`origin\` too.`,
        )
      }
    }

    return false
  }
}

/**
 * Start a relay that brokers Yjs sync between clients sharing a room. Clients
 * connect with {@link connectViaWebSocket} pointing at `ws(s)://host/<room>?token=…`.
 * The relay keeps one authoritative `Y.Doc` per room so a late-joiner catches up,
 * applies each inbound update to it, and broadcasts updates to the room's OTHER
 * clients. Rooms are GC'd when their last client leaves — the relay is ephemeral
 * (no persistence); clients keep their own copy (e.g. `persistViaIndexedDB`), so
 * a reconnecting client re-syncs from whichever peer still holds the room.
 */
export function createSyncServer(options: SyncServerOptions): Promise<SyncServer> {
  // No `authorize` hook means every connection is accepted, so ANY client that
  // can reach the port can join ANY room and read + mutate its document — an
  // open relay. The default is documented as local/dev-only, but a default that
  // is only ever stated in a doc comment is the one that ships: nothing at
  // runtime distinguished `localhost` from a public deploy.
  //
  // Fires in PRODUCTION too (this is a LIVE misconfiguration the operator must
  // see, not a developer-time nicety — the same call the ISR `cacheKey`
  // auth-refusal warning makes), and once per server instance rather than once
  // per connection, so a busy relay does not spam its logs.
  if (!options.authorize) {
    // Deliberately NOT wrapped in a `process.env.NODE_ENV !== 'production'`
    // gate: the whole point is that the operator of a PRODUCTION relay hears
    // it. `dev-guard-warnings` is right for a warning that teaches an API and
    // wrong for one that reports an unsafe running system — the same call the
    // ISR `cacheKey` auth-refusal warning makes.
    // pyreon-lint-disable-next-line pyreon/dev-guard-warnings
    console.warn(
      '[Pyreon sync] createSyncServer() was called without an `authorize` hook, '
      + 'so EVERY connection is accepted: any client that can reach this port can '
      + 'join any room and read and modify its document. That default is for local '
      + 'development only. To fix: pass `authorize: ({ room, token, req }) => ...` '
      + 'returning false (or throwing) for a caller that may not access `room`.',
    )
  }

  const authorizeTimeoutMs = options.authorizeTimeoutMs ?? 10_000
  if (typeof authorizeTimeoutMs !== 'number' || !(authorizeTimeoutMs >= 0)) {
    return Promise.reject(
      new Error(
        `[Pyreon] createSyncServer: \`authorizeTimeoutMs\` is ${typeof authorizeTimeoutMs === 'number' ? authorizeTimeoutMs : `a ${typeof authorizeTimeoutMs}`}. Pass a number of milliseconds, or 0 to wait forever.`,
      ),
    )
  }

  const send = makeSender(options.maxBufferedBytes ?? 16 * MIB)
  const rooms = new Map<string, Room>()
  const getRoom = (name: string): Room => {
    let r = rooms.get(name)
    if (!r) {
      const doc = new Y.Doc()
      const room: Room = {
        doc,
        clients: new Set(),
        awareness: new Awareness(doc),
        socketClients: new Map(),
        owners: new Map(),
      }
      // The SINGLE place awareness is broadcast — covers both relayed client
      // updates AND `removeAwarenessStates` removals on disconnect. Record which
      // socket owns which clientIds (for disconnect purge), then fan the encoded
      // change out to every client EXCEPT the origin socket (a relayed update;
      // it already has it) — or to ALL when origin is the 'disconnect' string.
      room.awareness.on('update', ({ added, updated, removed }: AwarenessChange, origin: unknown) => {
        const changed = [...added, ...updated, ...removed]
        /* v8 ignore next — empty-change guard: the awareness 'update' event always carries
           at least one added/updated/removed id; the no-change arm is defensive. */
        if (changed.length === 0) return
        /* v8 ignore next — falsy-origin arm: relayed updates carry a socket origin and
           departures carry the 'disconnect' string (both truthy); a null origin is the
           local-write case the relay never broadcasts. Integration-only (e2e). */
        const owned = origin ? room.socketClients.get(origin as WsSocket) : undefined
        if (owned) {
          for (const id of added) {
            owned.add(id)
            room.owners.set(id, origin as WsSocket)
          }
          for (const id of updated) {
            owned.add(id)
            room.owners.set(id, origin as WsSocket)
          }
        }
        const frame = encodeSyncMessage(MSG_AWARENESS, encodeAwarenessUpdate(room.awareness, changed))
        for (const c of room.clients) {
          if (c !== origin) send.live(c, frame)
        }
      })
      rooms.set(name, room)
      r = room
    }
    return r
  }

  const attached = options.server
  const wssOptions: ServerOptions = {
    // Only forwarded when set, so the default stays `ws`'s own.
    ...(options.maxPayload === undefined ? {} : { maxPayload: options.maxPayload }),
    // Attached: the relay only takes the upgrades (below). Given `server`, `ws`
    // would also listen to that server's `error` event and emit it again, which
    // hides the app's own errors (a taken port) or ends the process.
    ...(attached
      ? { noServer: true }
      : /* v8 ignore next — `?? 0` ephemeral-port fallback; tests pass an explicit port. */
        { port: options.port ?? 0, ...(options.host ? { host: options.host } : {}) }),
  }
  const wss = new WebSocketServer(wssOptions)
  const maxRooms = options.maxRooms ?? Number.POSITIVE_INFINITY
  const originAllowed = makeOriginCheck(options.allowedOrigins)

  // Heartbeat: `alive` is cleared before each ping and set again by the pong; a
  // socket still un-alive at the NEXT tick never answered and is terminated,
  // which fires its `close` handler (room leave + presence purge). WeakMap-keyed
  // by socket, so a closed socket's entry needs no eviction. A socket gets its
  // entry when it joins: until then the relay does not read its pongs either.
  const alive = new WeakMap<WsSocket, boolean>()
  const heartbeatMs = options.heartbeatIntervalMs ?? 30_000
  const heartbeat =
    heartbeatMs > 0
      ? setInterval(() => {
          for (const s of wss.clients) {
            if (!alive.has(s)) continue
            if (alive.get(s) === false) {
              s.terminate()
              continue
            }
            alive.set(s, false)
            try {
              s.ping()
            } catch {
              // socket raced to CLOSING between iteration and ping — its own
              // close handler cleans up.
            }
          }
        }, heartbeatMs)
      : undefined
  // Never keep the process alive just to ping.
  heartbeat?.unref?.()

  // Turn a socket away. It is read again, but only for the closing handshake:
  // whatever else it sends has no room to go to. So not for long, and not much,
  // counted as it arrives, because `ws` keeps a frame until it is complete.
  // Past that the socket is no longer read. The client has the close code. Bun
  // reports no `data` here, so there only `maxPayload` and the timer limit it,
  // and the timer is shorter. (Pausing at once is no way out: the client's
  // answer would not be read, and every refused client would wait for the timer.)
  const refuse = (socket: WsSocket, req: IncomingMessage, code: number, reason: string): void => {
    socket.close(code, reason)
    let received = 0
    req.socket.on('data', (chunk: Buffer) => {
      received += chunk.length
      if (received > REFUSED_MAX_BYTES) socket.pause()
    })
    socket.resume()
    const timer = setTimeout(() => socket.terminate(), REFUSED_GRACE_MS)
    timer.unref?.()
    socket.once('close', () => clearTimeout(timer))
  }

  // One socket is one client. Whatever fails while the relay handles it closes
  // THAT socket (1011) and nothing else: the relay is the last caller of its own
  // event listeners, so it catches for them.
  const closeFailed = (socket: WsSocket, req: IncomingMessage, err: unknown): void => {
    // Production error logging: the callers are `catch` blocks.
    // pyreon-lint-disable-next-line pyreon/dev-guard-warnings
    console.error('[Pyreon] sync relay: closed a connection that could not be handled:', err)
    try {
      refuse(socket, req, 1011, 'internal error')
    } catch {
      socket.terminate()
    }
  }

  /** `listener`, for an event of `socket`, with {@link closeFailed} around it. */
  const guarded =
    <A extends unknown[]>(socket: WsSocket, req: IncomingMessage, listener: (...args: A) => void) =>
    (...args: A): void => {
      try {
        listener(...args)
      } catch (err) {
        closeFailed(socket, req, err)
      }
    }

  /** What `authorize` answers: a hook that throws or rejects says no. */
  const askAuthorize = async (authorize: AuthorizeHook, ctx: AuthorizeContext): Promise<AuthorizeResult | typeof NO_ANSWER> => {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const answer = authorize(ctx)
      if (authorizeTimeoutMs === 0 || authorizeTimeoutMs > MAX_TIMER_MS) return await answer

      return await Promise.race([
        answer,
        new Promise<typeof NO_ANSWER>((resolve) => {
          timer = setTimeout(() => resolve(NO_ANSWER), authorizeTimeoutMs)
          // Never keep the process alive just to give up.
          timer.unref?.()
        }),
      ])
    } catch {
      return false
    } finally {
      clearTimeout(timer)
    }
  }

  // Handles one connection: the origin check, `authorize`, then the room. An
  // async function, so whatever it throws arrives as its rejection.
  const accept = async (socket: WsSocket, req: IncomingMessage): Promise<void> => {
    // Read nothing from a client nobody has let in yet. The client sends its
    // state vector (and presence, and every edit) the instant the socket opens;
    // all of it waits on the network until `authorize` has answered, in order and
    // without a limit of its own, and none of it is in the relay's memory.
    socket.pause()
    // A protocol violation on ONE socket (oversized frame past `maxPayload`, bad
    // framing, a reset) is emitted as an `error` event. With no listener Node
    // rethrows it and the whole relay dies; `ws` closes the socket right after,
    // and the `close` handler below does the cleanup.
    socket.on('error', () => {})

    // Cross-site WebSocket hijacking guard — BEFORE any listener or `authorize`
    // call, so a rejected page never gets a frame in or out.
    const originHeader = req.headers.origin
    const origin = typeof originHeader === 'string' ? originHeader : null
    if (origin !== null && !originAllowed(origin, req.headers.host)) {
      refuse(socket, req, 4403, 'origin not allowed')
      return
    }

    const target = parseTarget(req.url)
    if (target === null) {
      refuse(socket, req, 1008, 'invalid request target')
      return
    }
    const { room, token } = target

    let joined: Room | null = null
    let readOnly = false
    let warnedReadOnly = false

    const handleFrame = (r: Room, data: RawData): void => {
      // Decode + apply defensively: a buggy or hostile client can send a
      // garbage frame, and Yjs THROWS on a malformed update / state vector
      // (even an empty one). An uncaught throw here propagates out of the `ws`
      // message listener and crashes the whole relay — a one-frame DoS. Drop
      // the bad frame instead, keeping every other client's room alive.
      let type: number
      let payload: Uint8Array
      try {
        ;({ type, payload } = decodeSyncMessage(rawToBytes(data)))
      } catch {
        return // unframable bytes
      }

      if (type === MSG_STATE_VECTOR) {
        // Reply with exactly what this client is missing.
        try {
          send.state(socket, encodeSyncMessage(MSG_UPDATE, Y.encodeStateAsUpdate(r.doc, payload)))
        } catch (err) {
          if (IS_DEV) {
            console.warn(
              '[Pyreon] sync relay: dropped a malformed state vector from a client:',
              err,
            )
          }
        }
        return
      }

      if (type === MSG_AWARENESS) {
        // Ephemeral presence — NEVER applied to the room doc (not persisted).
        // Apply to the room's Awareness (origin = this socket); its `update`
        // handler records ownership + broadcasts to the OTHER clients. Drop a
        // malformed frame rather than crash the relay (same DoS guard as docs).
        try {
          const ids = awarenessClientIds(payload)
          // A socket may only speak for clientIds it owns (or new ones). Without
          // this a client could overwrite a peer's cursor/name — and, recorded
          // as that id's owner, get the peer's presence purged on ITS disconnect.
          const firstPresence = r.socketClients.get(socket)!.size === 0
          for (const id of ids) {
            const owner = r.owners.get(id)
            if (id === r.awareness.clientID || (owner !== undefined && owner !== socket)) {
              if (IS_DEV) {
                console.warn(
                  `[Pyreon] sync relay: dropped an awareness update for clientId ${id}, which belongs to another connection.`,
                )
              }
              return
            }
          }
          applyAwarenessUpdate(r.awareness, payload, socket)
          // A socket's FIRST presence means it just joined the presence channel —
          // possibly long after connecting (presence created lazily), in which
          // case it discarded the roster sent at connect. Send the roster now.
          if (firstPresence) sendRoster(send, r, socket)
        } catch (err) {
          if (IS_DEV) {
            console.warn('[Pyreon] sync relay: dropped a malformed awareness frame:', err)
          }
        }
        return
      }

      // A read-only client receives, but its document updates never reach the
      // room (so never a peer, nor a late joiner).
      if (readOnly) {
        if (IS_DEV && !warnedReadOnly) {
          warnedReadOnly = true
          console.warn(
            `[Pyreon] sync relay: dropped document updates from a read-only client in room "${room}" (authorize returned 'read').`,
          )
        }
        return
      }

      // Apply to the authoritative room doc. Only fan out to the OTHER clients
      // if it actually applied — never propagate a frame that threw, or we'd
      // crash every peer in turn.
      try {
        Y.applyUpdate(r.doc, payload)
      } catch (err) {
        if (IS_DEV) {
          console.warn('[Pyreon] sync relay: dropped a malformed update from a client:', err)
        }
        return
      }
      const frame = encodeSyncMessage(MSG_UPDATE, payload)
      for (const c of r.clients) {
        if (c !== socket) send.live(c, frame)
      }
    }

    socket.on('message', guarded(socket, req, (data: RawData) => {
      // Frames that were already read keep coming after the relay dropped the
      // socket, and an answer can cost as much as encoding the whole document.
      if (joined && socket.readyState === 1 /* OPEN */) handleFrame(joined, data)
    }))

    socket.on('close', guarded(socket, req, () => {
      const r = joined
      if (!r) return
      joined = null
      r.clients.delete(socket)
      // Purge this socket's awareness states + broadcast the removal to the
      // remaining clients (the `update` handler fans the removal out). This is
      // the GUARANTEE that a vanished client's cursor/avatar disappears even on
      // an unclean disconnect (crash / network drop) where the client couldn't
      // announce its own departure.
      const owned = r.socketClients.get(socket)
      if (owned && owned.size > 0) {
        // Every id in `owned` is owned by THIS socket: the ownership check
        // rejects any frame naming an id another socket holds.
        for (const id of owned) r.owners.delete(id)
        try {
          removeAwarenessStates(r.awareness, [...owned], 'disconnect')
        } catch {
          // awareness teardown raced room GC — nothing to remove
        }
      }
      r.socketClients.delete(socket)
      if (r.clients.size === 0) {
        r.awareness.destroy()
        rooms.delete(room)
      }
    }))

    const { authorize } = options
    const access = authorize ? await askAuthorize(authorize, { room, token, origin, req }) : true
    // The socket closed while `authorize` ran — joining now would register a dead
    // socket whose `close` already fired, leaking the room forever.
    if (socket.readyState !== 1 /* OPEN */) return
    if (access === NO_ANSWER) {
      // No answer is not a "no": 4401 would stop the client for good because a
      // database was slow for a moment. 1013 is "try again later". The operator
      // has to see it, in production too.
      // pyreon-lint-disable-next-line pyreon/dev-guard-warnings
      console.error(
        `[Pyreon] sync relay: \`authorize\` gave no answer within ${authorizeTimeoutMs} ms, so the connection was closed with 1013 and the client tries again. Answer sooner, or raise \`authorizeTimeoutMs\`.`,
      )
      refuse(socket, req, 1013, 'authorization unavailable')
      return
    }
    if (access !== true && access !== 'write' && access !== 'read') {
      refuse(socket, req, 4401, 'unauthorized')
      return
    }
    if (!rooms.has(room) && rooms.size >= maxRooms) {
      refuse(socket, req, 1013, 'room limit reached')
      return
    }
    readOnly = access === 'read'

    const r = getRoom(room)
    r.clients.add(socket)
    r.socketClients.set(socket, new Set())
    joined = r

    // Kick off the SYMMETRIC sync handshake (the standard y-protocols shape):
    // send the room's state vector so the client replies with exactly the ops
    // the room is MISSING. This direction is load-bearing — without it the room
    // never receives a client's foundational ops (e.g. a `set` made while the
    // socket was still CONNECTING, before any update could be sent), so a later
    // incremental update from that client has a missing causal dependency on a
    // peer and Yjs holds it PENDING forever (it never applies). The client is
    // already symmetric: on `open` it sends ITS state vector (→ we reply with
    // the diff below), and it replies to this one with its missing-for-room ops.
    send.live(socket, encodeSyncMessage(MSG_STATE_VECTOR, Y.encodeStateVector(r.doc)))

    // Send the room's CURRENT awareness so the joiner sees existing peers
    // INSTANTLY.
    sendRoster(send, r, socket)

    // The client is in: read what it sent meanwhile, then live.
    alive.set(socket, true)
    socket.on('pong', () => alive.set(socket, true))
    socket.resume()
  }

  wss.on('connection', (socket: WsSocket, req: IncomingMessage) => {
    accept(socket, req).catch((err: unknown) => closeFailed(socket, req, err))
  })

  const onUpgrade = (req: IncomingMessage, netSocket: Duplex, head: Buffer): void => {
    wss.handleUpgrade(req, netSocket, head, (socket) => wss.emit('connection', socket, req))
  }
  attached?.on('upgrade', onUpgrade)

  const makeHandle = (): SyncServer => ({
    get port() {
      // Own-port mode: the WebSocketServer's bound address. Attached mode: read
      // the host http server's address (it owns `listen`, so this resolves once
      // the caller has listened; may be 0 before then).
      const addr = (attached ?? wss).address()
      /* v8 ignore next 3 — own-port mode always yields an AddressInfo object after listen;
         the string/null-addr → `options.port ?? 0` fallback is the attached/before-listen
         path (integration-only). */
      return typeof addr === 'object' && addr !== null
        ? (addr as AddressInfo).port
        : (options.port ?? 0)
    },
    get rooms() {
      return rooms.size
    },
    // Stop handling upgrades + drop clients. In attached mode the caller owns
    // the http server, so we never close it — only the WebSocket layer.
    close: () =>
      new Promise<void>((res) => {
        if (heartbeat) clearInterval(heartbeat)
        attached?.off('upgrade', onUpgrade)
        // Every socket, including ones still inside `authorize` (not yet in any
        // room, and not read) — an unclosed connection would hold the listener open.
        for (const c of wss.clients) {
          c.close()
          c.resume()
        }
        wss.close(() => res())
      }),
  })

  // Attached mode: the host http server owns `listen`, so the WebSocketServer
  // never emits its own `listening` — resolve as soon as upgrade handling is
  // wired (synchronously here).
  if (attached) return Promise.resolve(makeHandle())

  return new Promise<SyncServer>((resolve, reject) => {
    let listening = false
    wss.on('error', (err) => {
      if (!listening) {
        reject(err)
        return
      }
      // An error of the listener itself (no file descriptor left to accept a
      // connection): the clients that are connected stay.
      // pyreon-lint-disable-next-line pyreon/dev-guard-warnings
      console.error('[Pyreon] sync relay: the server reported an error and keeps running:', err)
    })
    wss.once('listening', () => {
      listening = true
      resolve(makeHandle())
    })
  })
}
