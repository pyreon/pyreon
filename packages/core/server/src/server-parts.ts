/**
 * What a server carries besides its answers: the middleware phase a cache runs
 * in front of itself, and what zero adds (the options its dev server reads, the
 * purges of its page cache). All of it is in ONE object under one registered
 * symbol, so a function around a server hands on everything with it, also what
 * a later version adds. Server only.
 */
import { type CacheFront, _callOnError } from './cache-front'
import type { ServerErrorHandler } from './middleware'

type RequestHandler = (req: Request) => Promise<Response>

/** What a server carries. A package above this one extends it with its own fields. */
export interface ServerParts {
  /** The middleware phase, for a cache around the server. */
  front?: CacheFront
  /** Tells the server's `onError` of an error in a promise that nothing waited for. Never throws. */
  unhandled?: (error: unknown) => void
}

const SERVER_PARTS: unique symbol = Symbol.for('pyreon.server.parts') as never

/** @internal Make `handler` a server that carries `parts`; returns `handler`. */
export function _withServerParts<H extends RequestHandler>(handler: H, parts: ServerParts): H {
  return Object.assign(handler, { [SERVER_PARTS]: parts })
}

/** @internal The part that tells `onError`, for a server that has one. */
export function _unhandledPart(onError: ServerErrorHandler | undefined): Pick<ServerParts, 'unhandled'> {
  return onError ? { unhandled: (error) => _callOnError(onError, error, { phase: 'unhandled' }) } : {}
}

/** @internal What `server` carries; `undefined` for a function that is not a server. */
export function _serverParts(server: unknown): ServerParts | undefined {
  return typeof server === 'function' ? (server as { [SERVER_PARTS]?: ServerParts })[SERVER_PARTS] : undefined
}

/**
 * A server that answers with `answer`, a function of yours that calls `server`:
 * `wrapServer(server, (req) => trace(() => server(req)))`. The result carries
 * everything `server` does. A cache around it still runs the middleware in front
 * of itself, zero's dev server finds the middleware, and the purges are there.
 * A function that is not wrapped this way hides all of that.
 *
 * `zero dev` renders pages itself and does not call `answer`.
 *
 * For a request logger or anything else that middleware can do, use middleware.
 * Call `server` with the SAME `Request` object: a new one lacks what the runtime
 * attached to it (the socket address), and behind a `createISRHandler` the
 * middleware runs again.
 */
export function wrapServer<S extends RequestHandler>(server: S, answer: RequestHandler): S {
  if (_serverParts(server) === undefined) {
    throw new Error(
      '[Pyreon] wrapServer(server, answer): the first argument is not a server. ' +
        'Pass the result of createServer, createHandler or createISRHandler first, and your function second.',
    )
  }

  return Object.assign((req: Request) => answer(req), server)
}
