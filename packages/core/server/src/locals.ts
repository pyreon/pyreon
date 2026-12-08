/**
 * The middleware → page channel (#5012), server only: `provideRequestLocals`
 * hands the page a frozen snapshot of `ctx.locals` and marks the request
 * per-visitor when it carries visitor data. Kept out of `./middleware`
 * (which `@pyreon/server/client` reaches through `useRequestLocals`) so no
 * browser bundle carries it.
 */
import { provide } from '@pyreon/core'
import { _markPerVisitor } from '@pyreon/runtime-server/internal'
import { type IslandLocals, IslandLocalsCtx, type RequestLocals, RequestLocalsCtx } from './middleware'
import { SERVER_ISLAND_MINT } from './server-island'

/**
 * Keys the framework itself writes into `ctx.locals` with no visitor data in
 * them (a CSP nonce, an island signing helper, a routing flag), with an
 * optional predicate saying when the value DOES carry visitor data. Every
 * other key counts. Registry-keyed on `globalThis`: two copies of this module
 * (see `RequestLocalsCtx`) must agree. Its size is the fixed set of framework
 * keys; an unregistered key can only over-mark, never leak.
 */
const _frameworkLocals: Map<PropertyKey, ((value: unknown) => boolean) | null> = ((
  globalThis as unknown as Record<symbol, Map<PropertyKey, ((value: unknown) => boolean) | null> | undefined>
)[Symbol.for('pyreon.server.frameworkLocals')] ??= new Map())

/**
 * @internal Register a key the framework writes into `ctx.locals`. Without
 * `carriesVisitorData`, its value never makes a request per-visitor; with it,
 * the value does exactly when `valueCarriesVisitorData` says so (zero's session: when its
 * verified data is not empty).
 */
export function _registerFrameworkLocal(key: PropertyKey, valueCarriesVisitorData?: (value: unknown) => boolean): void {
  _frameworkLocals.set(key, valueCarriesVisitorData ?? null)
}

// A CSP nonce and the island signing helper carry no visitor data.
_registerFrameworkLocal('cspNonce')
_registerFrameworkLocal(SERVER_ISLAND_MINT)

/**
 * @internal A fresh `ctx.locals`: a plain object. In dev it also carries a
 * non-enumerable `remoteAddress` accessor, because zero set the socket address
 * there before 0.56 (it is `remoteAddress(req)` now): a custom rate-limit
 * `keyFn` still reading it would silently put every caller in one bucket.
 * Reading it warns once and returns `undefined`; assigning it defines an
 * ordinary key. Non-enumerable, so it is never in the page's snapshot and
 * never counts as visitor data. Production has no such property.
 */
export function _newLocals(): RequestLocals {
  const locals: RequestLocals = {}
  if (process.env.NODE_ENV !== 'production') defineRemovedRemoteAddress(locals)

  return locals
}

let _warnedRemoteAddress = false

function defineRemovedRemoteAddress(locals: RequestLocals): void {
  Object.defineProperty(locals, 'remoteAddress', {
    configurable: true,
    enumerable: false,
    get() {
      if (!_warnedRemoteAddress) {
        _warnedRemoteAddress = true
        console.warn(
          '[Pyreon] ctx.locals.remoteAddress is no longer set: read the socket address with remoteAddress(ctx.req) ' +
            'from @pyreon/server. It reads undefined here, so a rate-limit keyFn built on it puts every caller in one bucket.',
        )
      }

      return undefined
    },
    set(value: unknown) {
      Object.defineProperty(locals, 'remoteAddress', { value, writable: true, enumerable: true, configurable: true })
    },
  })
}

/** Does `value` under `key` carry visitor data (see `provideRequestLocals`)? */
function carriesVisitorData(key: PropertyKey, value: unknown): boolean {
  if (value === undefined || value === null) return false
  if (!_frameworkLocals.has(key)) return true
  const predicate = _frameworkLocals.get(key)

  return predicate !== null && predicate !== undefined && predicate(value)
}

/**
 * The page's view of `locals`: a frozen copy of its own enumerable
 * properties (string and symbol keys), each read ONCE, now. A getter runs
 * here; a non-enumerable property is not copied (the page cannot see it).
 */
/** Which channel a snapshot is taken of, for its error messages. */
interface Channel {
  /** The middleware field (`ctx.locals`). */
  readonly field: string
  /** Who receives the snapshot (`the page`). */
  readonly receiver: string
  /** The reading API (`useRequestLocals()`). */
  readonly reader: string
}

