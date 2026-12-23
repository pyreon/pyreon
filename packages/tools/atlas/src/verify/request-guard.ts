/**
 * The Node half of the request rule (`./requests`): what a component does while
 * `atlas scan` verifies it reaches no server the project has not allowed.
 *
 * ── Where a component's request can leave this process ────────────────────
 *
 * 1. The browser APIs, on the global object and on the DOM's `window`: `fetch`,
 *    `WebSocket`, `EventSource`, `XMLHttpRequest`, `navigator.sendBeacon`.
 * 2. The agent every request of `node:http` and `node:https` gets its connection
 *    from: HTTP libraries such as axios pick their Node build here, and happy-dom
 *    sends everything of its own that way (a stylesheet, an iframe, a link).
 * 3. `net.Socket.connect`, below all of them. It has no message of its own to
 *    give, and is there for the ways nobody listed: a database driver,
 *    `node:http2`, in Node also a `fetch` that somebody kept from before the scan
 *    (unless that one still has a connection open).
 * 4. Under Bun, the packages it has built in: `undici`, `node-fetch`, `ws` and
 *    their like send without `node:http` and without `net`.
 *
 * Not covered: UDP, worker threads and child processes, and in Bun the functions
 * of the `Bun` object, which cannot be replaced.
 *
 * ── Why the functions stay replaced ───────────────────────────────────────
 *
 * They ask WHO is calling. Everything a scan starts carries its async context,
 * so a timer of a component that fires after the scan has ended is still
 * refused, while the rest of the process (the `atlas dev` server that ran the
 * scan at boot) sends as before. Only the runtime's own functions are replaced,
 * never a project's mock: what a mock answers does not arrive here.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import http from 'node:http'
import Module from 'node:module'
import net from 'node:net'
import { Readable, Stream } from 'node:stream'
import { inspect } from 'node:util'
import { endRun, printNow } from './end-run'
import {
  type AllowRequests,
  answerTo,
  type ChooseAnswer,
  closedMessage,
  environmentProxies,
  fetchTarget,
  formatUnhandledError,
  httpOrigin,
  noteRequest,
  type RequestAnswer,
  reachesNoServer,
  requestAddress,
  requestIsOpen,
  type RequestRule,
  requestRule,
  type SeenRequest,
  type UnhandledError,
} from './requests'

interface Verifying {
  rule: RequestRule
  /** What was asked for, and what it got. */
  seen: SeenRequest[]
  loadingConfig: boolean
  /** The request the DOM is sending right now: its own way down through `node:http` is not a second one. */
  sending?: { method: string; address: string; answer: Answer }
  /** Whoever carries this may connect to the proxy of the environment: see `sendingOut`. */
  pass?: { isValid: boolean }
  /** The scenario, for a failure that is shown. */
  name: string | undefined
}

export interface VerifyScope {
  allowRequests?: AllowRequests | undefined
  /** For a check that needs a component loading or failed: see `ChooseAnswer`. */
  choose?: ChooseAnswer
  /** Receives every request made under this scope, late ones included. Empty: none was made. */
  seen?: SeenRequest[]
  /** The config is loading: its `allowRequests` cannot help yet, and the error says so. */
  loadingConfig?: boolean
  /** The scenario that runs. Without one, a failure is shown without saying whose it is. */
  name?: string
}

const context = new AsyncLocalStorage<Verifying>()

/**
 * The scopes running right now, for a callback that lost its async context (a
 * `MessagePort` event under Bun): while anything is verified, such a request is
 * refused as well. Removed by identity, so overlapping runs cannot leave one behind.
 */
const active = new Set<Verifying>()

/** The errors handed out, each with its request: `POST https://api.example.com/pay`. */
const refusals = new WeakMap<object, string>()

/** How many errors are told of one: a request to a list of servers can fail with one for each. */
const MAX_ERRORS = 20

/** Has a scope that is running refused anything? For a runtime that loses the context of a rejection. */
let refusedWhileActive = false

/** The unhandled errors shown since the first refusal: a scenario is mounted several times. */
const shown = new Set<string>()

/** The runs that count what is shown meanwhile, with their folders. Removed by identity, as from `active`. */
const counting = new Set<{ folders: readonly string[]; errors: UnhandledError[] }>()

/** Does this process end with its scan? */
let endsWithScan = false

/**
 * For a command that prints its report and ends: nobody would count an error
 * that comes after it, so that one ends the process. `atlas dev` goes on.
 */
export function endWithScan(ends: boolean): void {
  endsWithScan = ends
}

