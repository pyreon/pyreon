// useWebSocket — a live text socket, shared across web / iOS / Android.
//
// The native half already existed on both targets: PMTC lowers
// `useWebSocket(url)` to `PyreonWebSocket`, and the emitters synthesize an
// implicit auto-connect-on-mount so a component never has to call `connect()`
// itself. The WEB half did not exist — no implementation, no export, no type
// anywhere outside `packages/native/`.
//
// That gap is the same one `useGeolocation` and `useDatabase` had, and it fails
// the same way: PMTC matches hook NAMES and never resolves imports, so
// `import { useWebSocket } from '@pyreon/hooks'` compiles for iOS and Android
// while being an unresolvable import on web. The compiler's own
// `lowered-hooks-typecheck` fixture already writes exactly that import.
//
// FIELD NAMES AND SEMANTICS MIRROR `PyreonWebSocket` EXACTLY, because the whole
// point is that one component body reads the same members on three targets:
//
//   lastMessage   String?   -> () => string | null
//   messages      [String]  -> () => string[]
//   isConnected   Bool      -> () => boolean
//   error         Error?    -> () => string | undefined   (rendered, so a string)
//   connect / send / close
//
// `error` is a STRING rather than an Error to match what the native side can
// render: the compiler's SERVICE_OPTIONAL_FIELDS types `websocket.error` as
// `string`, and an interpolated Swift Optional renders `Optional("boom")` —
// the exact defect that bit `useGeolocation`'s `Double?`. Keeping the web type
// narrower than JS would allow is what keeps one source valid on all three.
//
// Every field is an accessor: a component body runs ONCE, so a plain value
// would freeze at its mount value. `ws.isConnected()` reads the signal; the
// compiler drops the call where the native `@Observable` / `mutableStateOf`
// field is read.
//
// HONEST LIMITS, stated because a socket that silently stops delivering is
// worse than one that never connected:
//   - TEXT frames only. `PyreonWebSocket` is text-only (`task.send(.string:)`,
//     and `received(_ text: String)`), so a binary frame is IGNORED here rather
//     than stringified into something the native side could never produce.
//   - No automatic reconnect or backoff. The native half has none either;
//     adding it on one target only would make the targets disagree.
//   - `messages` grows without bound by default, like `[String]` natively.
//     A long-lived feed should pass `maxMessages` (web) or read `lastMessage`
//     and keep its own bounded history.

import { batch, isServer, signal } from '@pyreon/reactivity'
import { _lasting } from '@pyreon/reactivity/internal'
import { onHookCleanup } from './lifecycle'

/** Live socket handle. Mirrors the native `PyreonWebSocket` container. */
export interface UseWebSocketResult {
  /** Most recent inbound text frame, or `null` before the first message. */
  lastMessage: () => string | null
  /** Every inbound text frame in arrival order. */
  messages: () => string[]
  /** True between open and close/failure. */
  isConnected: () => boolean
  /** Most recent failure, or `undefined` on success / before first connect. */
  error: () => string | undefined
  /** Open the socket. No-op when already open — matches the native guard. */
  connect(): void
  /** Send a text frame. No-op when not connected. */
  send(text: string): void
  /** Close the socket. Safe when not open, and safe to call twice. */
  close(): void
}

/** Options. `autoConnect` mirrors the emitters' synthesized connect-on-mount. */
export interface UseWebSocketOptions {
  /**
   * Connect as soon as the component mounts. Default `true`, because both
   * native emitters synthesize that call — defaulting to `false` on web would
   * make the identical source behave differently per target.
   */
  readonly autoConnect?: boolean
  /**
   * Keep only the newest N frames in `messages` (web). Default unbounded, to
   * match the native `[String]`. Every frame copies the history into a new
   * array, so an unbounded feed costs O(n) per message — O(n²) overall — and
   * holds every frame ever received.
   */
  readonly maxMessages?: number
}