const PAGE: Channel = { field: 'ctx.locals', receiver: 'the page', reader: 'useRequestLocals()' }
const ISLAND: Channel = { field: 'ctx.islandLocals', receiver: 'the island fragment', reader: 'useIslandLocals()' }

/**
 * `locals[key]`, read for its receiver (the snapshot, or the ISR gate's
 * presence check before the cache): a throwing getter becomes a `[Pyreon]`
 * error that says why the key is read at all.
 */
function readLocal(locals: Readonly<RequestLocals>, key: PropertyKey, channel: Channel = PAGE): unknown {
  try {
    return Reflect.get(locals, key)
  } catch (err) {
    throw new Error(
      `[Pyreon] Reading ${channel.field}[${String(key)}] for ${channel.receiver} threw. ${channel.reader} returns a ` +
        `snapshot of ${channel.field} taken when the render starts, so every key is read then: store a plain value, ` +
        'not a getter that can throw.',
      { cause: err },
    )
  }
}

/**
 * The receiver's view of `locals`: a frozen copy of its own enumerable
 * properties (string and symbol keys), each read ONCE, now. A getter runs
 * here; a non-enumerable property is not copied (the receiver cannot see it).
 */
function snapshotLocals(locals: RequestLocals | IslandLocals, channel: Channel): Readonly<RequestLocals> {
  const snap: Record<PropertyKey, unknown> = {}
  for (const key of Reflect.ownKeys(locals)) {
    if (Object.prototype.propertyIsEnumerable.call(locals, key)) snap[key] = readLocal(locals, key, channel)
  }
  Object.freeze(snap)
  if (process.env.NODE_ENV === 'production') return snap
  const readOnly = (key: PropertyKey): never => {
    throw new Error(
      `[Pyreon] ${channel.reader} is read-only: ${channel.receiver} cannot change ${channel.field}[${String(key)}]. ` +
        `Middleware owns ${channel.field}; keep per-render state in a store, a signal or the route loader.`,
    )
  }

  return new Proxy(snap, {
    set: (_t, key) => readOnly(key),
    defineProperty: (_t, key) => readOnly(key),
    deleteProperty: (_t, key) => readOnly(key),
  })
}

/**
 * Provide request locals into the component tree for the current render, so
 * `useRequestLocals()` reads them. `createHandler` and `renderPage` call it
 * for you; a custom adapter or fragment endpoint that renders outside them
 * calls it with its own `ctx.locals`.
 *
 * The render receives a frozen snapshot taken now (a key middleware adds
 * later never reaches it). When any key carries a value (not `undefined` or
 * `null`; framework keys excepted), the request is marked per-visitor: every
 * response it sends grants no shared-cache permission, and ISR neither stores
 * nor serves it. That is what makes `ctx.locals` safe as the one channel from
 * middleware to the page (#5012).
 */
export function provideRequestLocals(locals: RequestLocals): void {
  const snap = snapshotLocals(locals, PAGE)
  if (_localsCarryVisitorData(snap)) _markPerVisitor()
  provide(RequestLocalsCtx, snap)
}

/**
 * @internal Provide island locals (`ctx.islandLocals`) to a server-island
 * fragment render, for `useIslandLocals()`: a frozen snapshot taken now, and
 * the request is marked per-visitor when a key carries a value (the same
 * presence rule as the page's). Called ONLY by `renderServerIslandFragment`:
 * no page render ever provides it. Returns whether it marked the request.
 */
export function _provideIslandLocals(locals: IslandLocals): boolean {
  const snap = snapshotLocals(locals, ISLAND)
  const perVisitor = _localsCarryVisitorData(snap)
  if (perVisitor) _markPerVisitor()
  provide(IslandLocalsCtx, snap)

  return perVisitor
}

/**
 * @internal Whether `locals` holds any key set to a value (not `undefined` /
 * `null`) that is not a framework key without visitor data: the presence rule
 * `provideRequestLocals` marks a request per-visitor by. zero's ISR gate asks
 * it BEFORE looking a page up in the cache (a request that will hand visitor
 * data to the page is never served a shared entry). Reads own enumerable keys
 * only, like the page's snapshot.
 */
export function _localsCarryVisitorData(locals: Readonly<RequestLocals>): boolean {
  for (const key of Reflect.ownKeys(locals)) {
    if (!Object.prototype.propertyIsEnumerable.call(locals, key)) continue
    if (carriesVisitorData(key, readLocal(locals, key))) return true
  }

  return false
}