/** This runtime's own pair, taken before a scan replaces `Event` with the DOM's. */
const nativeEvents: EventClasses = { Event: globalThis.Event, EventTarget: globalThis.EventTarget }

/** This runtime's own functions, taken before a project or a test replaces them. */
const native: RequestApis = {
  fetch: globalThis.fetch,
  WebSocket: globalThis.WebSocket as SocketClass | undefined,
  EventSource: globalThis.EventSource as SocketClass | undefined,
}

/** The same ones, asking first. */
const asking: RequestApis = { ...native }

/** Run `run`, and everything it starts, with requests closed. */
export function whileVerifying<T>(scope: VerifyScope, run: () => T): T {
  install()
  const state: Verifying = {
    rule: { ...requestRule(scope.allowRequests), choose: scope.choose },
    seen: scope.seen ?? [],
    loadingConfig: scope.loadingConfig ?? false,
    name: scope.name,
  }
  const leave = (): void => {
    active.delete(state)
    if (active.size > 0) return
    // Bun may report the rejections of a whole scan only after it.
    setImmediate(() => {
      if (active.size > 0) return
      refusedWhileActive = false
      shown.clear()
    })
  }
  active.add(state)
  try {
    const result = context.run(state, run)
    if (result instanceof Promise) return result.finally(leave) as T
    leave()

    return result
  } catch (error) {
    leave()
    throw error
  }
}

/** Run `run`, and return its result with the errors that were shown because of it. */
export async function countingUnhandled<T>(
  /**
   * Where its components are: absolute paths without symbolic links, as in a
   * stack. May grow while it runs, because the config names some of them.
   */
  folders: readonly string[],
  run: () => Promise<T>,
): Promise<{ result: T; unhandledErrors: UnhandledError[] }> {
  const unhandledErrors: UnhandledError[] = []
  const counted = { folders, errors: unhandledErrors }
  counting.add(counted)
  try {
    const result = await run()
    // Both runtimes report the last rejections only after the run.
    await new Promise<void>((done) => void setImmediate(done))

    return { result, unhandledErrors }
  } finally {
    counting.delete(counted)
  }
}

function current(): Verifying | undefined {
  return context.getStore() ?? [...active].at(-1)
}

/** What a relative URL is resolved against: the DOM's document, once there is one. */
function baseUrl(): string {
  return (
    (globalThis as { document?: { baseURI?: string } }).document?.baseURI ?? 'http://localhost/'
  )
}

/** What a request gets, with the error one that is not sent can fail with. */
type Answer = { kind: 'open' } | { kind: Exclude<RequestAnswer, 'open'>; error: TypeError }

const OPEN: Answer = { kind: 'open' }

/** Stands for an address that cannot be read. No project can allow it, so it is closed. */
const UNREADABLE = 'http://unreadable.invalid/'

/**
 * Ask for the request of whoever is calling, write it down and carry it out:
 * `run` gets the answer, inside the context the request's own way down needs.
 */
function answered<T>(method: string, url: string, run: (answer: Answer) => T): T {
  const state = current()
  if (!state) return run(OPEN)
  const base = baseUrl()
  const isReadable = URL.canParse(url, base)
  const target = new URL(isReadable ? url : UNREADABLE, base)
  if (reachesNoServer(target)) return run(OPEN)
  // The same for a socket and for the HTTP request that opens it.
  const address = `${requestAddress(target).replace(/^ws/, 'http')}${target.search}`
  const { sending } = state
  if (sending?.address === address && method === sending.method) return run(sending.answer)

  const kind = answerTo(state.rule, method, target.href)
  // A scan runs no server, so the host of a relative URL is made up: only its path is named.
  const madeUp = isReadable && !URL.canParse(url) ? target.origin : undefined
  noteRequest(state.seen, method, target, kind, madeUp)
  const answer: Answer =
    kind === 'open'
      ? OPEN
      : { kind, error: refusal(state, `${method} ${requestAddress(target, madeUp)}`) }

  return context.run({ ...state, sending: { method, address, answer } }, () => run(answer))
}

/**
 * Send a request that is open. Until it has its connection it may connect to the
 * proxy of the environment. Nobody else may: once connected, that proxy can be
 * asked for any address.
 */
function sendingOut<T>(run: (connected: () => void) => T): T {
  const state = current()
  if (!state) return run(() => {})
  const pass = { isValid: true }

  return context.run({ ...state, pass }, () => run(() => void (pass.isValid = false)))
}

function refusal({ loadingConfig }: Verifying, request: string): TypeError {
  refusedWhileActive = active.size > 0
  const error = new TypeError(closedMessage(loadingConfig))
  refusals.set(error, request)

  return error
}

let installed = false

