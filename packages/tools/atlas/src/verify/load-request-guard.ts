/**
 * The door to `./request-guard`, for the plugins that verify.
 *
 * They are part of the main entry, which a project's own files import too, and
 * the guard brings `node:http`, `node:net` and an `AsyncLocalStorage` with it.
 * So it loads with the first check that runs a component, and not before.
 *
 * What it has to know from the start is taken here: the runtime's own functions,
 * before a project, a test or the DOM of a scan replaces them.
 */
export type SocketClass = new (url: string | URL, ...rest: unknown[]) => object

export interface RequestApis {
  fetch?: typeof fetch | undefined
  WebSocket?: SocketClass | undefined
  EventSource?: SocketClass | undefined
}

export interface EventClasses {
  Event: typeof Event
  EventTarget: typeof EventTarget
}

export const nativeEvents: EventClasses = { Event: globalThis.Event, EventTarget: globalThis.EventTarget }

export const native: RequestApis = {
  fetch: globalThis.fetch,
  WebSocket: globalThis.WebSocket as SocketClass | undefined,
  EventSource: globalThis.EventSource as SocketClass | undefined,
}

export const loadRequestGuard = (): Promise<typeof import('./request-guard')> => import('./request-guard')