export function useWebSocket(
  url: string,
  options: UseWebSocketOptions = {},
): UseWebSocketResult {
  return _lasting(`useWebSocket ${url}`, null, () => {
    const lastMessage = signal<string | null>(null)
    const messages = signal<string[]>([])
    const isConnected = signal(false)
    const error = signal<string | undefined>(undefined)

    // Lifecycle flag, deliberately SEPARATE from `isConnected` — the same split
    // the Swift container makes between `_connected` and `isConnected`. After a
    // failure the socket is dead (`isConnected()` is `false`) but the lifecycle is
    // still open until `close()` cleans up, so guarding `connect` on the
    // reactive flag would allow a double-open.
    let open = false
    let sock: WebSocket | null = null

    const connect = (): void => {
      // No WebSocket during SSR, and none in a runtime without it. Silent no-op
      // rather than a throw: a component that renders on the server and connects
      // on the client is the normal case, not an error.
      if (isServer || typeof WebSocket === 'undefined') return
      if (open || gone()) return
      open = true
      let ws: WebSocket
      try {
        ws = new WebSocket(url)
      } catch (cause) {
        // An invalid URL throws SYNCHRONOUSLY from the constructor rather than
        // firing onerror, so without this the failure would escape the hook and
        // leave `open` stuck true — no further connect would ever be attempted.
        open = false
        error.set(`[Pyreon] useWebSocket: could not open "${url}": ${String(cause)}`)
        return
      }
      sock = ws
      ws.onopen = () => {
        batch(() => {
          isConnected.set(true)
          error.set(undefined) // cleared on open, matching Swift's `opened()`
        })
      }
      ws.onmessage = (event: MessageEvent) => {
        // Text frames only — see the header note. A Blob/ArrayBuffer payload is
        // dropped rather than coerced, because the native half can only ever
        // deliver a String and a coerced "[object Blob]" would be a target
        // difference disguised as data.
        if (typeof event.data !== 'string') return
        const text = event.data
        batch(() => {
          lastMessage.set(text)
          const next = [...messages.peek(), text]
          const max = options.maxMessages
          messages.set(max !== undefined && next.length > max ? next.slice(next.length - max) : next)
        })
      }
      ws.onerror = () => {
        // The browser deliberately withholds error detail (it is a
        // cross-origin-information leak), so there is nothing more specific to
        // report here than that the socket failed.
        batch(() => {
          isConnected.set(false)
          error.set(`[Pyreon] useWebSocket: connection to "${url}" failed`)
        })
      }
      ws.onclose = () => {
        open = false
        sock = null
        isConnected.set(false)
      }
    }

    const send = (text: string): void => {
      // `readyState` rather than the reactive flag: a frame sent between
      // construction and `onopen` would throw InvalidStateError, and the native
      // `send` is a documented no-op when not connected.
      // `sock.OPEN`, not the global `WebSocket.OPEN`: the constant lives on the
      // prototype of every instance, so this touches no browser global and is
      // SSR-safe by construction rather than by short-circuit ordering.
      if (sock === null || sock.readyState !== sock.OPEN) return
      sock.send(text)
    }

    const close = (): void => {
      if (!open) return
      open = false
      const ws = sock
      sock = null
      /* v8 ignore next — the null arm is unreachable through the public API:
         `open` is only true between `connect()` assigning `sock` and either this
         close or the server-initiated `onclose`, both of which reset `open`
         first, and a throwing constructor resets `open` without ever setting
         `sock`. It stays as a guard because the invariant is maintained by three
         separate assignments. */
      if (ws !== null) {
        // Drop the handlers BEFORE closing. A frame already queued can otherwise
        // arrive between close() and teardown and write into a disposed
        // component's signals.
        ws.onopen = null
        ws.onmessage = null
        ws.onerror = null
        ws.onclose = null
        ws.close()
      }
      isConnected.set(false)
    }

    // Sockets are the textbook leak: without this, a closed component keeps a
    // live connection and its handlers keep writing to signals nothing reads.
    const gone = onHookCleanup(close)
    if (options.autoConnect !== false) connect()

    return {
      lastMessage,
      messages,
      isConnected,
      error,
      connect,
      send,
      close,
    }
  })
}