/** Runs with every scope: a test may have put the runtime's own functions back since the last one. */
function install(): void {
  if (!installed) {
    installed = true
    guardApis(asking, nativeEvents)
    guardAgents()
    guardSockets()
    guardBuiltInPackages((name) => process.getBuiltinModule?.(name))
    process.on('unhandledRejection', onUnhandledRejection)
    process.on('uncaughtException', onUncaughtException)
  }
  const globals = globalThis as unknown as RequestApis
  for (const name of ['fetch', 'WebSocket', 'EventSource'] as const) {
    if (native[name] && globals[name] === native[name]) {
      Object.assign(globals, { [name]: asking[name] })
    }
  }
}

/**
 * A component that starts a request and never handles its failure must not end
 * the scan: without a listener, Node exits on it and Bun fails the command.
 *
 * Our own error, or one that names it as its `cause`, says nothing the report
 * does not say. Any other error after a refusal can be its consequence (a
 * `catch` that throws "Could not load") or a bug, so it is shown. Without a
 * refusal, or after the report, it ends the process, as it would have without
 * this listener, unless someone else listens as well.
 */
function onUnhandledRejection(reason: unknown): void {
  if (closedRequestOf(reason) !== undefined) return
  if (process.listenerCount('unhandledRejection') > 1) return
  // Bun does not say whose rejection this is.
  const state = context.getStore()
  const isAfterRefusal = state
    ? state.seen.some(({ answer }) => answer === 'closed' || answer === 'failed')
    : refusedWhileActive
  const isAfterReport = endsWithScan && counting.size === 0
  if (isAfterRefusal && !isAfterReport) return showUnhandled(state?.name, stackOf(reason))
  // Without a listener for rejections, the ones for exceptions hear of it.
  if (process.listenerCount('uncaughtException') > 1) throw reason
  endProcess(reason)
}

/** Once for each scenario, and without a name only when no scenario was named for it yet. */
function showUnhandled(scenario: string | undefined, error: string): void {
  const place = placeOf(error)
  const key = scenario === undefined ? place : `${scenario}: ${place}`
  if (shown.has(key)) return
  // A timer that fires long after the scan is nobody's repetition, and nothing would clear it.
  if (refusedWhileActive) shown.add(key).add(place)
  const unhandled: UnhandledError = scenario === undefined ? { error } : { scenario, error }
  for (const { errors } of counting) errors.push(unhandled)
  printNow(formatUnhandledError(unhandled))
}

/**
 * The error without the frames outside the project: they differ from mount to
 * mount. Its own frames stay, because two components can fail with the same
 * message, and in the same helper.
 */
function placeOf(error: string): string {
  // A stack on Windows has both kinds of slashes.
  const slashed = (path: string): string => path.replaceAll('\\', '/')
  const folders = [...counting].flatMap((one) => one.folders.map((path) => `${slashed(path)}/`))
  const isFrame = (line: string): boolean => /^\s+at /.test(line)
  const isOwn = (line: string): boolean => {
    const frame = slashed(line)

    return isFrame(line) && !frame.includes('/node_modules/') && folders.some((path) => frame.includes(path))
  }
  const lines = error.split('\n')
  // Rather twice than not at all.
  if (!lines.some(isOwn)) return error

  return lines.filter((line) => !isFrame(line) || isOwn(line)).join('\n')
}

/**
 * An error, and the ones it comes from, each right after the one it belongs to:
 * its `cause`, and the `errors` of an `AggregateError`, such as one for each
 * address of a host. Nothing else of them: HTTP libraries keep the whole
 * request on theirs, headers and body.
 */
function stackOf(reason: unknown): string {
  // An error can be its own cause.
  const seen = new Set<unknown>()
  const told: string[] = []
  const tell = (lead: string, error: unknown): void => {
    if (seen.has(error)) return
    seen.add(error)
    if (seen.size > MAX_ERRORS) return
    told.push(`${lead}${ownStackOf(error)}`)
    const { cause, errors } = Object(error) as { cause?: unknown; errors?: unknown }
    if (cause) tell('Caused by: ', cause)
    if (Array.isArray(errors)) for (const one of errors) tell('One of its errors: ', one)
  }
  tell('', reason)
  // Those of an error that is left out are not looked at.
  if (seen.size > told.length) told.push(`… and at least ${seen.size - told.length} more`)

  return told.join('\n')
}

