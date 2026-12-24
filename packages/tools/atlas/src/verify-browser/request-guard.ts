/**
 * The browser half of the request rule (`../verify/requests`): what a component
 * does while `atlas verify-browser` drives it reaches no server the project has
 * not allowed.
 *
 * Three parts:
 *
 *   1. Playwright's interception, on the whole context, so frames, popups,
 *      workers and service workers are in it as well as the page.
 *   2. The proxy below it (`./request-proxy`), for what Playwright is never asked
 *      about: a redirect, a WebSocket inside a worker, a page that is going away.
 *   3. A script in the page that shapes a failure where the browser's own says
 *      too little (`shapeFailures`). It decides nothing: a page that loses it
 *      sends nothing more.
 *
 * What a component mocks itself, in the page or in a service worker, is answered
 * before any of them.
 */
import { FONT_CSS_URL, RPC_PATH } from '../dev/plugin'
import {
  answerTo,
  closedMessage,
  fetchTarget,
  httpOrigin,
  noteRequest,
  requestIsOpen,
  type RequestRule,
  type SeenRequest,
} from '../verify/requests'
import type { RequestProxy } from './request-proxy'

/** Minimal structural types — playwright's stay out of the graph. */
export interface RequestLike {
  url(): string
  method(): string
  resourceType(): string
  isNavigationRequest(): boolean
  headers(): Record<string, string>
}

export interface RouteLike {
  request(): RequestLike
  continue(): Promise<void>
  abort(errorCode: string): Promise<void>
  fulfill(response: { status: number }): Promise<void>
}

export interface SocketLike {
  url(): string
  close(options: { code: number }): Promise<void>
  connectToServer(): unknown
}

export interface ContextLike {
  route(url: string, handler: (route: RouteLike) => Promise<void>): Promise<unknown>
  /** Playwright 1.48 and newer. */
  routeWebSocket?(
    matches: (url: URL) => boolean,
    handler: (socket: SocketLike) => Promise<void> | void,
  ): Promise<unknown>
  addInitScript(script: { content: string }): Promise<unknown>
}

/** Where the files are that `FONT_CSS_URL` refers to. */
const FONT_FILES = 'https://fonts.gstatic.com'
const FONT_CSS = new URL(FONT_CSS_URL).origin

/**
 * What the workbench itself needs, and no component asked for: its RPC, and the
 * web fonts of its shell, which the preview inherits (closing them would change
 * every baseline).
 */
function isWorkbenchRequest(rule: RequestRule, method: string, url: URL, referer = ''): boolean {
  if (url.origin === rule.own) return method === 'POST' && url.pathname === RPC_PATH
  if (url.href === FONT_CSS_URL) return true
  // Asked for by a stylesheet of that server, and the shell's is the only one that gets here.
  return url.origin === FONT_FILES && referer === `${FONT_CSS}/`
}

/** Vite's own socket: the root of the workbench's origin, with the server's token. */
function isWorkbenchSocket(rule: RequestRule, url: URL): boolean {
  return httpOrigin(url.href) === rule.own && url.pathname === '/' && url.searchParams.has('token')
}

/** What a component asks for itself. The rest of an open origin is the page loading its files. */
const ASKED_FOR = new Set(['fetch', 'xhr', 'eventsource'])

/**
 * Put everything in `context` under the rule, before its first page opens. The
 * first request of `context` must be an `http:` one, which loading the workbench
 * is: there Chromium learns the password of `proxy`, and a WebSocket would be lost.
 * Returns a function that hands over the requests made since the last call.
 */