/** The stack, with the message where Bun leaves it out. Of an object that is no error, only the class. */
function ownStackOf(error: unknown): string {
  if (typeof error === 'string') return error
  const { name, message, stack } = Object(error) as Partial<Record<keyof Error, unknown>>
  if (typeof message !== 'string') return inspect(error, { depth: -1 })
  if (typeof stack === 'string' && stack.includes(message)) return stack
  const said = [typeof name === 'string' ? name : 'Error', message].filter(Boolean).join(': ')

  return typeof stack === 'string' ? `${said}\n${stack}` : said
}

/**
 * End the process with an error nobody handles. Not by throwing it again: Bun
 * 1.4.5 would name the line of that `throw` instead of the component's.
 */
function endProcess(error: unknown): void {
  const name = context.getStore()?.name
  const where = name === undefined ? '' : `, in ${name}`
  printNow(`atlas: nobody handled this error, so the run ends${where}:\n${stackOf(error)}\n`)
  endRun()
}

/**
 * The same for the `error` event of a closed request that nobody listens to
 * (`http.get`, the `ws` package), which the runtime throws.
 */
function onUncaughtException(error: unknown): void {
  if (closedRequestOf(error) !== undefined) return
  if (process.listenerCount('uncaughtException') > 1) return
  endProcess(error)
}

/**
 * The request whose refusal caused `reason`: `GET https://api.example.com/user`.
 * It is the refusal, has one as its `cause`, or nothing else among its `errors`
 * (`Promise.any`).
 */
export function closedRequestOf(reason: unknown): string | undefined {
  const known = new Map<unknown, string | undefined>()
  const find = (error: unknown): string | undefined => {
    if (known.has(error)) return known.get(error)
    // Until its answer is known, for an error that is its own cause.
    known.set(error, undefined)
    const { cause, errors } = Object(error) as { cause?: unknown; errors?: unknown }
    const parts: unknown[] = Array.isArray(errors) ? errors : []
    const requests = (cause ? [cause] : parts).map(find)
    const isClosed = requests.every((request) => request !== undefined)
    const request = refusals.get(error as object) ?? (isClosed ? requests[0] : undefined)
    known.set(error, request)

    return request
  }

  return find(reason)
}

// ── The browser APIs ────────────────────────────────────────────────────────

type SocketName = 'WebSocket' | 'EventSource'
type SocketClass = new (url: string | URL, ...rest: unknown[]) => object

interface RequestApis {
  fetch?: typeof fetch | undefined
  WebSocket?: SocketClass | undefined
  EventSource?: SocketClass | undefined
}

interface EventClasses {
  Event: typeof Event
  EventTarget: typeof EventTarget
}

interface GuardedWindow extends RequestApis, EventClasses {
  XMLHttpRequest?: { prototype: XhrMethods }
  navigator?: { sendBeacon?: (url: string | URL, data?: unknown) => boolean }
}

/** Windows, functions and classes that ask already: a DOM's own become the global ones of a scan. */
const guarded = new WeakSet<object>()

/** Close the request APIs of a DOM `window`. Outside `whileVerifying` they work as before. */
export function guardWindow(view: object): void {
  if (guarded.has(view)) return
  guarded.add(view)
  const win = view as GuardedWindow
  guardApis(win, win)
  if (win.XMLHttpRequest) guardXhr(win.XMLHttpRequest.prototype)
  const sender = win.navigator
  const sendBeacon = sender?.sendBeacon
  if (!sender || !sendBeacon) return
  sender.sendBeacon = (url, data) =>
    answered('POST', String(url), ({ kind }) => {
      if (kind === 'open') return sendBeacon.call(sender, url, data)
      // Nobody hears how a beacon ends, so a held one is a beacon that was accepted.
      return kind === 'held'
    })
}

/** The event classes come with the target: a DOM's `Event` cannot be dispatched on Node's `EventTarget`. */
function guardApis(target: RequestApis, events: EventClasses): void {
  if (target.fetch && !guarded.has(target.fetch)) {
    target.fetch = new Proxy(target.fetch, {
      apply(real, self, args: Parameters<typeof fetch>) {
        // A DOM's own `fetch` sends every step of a redirect through `node:http`, which asks for each.
        if (events === nativeEvents && current()) return askingFetch(real, ...args)
        const { method, url } = fetchTarget(...args)
        return answered(method, url, (answer): ReturnType<typeof fetch> => {
          if (answer.kind === 'open') return Reflect.apply(real, self, args)
          return answer.kind === 'held' ? new Promise(() => {}) : Promise.reject(answer.error)
        })
      },
    })
    guarded.add(target.fetch)
  }
  for (const name of ['WebSocket', 'EventSource'] as const) {
    const Real = target[name]
    if (!Real || guarded.has(Real)) continue
    const Guarded = new Proxy(Real, {
      construct(real, args: [string | URL, ...unknown[]], newTarget) {
        const url = String(args[0])
        return answered(name === 'WebSocket' ? name : 'GET', url, ({ kind }): object => {
          if (kind === 'open') return Reflect.construct(real, args, newTarget)
          const socket = unconnectedSocket(name, url, newTarget.prototype as object, events)
          if (kind !== 'held') loseConnection(name, socket, events)

          return socket
        })
      },
    })
    guarded.add(Guarded)
    target[name] = Guarded
    nameOnInstances(Real, Guarded)
  }
}

/** `new socket.constructor(url)` opens another socket like this one. */
function nameOnInstances(real: SocketClass, asks: SocketClass): void {
  const prototype = real.prototype as object
  Object.defineProperty(prototype, 'constructor', {
    ...Object.getOwnPropertyDescriptor(prototype, 'constructor'),
    value: asks,
  })
}

/** What `fetch` itself allows. */
const MAX_REDIRECTS = 20

/** `fetch` that asks again at every redirect: an allowed origin may send a request on to a closed one. */
async function askingFetch(
  real: typeof fetch,
  input: RequestInfo | URL,
  init?: RequestInit,
  redirects = 0,
): Promise<Response> {
  const { method, url } = fetchTarget(input, init)
  return await answered(method, url, async (answer) => {
    if (answer.kind === 'held') return await new Promise<never>(() => {})
    if (answer.kind !== 'open') throw answer.error
    const request = new Request(input, init)
    const follow = request.redirect === 'follow'
    // What a runtime adds to `fetch` (`dispatcher`, `proxy`) is not part of a `Request`.
    const options: RequestInit = { ...init, redirect: follow ? 'manual' : request.redirect }
    for (const part of ['method', 'headers', 'body'] as const) delete options[part]
    const response = await sendingOut((connected) =>
      real(request.clone(), options).finally(connected),
    )
    const next = follow ? await redirected(request, response) : undefined
    if (!next) return response
    if (redirects === MAX_REDIRECTS) throw new TypeError('fetch failed: too many redirects')
    const last = await askingFetch(real, next, { ...options, redirect: 'follow' }, redirects + 1)

    // As the runtime's own: Node says `cors` once a redirect has left the origin, Bun never does.
    const hasLeft = last.type === 'basic' && new URL(next.url).origin !== new URL(request.url).origin

    return Object.defineProperties(last, {
      redirected: { value: true },
      ...(hasLeft ? { type: { value: 'cors' } } : {}),
    })
  })
}

/** The request a redirect asks for, as the fetch standard builds it. */
async function redirected(request: Request, response: Response): Promise<Request | undefined> {
  const { status } = response
  const location = [301, 302, 303, 307, 308].includes(status) && response.headers.get('location')
  if (!location) return undefined
  // `node-fetch` has a stream of Node there.
  const body = response.body as ReadableStream | Readable | null
  if (body instanceof Readable) body.destroy()
  else await body?.cancel()
  const url = new URL(location, request.url)
  if (!/^https?:$/.test(url.protocol)) {
    throw new TypeError('fetch failed', { cause: new Error(`Redirected to ${url.protocol}`) })
  }
  const isRead = request.method === 'GET' || request.method === 'HEAD'
  const becomesGet = status === 303 ? !isRead : status < 303 && request.method === 'POST'
  const headers = new Headers(request.headers)
  const dropped = [
    ...(url.origin === new URL(request.url).origin
      ? []
      : ['authorization', 'cookie', 'proxy-authorization']),
    ...(becomesGet
      ? ['content-encoding', 'content-language', 'content-length', 'content-location', 'content-type']
      : []),
  ]
  for (const name of dropped) headers.delete(name)

  return new Request(url, {
    method: becomesGet ? 'GET' : request.method,
    headers,
    signal: request.signal,
    ...(isRead || becomesGet ? {} : { body: await request.arrayBuffer() }),
  })
}

interface UnconnectedSocket extends EventTarget {
  readyState: number
  onerror?: ((event: Event) => void) | null
  onclose?: ((event: Event) => void) | null
}

/** A `WebSocket` or `EventSource` that is still connecting, and hears nothing. */
function unconnectedSocket(
  name: SocketName,
  url: string,
  prototype: object,
  events: EventClasses,
): UnconnectedSocket {
  const socket = new events.EventTarget() as UnconnectedSocket
  // `instanceof`, and the methods of a subclass (a reconnecting socket).
  Object.setPrototypeOf(socket, prototype)
  const own: Record<string, unknown> = {
    url,
    readyState: 0,
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    close: () => {},
    ...(name === 'WebSocket'
      ? {
          bufferedAmount: 0,
          extensions: '',
          protocol: '',
          binaryType: 'blob',
          send() {
            if (socket.readyState === 0) {
              throw new DOMException('Still in CONNECTING state.', 'InvalidStateError')
            }
          },
        }
      : { withCredentials: false }),
  }
  // Defined, not assigned: on the prototype these are accessors that reject this object.
  for (const [key, value] of Object.entries(own)) {
    Object.defineProperty(socket, key, {
      value,
      writable: true,
      configurable: true,
      enumerable: true,
    })
  }

  return socket
}