export async function guardRequests(
  context: ContextLike,
  rule: RequestRule,
  proxy?: RequestProxy,
): Promise<() => SeenRequest[]> {
  let seen: SeenRequest[] = []
  if (!context.routeWebSocket) {
    throw new Error(
      '[Pyreon] atlas verify-browser needs Playwright 1.48 or newer, which can keep a component from opening a WebSocket (with Bun here; npm, pnpm and yarn work too):\n\n    bun add -d playwright-core@latest && bunx playwright-core install chromium',
    )
  }
  await context.route('**/*', async (route) => {
    const request = route.request()
    const method = request.method()
    const url = new URL(request.url())
    // A page that closed meanwhile has nothing left to answer.
    const done = (sent: Promise<void>): Promise<void> => sent.catch(() => {})
    const { referer } = request.headers()
    if (isWorkbenchRequest(rule, method, url, referer)) return await done(route.continue())
    const answer = answerTo(rule, method, url.href)
    if (answer !== 'open' || ASKED_FOR.has(request.resourceType())) {
      noteRequest(seen, method, url, answer, rule.own)
    }
    if (answer === 'open') await done(route.continue())
    else if (answer !== 'held') await done(refuse(route))
  })
  await context.routeWebSocket(
    (url) => !isWorkbenchSocket(rule, url),
    (socket) => {
      const answer = answerTo(rule, 'WebSocket', socket.url())
      noteRequest(seen, 'WebSocket', new URL(socket.url()), answer, rule.own)
      if (answer === 'open') return void socket.connectToServer()
      // Playwright tells the page "connected" once this returns.
      if (answer === 'held') return new Promise<void>(() => {})

      return socket.close({ code: 1006 }).catch(() => {})
    },
  )
  if (proxy) {
    proxy.judge = (method, url) => {
      // Of an encrypted connection only the host is known.
      const isKnown = method !== 'CONNECT'
      const isWorkbench = isKnown
        ? isWorkbenchRequest(rule, method, url) || isWorkbenchSocket(rule, url)
        : [FONT_CSS, FONT_FILES].includes(url.origin)
      if (isWorkbench || requestIsOpen(rule, isKnown ? method : 'GET', url.href)) return 'open'
      const answer = answerTo(rule, method, url.href)
      noteRequest(seen, method, url, answer, rule.own)

      return answer === 'held' ? answer : 'refused'
    }
  }
  // After the sockets: Playwright puts its own `WebSocket` into the page for them.
  await context.addInitScript({ content: shapeFailuresSource(rule) })

  return () => {
    const taken = seen
    seen = []
    return taken
  }
}

function refuse(route: RouteLike): Promise<void> {
  const request = route.request()
  // An aborted navigation leaves the document as it is; a failed one replaces it with an error page.
  if (request.isNavigationRequest()) return route.abort('aborted')
  // "No content" is the one answer after which an EventSource does not try again.
  if (request.resourceType() === 'eventsource') return route.fulfill({ status: 204 })

  return route.abort('failed')
}

/** `shapeFailures` with its arguments, as the source text the page runs. */
export function shapeFailuresSource(rule: RequestRule): string {
  const data = [rule, closedMessage()].map((value) => JSON.stringify(value)).join(', ')

  return `(${shapeFailures})(globalThis, ${data}, ${requestIsOpen}, ${fetchTarget})`
}

/**
 * Runs in the page, before its first script. It sends nothing back and decides
 * nothing: the request has already failed, and here it gets the failure a
 * component would see from a lost connection.
 *
 * SELF-CONTAINED: it reaches the page as source text. Exported for its tests only.
 */
export function shapeFailures(
  view: Window & typeof globalThis,
  rule: RequestRule,
  message: string,
  isOpen: typeof requestIsOpen,
  targetOf: typeof fetchTarget,
): void {
  const isClosed = (method: string, url: string | URL): boolean => {
    const base = view.document.baseURI

    return URL.canParse(url, base) && !isOpen(rule, method, new URL(url, base).href)
  }

  const send = view.fetch
  const shaped = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    try {
      return await send(input, init)
    } catch (error) {
      const { method, url } = targetOf(input, init)
      // Not an `AbortError`: that one is the component's own doing.
      if (error instanceof TypeError && isClosed(method, url)) {
        throw new TypeError(message, { cause: error })
      }
      throw error
    }
  }
  view.fetch = shaped as typeof fetch

  // The browser queues a beacon and answers `true` before it has tried.
  const { prototype } = view.Navigator
  const beacon = prototype.sendBeacon
  prototype.sendBeacon = function (url, data) {
    return beacon.call(this, url, data) && !isClosed('POST', url)
  }

  view.WebSocket = new Proxy(view.WebSocket, {
    construct(real, args: ConstructorParameters<typeof WebSocket>, newTarget) {
      const socket = Reflect.construct(real, args, newTarget) as WebSocket
      const lost = (): void => {
        socket.removeEventListener('close', lost)
        socket.dispatchEvent(new Event('error'))
      }
      // The first listener, so a component sees `error` and then `close`.
      // pyreon-lint-disable-next-line pyreon/no-raw-addeventlistener -- runs in the page, outside any component
      if (isClosed('WebSocket', args[0])) socket.addEventListener('close', lost)

      return socket
    },
  })
}