/** Its connection fails: `error`, then (a `WebSocket`) `close`. */
function loseConnection(name: SocketName, socket: UnconnectedSocket, events: EventClasses): void {
  setTimeout(() => {
    socket.readyState = name === 'WebSocket' ? 3 : 2
    dispatch(socket, new events.Event('error'))
    if (name !== 'WebSocket') return
    const close = { code: 1006, reason: '', wasClean: false }
    dispatch(socket, Object.assign(new events.Event('close'), close))
  }, 0)
}

/** With its `on…` property called once: happy-dom's `dispatchEvent` does it by itself, Node's does not. */
function dispatch(socket: UnconnectedSocket, event: Event): void {
  const name = event.type === 'close' ? 'onclose' : 'onerror'
  const handler = socket[name]
  let called = false
  const once = (heard: Event): void => {
    called = true
    handler?.call(socket, heard)
  }
  socket[name] = once
  socket.dispatchEvent(event)
  if (!called) once(event)
  // Unless the handler has put another one there.
  if (socket[name] === once) socket[name] = handler ?? null
}

interface XhrMethods {
  open: (method: string, url: string | URL, async?: boolean, ...rest: unknown[]) => void
  send: (body?: unknown) => void
}

/**
 * The DOM's own `XMLHttpRequest` runs the failure, so its events and states are
 * the ones it always produces; below it `node:http` refuses. Except for a
 * synchronous request: happy-dom sends it from a child process, and it cannot
 * be held, so it fails here.
 */
function guardXhr(proto: XhrMethods): void {
  const asked = new WeakMap<object, { method: string; url: string; async: boolean }>()
  const { open, send } = proto
  proto.open = function (this: object, method, url, async = true, ...rest) {
    asked.set(this, { method: method.toUpperCase(), url: String(url), async })
    Reflect.apply(open, this, [method, url, async, ...rest])
  }
  proto.send = function (this: object, body) {
    const request = asked.get(this)
    const run = (): void => Reflect.apply(send, this, [body])
    if (!request) return run()
    answered(request.method, request.url, (answer) => {
      if (answer.kind === 'open') return run()
      if (request.async) return answer.kind === 'held' ? undefined : run()
      throw answer.error
    })
  }
}

// ── The packages Bun has built in ───────────────────────────────────────────

/** A package that is a function (`require('node-fetch')`), with what else it exports. */
type FunctionPackage = RequestApis & { default?: unknown; [name: string]: unknown }

/**
 * Bun answers these names with code of its own, whatever a project has installed,
 * and hands everybody the same object. `import` copies the properties of that
 * object when the first module asks for it, so this runs before the DOM or a
 * component is loaded. A package that is itself a function is replaced where it
 * is required: libraries do it by several names (`next/dist/compiled/ws`).
 *
 * Node has none of them (`builtIn` finds nothing): an installed one sends
 * through what is guarded below.
 */
export function guardBuiltInPackages(builtIn: (name: string) => unknown): void {
  const undici = builtIn('undici') as (RequestApis & { request: UndiciRequest }) | undefined
  if (undici) {
    guardApis(undici, nativeEvents)
    undici.request = guardedUndiciRequest(undici.request)
  }
  const packages: Record<string, (real: never) => unknown> = {
    'node-fetch': guardedNodeFetch,
    'isomorphic-fetch': guardedNodeFetch,
    // It is given the `fetch` it sends with, or takes the one of Bun.
    '@vercel/fetch':
      (real: (send?: typeof fetch) => unknown) =>
      (send = asking.fetch) =>
        real(send),
    ws: guardedWs,
  }
  const replaced = new Map<unknown, unknown>()
  for (const [name, guard] of Object.entries(packages)) {
    const real = builtIn(name) as FunctionPackage | undefined
    if (!real) continue
    const asks = guard(real as never)
    for (const key of Object.keys(real)) if (real[key] === real) real[key] = asks
    real.default = asks
    replaced.set(real, asks)
  }
  if (replaced.size === 0) return
  const { require } = Module.prototype
  Module.prototype.require = Object.assign(function (this: NodeModule, id: string): unknown {
    const found: unknown = Reflect.apply(require, this, [id])

    return replaced.get(found) ?? found
  }, require)
}

/** `node-fetch` also sends the streams from before `Readable`, such as those of the `form-data` package. */
function guardedNodeFetch(real: typeof fetch): typeof fetch {
  const own: RequestApis = { fetch: real }
  guardApis(own, nativeEvents)

  return new Proxy(own.fetch!, {
    apply(asks, self, [input, init]: Parameters<typeof fetch>) {
      const body: unknown = init?.body
      const isOld = body instanceof Stream && !(Symbol.asyncIterator in body)

      return Reflect.apply(asks, self, [
        input,
        isOld ? { ...init, body: new Readable().wrap(body as NodeJS.ReadableStream) } : init,
      ])
    },
  })
}

type UndiciRequest = (
  url: string | URL,
  options?: { method?: string; maxRedirections?: number },
) => Promise<unknown>

function guardedUndiciRequest(real: UndiciRequest): UndiciRequest {
  return async (url, options) => {
    const { method } = fetchTarget(url, options)
    const rule = current()?.rule
    return await answered(method, String(url), async (answer) => {
      if (answer.kind === 'held') return await new Promise<never>(() => {})
      if (answer.kind !== 'open') throw answer.error
      // By default `undici` hands a redirect to its caller. Followed in there, it could
      // lead to a closed origin, and nobody would be asked.
      const isLimited = rule !== undefined && rule.open !== true

      return await real(url, isLimited ? { ...options, maxRedirections: 0 } : options)
    })
  }
}

/** What the `ws` package calls instead of sending the request that opens a socket. */
interface WsOptions {
  finishRequest?: (request: http.ClientRequest, socket: object) => void
  createConnection?: () => net.Socket
}

/**
 * The `ws` package fails by itself when its request does, so its events, its
 * `readyState` and its `close()` are the real ones.
 */
function guardedWs(real: SocketClass): SocketClass {
  const asks = new Proxy(real, {
    construct(target, args: [string | URL, ...unknown[]], newTarget) {
      if (!current()) return Reflect.construct(target, args, newTarget) as object
      const [url, second, third] = args
      const isOptions = typeof second === 'object' && second !== null && !Array.isArray(second)
      const options = (isOptions ? second : third) as WsOptions | undefined

      return answered('WebSocket', String(url), (answer): object => {
        const how: WsOptions =
          answer.kind === 'open'
            ? // Sent through `node:http`, where a redirect is judged as well.
              { finishRequest: options?.finishRequest ?? ((request) => void request.end()) }
            : {
                createConnection: () => new net.Socket(),
                finishRequest: (request) => {
                  if (answer.kind !== 'held') request.destroy(answer.error)
                },
              }

        return Reflect.construct(
          target,
          [url, isOptions ? undefined : second, { ...options, ...how }],
          newTarget,
        ) as object
      })
    },
  })
  nameOnInstances(real, asks)

  return asks
}

// ── Below them: node:http, node:https, and every other connection ────────────

interface AgentMethods {
  addRequest: (request: AgentRequest, options: ConnectOptions, ...rest: unknown[]) => void
  createSocket: (request: AgentRequest, ...rest: unknown[]) => void
}

/** A `http.ClientRequest`, with what an agent uses of it. */
interface AgentRequest {
  method: string
  path: string
  protocol: string
  getHeader: (name: string) => unknown
  onSocket: (socket: undefined, error: Error) => void
  once: (event: 'socket', listener: () => void) => void
}

interface ConnectOptions {
  host?: string | undefined
  port?: number | string | undefined
  path?: string | undefined
  socketPath?: string | undefined
}

/**
 * However a request of `node:http` or `node:https` was made, it asks an agent
 * for a connection, a kept-alive one as well.
 */
function guardAgents(): void {
  const agent = http.Agent.prototype as unknown as AgentMethods
  const { addRequest } = agent
  agent.addRequest = function (request, options, ...rest) {
    const add = (): void => Reflect.apply(addRequest, this, [request, options, ...rest])
    // A local socket, not a server.
    if (options.socketPath) return add()
    answered(agentMethod(request), agentUrl(request, options), (answer) => {
      if (answer.kind === 'open') {
        return sendingOut((connected) => {
          request.once('socket', connected)
          connectWithOwnPass(this, request)
          add()
        })
      }
      // Without a connection a request waits, for as long as it takes.
      if (answer.kind !== 'held') request.onSocket(undefined, answer.error)
    })
  }
}

/** The scope and the pass of each request that an agent was asked to connect. */
const passes = new WeakMap<AgentRequest, Verifying>()

/**
 * A request can wait in the queue of its agent, which then connects it from the
 * callback of another one. `createSocket` is where the agent, or a class built
 * on it, connects, and it knows the request.
 */
function connectWithOwnPass(agent: AgentMethods, request: AgentRequest): void {
  const state = context.getStore()
  if (state) passes.set(request, state)
  let owner = agent
  while (!Object.hasOwn(owner, 'createSocket')) owner = Object.getPrototypeOf(owner) as AgentMethods
  const { createSocket } = owner
  if (guarded.has(createSocket)) return
  owner.createSocket = function (asked, ...rest) {
    const create = (): void => Reflect.apply(createSocket, this, [asked, ...rest])
    const own = passes.get(asked)

    return own ? context.run(own, create) : create()
  }
  guarded.add(owner.createSocket)
}

function agentMethod(request: AgentRequest): string {
  // How the `ws` package (which happy-dom uses too) opens a socket.
  if (String(request.getHeader('upgrade')).toLowerCase() === 'websocket') return 'WebSocket'
  // The DOM asks another origin first whether it may send the request.
  const preflight = request.method === 'OPTIONS' && request.getHeader('access-control-request-method')

  return String(preflight || request.method).toUpperCase()
}

function agentUrl(request: AgentRequest, { host, port }: ConnectOptions): string {
  const at = hostAndPort(host, port)
  const isProxy = isEnvironmentProxy(at)
  // A tunnel. A server that is not the proxy could lead it anywhere.
  if (request.method === 'CONNECT') return isProxy ? `https://${request.path}` : UNREADABLE
  // A proxy is asked for the whole address. With NODE_USE_ENV_PROXY, Node writes it for any server.
  const isWhole = /^https?:/i.test(request.path)
  const isOfServer = originsAt(at).some((url) => httpOrigin(url) === wholeOrigin(request.path))
  if (isWhole && (isProxy || isOfServer)) return request.path

  return `${request.protocol}//${at}${isWhole ? '/' : request.path}`
}

const wholeOrigin = (address: string): string | undefined =>
  URL.canParse(address) ? new URL(address).origin : undefined

function hostAndPort(host = 'localhost', port?: number | string): string {
  return `${net.isIPv6(host) ? `[${host}]` : host}${port ? `:${port}` : ''}`
}

/**
 * Every connection of this process that is not a local socket. A request that
 * was asked for above passes, because its origin is open; the rest is judged by
 * host and port, and reported as `CONNECT`.
 */
function guardSockets(): void {
  const { connect } = net.Socket.prototype
  net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
    const go = (): net.Socket => Reflect.apply(connect, this, args)
    const state = current()
    const target = state && connectTarget(args)
    if (!target || isReachable(state, target)) return go()

    return answered('CONNECT', `${target.port === '443' ? 'https' : 'http'}://${target.at}`, (answer) => {
      if (answer.kind === 'open') return go()
      // Or its user would take it for a connected one, and write to it.
      Object.assign(this, { connecting: true })
      if (answer.kind !== 'held') process.nextTick(() => this.destroy(answer.error))

      return this
    })
  } as typeof connect
}

/** `connect(options)`, `connect(port, host)`, or the list `net.connect` makes of either. */
function connectTarget(args: readonly unknown[]): { at: string; port: string } | undefined {
  const [first, second] = (Array.isArray(args[0]) ? args[0] : args) as unknown[]
  const { host, port, path } = (
    typeof first === 'object' && first !== null
      ? first
      : { port: first, host: typeof second === 'string' ? second : undefined }
  ) as ConnectOptions
  // A local socket or a pipe, also in the place of the port. Without either, `connect` throws.
  if (path || port === undefined || port === null) return undefined
  if (typeof first === 'string' && !(Number(first) >= 0)) return undefined

  return { at: hostAndPort(host, port), port: String(port) }
}

/** Is there an open origin behind this host and port? Or the proxy, for a request that may go out? */
function isReachable({ rule, pass }: Verifying, { at }: { at: string }): boolean {
  if (rule.open === true) return true
  if (pass?.isValid && isEnvironmentProxy(at)) return true

  return originsAt(at).some((url) => requestIsOpen(rule, 'CONNECT', url))
}

function isEnvironmentProxy(at: string): boolean {
  const proxies = environmentProxies(process.env).map(({ host }) => host)

  return originsAt(at).some((url) => proxies.includes(new URL(url).host))
}

/** A connection does not say which of the two it is for. */
function originsAt(at: string): string[] {
  return [`http://${at}`, `https://${at}`].filter((url) => URL.canParse(url))
}
