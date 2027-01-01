/**
 * How each kind of holder is cleared. Ships with `resetScope()` only: a
 * package registers what it holds (`_holds((kit) => kit.…(what))`) and this
 * module does the work, through structural types, so no package depends on
 * another.
 */
import { _b, _isInUpdate, batch } from './batch'
import type { PagePart } from './effect'
import { isClient } from './environment'
import { askBroken, brokenNow, forgetValues, takeErrors, tellApp, type TakeError } from './reset-broken'
import { _resetState } from './reset-registry'
import { _loadAgain } from './reset-tabs'
import type { Signal } from './signal'

/**
 * What a reset clears. `'user'`: everything that belongs to the signed-in user.
 * `'test'`: that, plus what is marked `perUser: false` and state only a test
 * has to put back (the clock, the locale, hotkeys).
 */
export type ResetScope = 'user' | 'test'

/** Anything with a `clear()`: a map, a set, a cache. */
export interface Clearable {
  clear(): void
}

/** An instance in a registry: a store, a model. */
export interface HeldInstance {
  /** `false`: marked by the developer as not belonging to the user. */
  readonly perUser?: boolean | undefined
  reset?(): void
  dispose?(): void
  /** Its signals, by name (other values are ignored). */
  readonly store?: Record<string, unknown> | undefined
}

/** The part of a router a reset needs. */
export interface HeldRouter {
  /** Asked before the middleware and the guards of every navigation; `true` cancels it. */
  readonly _blockers: { add(blocker: () => Promise<boolean>): unknown; delete(blocker: () => Promise<boolean>): unknown }
  readonly mode: string
  readonly _base: string
  /** Where the last one that started goes. */
  readonly _lastNavPath: string | null
  /** End everything in flight: nothing that started before writes, commits or fails any more. */
  _cancel(): void
  /** Load the page at the current path, in the state of the first load, its error page included. Never rejects. */
  _visit(): Promise<string>
  /** Called when a navigation has ended and none runs, and when the router is destroyed. The router drops it when it leaves for another site. */
  _onIdle?: (() => void) | undefined
  /** Report a failure nobody awaits. */
  _reportFailure(error: unknown, path: string): void
  /** No provider shows it. */
  _destroyed?: boolean | undefined
  /** `0`: none started since the reset, and where a step of an ended one says to go is followed. `1`: not followed. */
  _navigationStartTime: number
  _committedMiddlewareData: Record<string, unknown>
  readonly _currentPath: { peek(): string }
  readonly _initialGate: Signal<boolean>
  readonly _initialError: Signal<{ error: unknown } | null | undefined>
  readonly _loaderNotFound: Signal<string | null>
  /** The not-found page of a guard. A write is seen at once, as that of a signal. */
  _guardNotFound?: object | undefined
  readonly _loaderData: Clearable
  readonly _loaderDataKeys: Clearable
  readonly _loaderCache: Clearable
  readonly _scrollPositions: Clearable
}

interface HeldQuery {
  readonly options: { readonly perUser?: boolean | undefined }
  readonly resetState: object
  readonly observers: readonly HeldObserver[]
  setState(state: object): void
  cancel(options: { silent: boolean }): Promise<void>
}

interface HeldObserver {
  readonly options: object
  hasListeners(): boolean
  setOptions(options: never): void
}

interface MutationOptions {
  readonly perUser?: boolean | undefined
  readonly mutationKey?: unknown
  readonly onSuccess?: unknown
  readonly onError?: unknown
  readonly onSettled?: unknown
}

interface HeldMutation {
  readonly options: MutationOptions
  readonly state: { readonly status: string }
  setOptions(options: never): void
}

type Callback = (...args: unknown[]) => unknown

/** The part of a (TanStack) query cache a reset needs. */
export interface HeldQueryCache {
  getAll(): HeldQuery[]
  remove(query: never): void
}

/** The part of a (TanStack) mutation cache a reset needs. */
export interface HeldMutationCache {
  config: { onSuccess?: unknown; onError?: unknown; onSettled?: unknown }
  getAll(): HeldMutation[]
  remove(mutation: never): void
  /** Left here by `useMutation`: its mutations that are not settled, also those the app took out of the cache. */
  readonly flights?: Set<Flight>
}

/** A mutation of `useMutation` that is not settled: how to detach its component, and reject its caller. */
export interface Flight {
  readonly mutation: object
  readonly observer: { reset(): void }
  readonly reject: (reason: unknown) => void
}

/** An entry of `@pyreon/storage`. */
interface HeldValue {
  readonly options?: { readonly perUser?: boolean | undefined } | undefined
  readonly defaultValue: unknown
  readonly signal: { remove(): unknown; set(value: never): void }
  /** Made outside every component and store: its variable is the only way to it, so it lives on for the next user. */
  readonly forPage?: boolean | undefined
  /** Sets the value with no write to the disk, and drops one that is pending. */
  applyExternal(value: unknown): void
}

const nothing = (): void => {}

/** Whether the last reset failed, known when it is over. */
let failed: Promise<boolean> = /* @__PURE__ */ Promise.resolve(false)

/** What a reset remembers of a router for the next one. */
interface Empty {
  /** How often the page was loaded in a row of resets: until one comes that found a page shown for {@link CALM_MS}. */
  loads: number
  /** Whether nothing was shown before either. */
  readonly hidden: boolean
  readonly at: number
  /** The router's own `_cancel`. */
  readonly cancel: () => void
  /**
   * The router asks it before every navigation while a reset runs, and after one that failed. The document is loading
   * then, and none shows a page in this one: where the app wants to go (`push('/login')` in its `catch`) is loaded.
   */
  readonly shut: () => Promise<boolean>
}

const emptied = /* @__PURE__ */ new WeakMap<HeldRouter, Empty>()

/** The page the last navigation went to, in a document that holds nothing of the user. A router in memory has no address to load. */
function loadTarget(router: HeldRouter): void {
  const path = router._lastNavPath ?? router._currentPath.peek()
  if (router.mode !== 'memory') _loadAgain((router.mode === 'hash' ? '#' : router._base) + path)
}

const isEmpty = (router: HeldRouter): boolean => router._initialGate.peek() && router._initialError.peek() === null
/** No navigation of it runs. Where a late answer says to go counts, unless no provider shows the router. */
const idle = (router: HeldRouter): void => void (router._navigationStartTime = router._destroyed ? 1 : 0)
const isIdle = (router: HeldRouter): boolean => router._navigationStartTime < 2
/** As many redirects a chain may have. */
export const MAX_LOADS = 10
/** No page that resets as soon as it is shown takes this long to do it again. */
const CALM_MS = 10_000

/**
 * Load the page for whoever is there now, as the first one of a document: its
 * guards and loaders decide, and a failure shows the route's error page. A
 * navigation of the app goes first. When one ends and nothing is shown (it was
 * refused), the page is loaded then.
 */
function loadPage(router: HeldRouter, empty: Empty): void {
  const stop = (): void => {
    if (router._onIdle === next) router._onIdle = undefined
  }
  const look = (): void => {
    // A later reset took over.
    if (router._onIdle !== next) return
    // No provider shows it: the next one loads its page.
    if (router._destroyed || !isEmpty(router)) stop()
    // A navigation started since calls `next` when it ends.
    else if (isIdle(router)) visit()
  }
  const visit = (): void => {
    if (++empty.loads > MAX_LOADS) {
      const error = new Error(loop())
      stop()
      router._reportFailure(error, router._currentPath.peek())
      router._initialError.set({ error })

      return
    }
    // Refused, with nowhere to go: the error state, as on a first load.
    void router._visit().then((result) => {
      if (result !== 'superseded') stop()
    })
  }
  const next = (): void => {
    if (isEmpty(router)) idle(router)
    // After the code that awaits this navigation, or the reset: it may start one.
    setTimeout(look)
  }
  router._onIdle = next
  setTimeout(look)
}

/** A function: made when this module loads, a bundler would keep it in an app that never resets. */
const loop = (): string =>
  `[Pyreon] The page was loaded ${MAX_LOADS} times in a row because of resetScope('user'): a guard, a middleware or a loader of it, or the page itself, resets or ` +
  "navigates each time. Say where to go when nobody is signed in: `await resetScope('user'); return '/login'` in a guard."

export class ResetKit {
  readonly errors: unknown[] = []
  /** How many of them are of a part of the page that is broken at the end. */
  brokenParts = 0
  /** What threw in this reset, and may be right or gone at its end. */
  private readonly passing = new Map<PagePart, unknown>()
  /** Async parts, none of which rejects. */
  readonly pending: Promise<unknown>[] = []
  /** Runs when every holder has run, before anything on the page sees it. */
  readonly last: (() => void)[] = []
  /** Runs when the pages are back. */
  readonly shown: (() => void)[] = []
  readonly reason: DOMException
  /** What is on disk and marked `perUser: false`, as `<where>:<key>`. */
  readonly kept = new Set<string>()
  /** The signals of `@pyreon/storage`: whatever else holds one leaves it to {@link stored}. */
  private readonly storage = new Map<unknown, HeldValue>()
  /** Development: whether `resetScope()` settled in this task, so the mutation that awaits it is answered now. */
  answering = false
  /** The reset is over: whether it failed. */
  readonly end: (failed: boolean) => void

  constructor(
    readonly scope: ResetScope,
    /** The page loaded after the sign-out and has not started: only what it read from the disk is that user's. */
    readonly beforeStart: boolean,
    /** Whether notes say what is on disk. Without them only the signals on this page know. */
    readonly noted: boolean,
    /** Whether it runs for a server request. */
    readonly inRequest: boolean,
  ) {
    if (process.env.NODE_ENV !== 'production') _resetState().warnLate = warnLate
    this.reason = new DOMException(`[Pyreon] Cancelled by resetScope('${scope}').`, 'AbortError')
    let end!: (failed: boolean) => void
    failed = new Promise((resolve) => {
      end = resolve
    })
    this.end = end
    if (!isClient) return
    const state = _resetState()
    const over = (state.over = Promise.all([state.over, failed]).then(() => {
      if (state.over === over) state.over = undefined
    }))
  }

  /** Run `fn`; what it throws, or what its promise rejects with, is reported at the end and stops nothing. */
  attempt(fn: () => unknown): void {
    try {
      const result = fn()
      if (typeof (result as PromiseLike<unknown> | undefined)?.then === 'function') {
        this.pending.push(Promise.resolve(result).catch((err: unknown) => this.errors.push(err)))
      }
    } catch (err) {
      this.errors.push(err)
    }
  }

  /**
   * `fn` as one update: what is on the page sees all of it, never half. What
   * fails there stops nothing else, and is an error of this reset. A part of the
   * page (`user().name`, when there is nobody) can be right again before the end:
   * {@link askPage} finds out. Called inside an update that is running (by a
   * component that is being built, an effect, an event handler), it ends with
   * that one, and so does what it returns.
   */
  settle(fn: () => void): Promise<void> | undefined {
    const inside = _isInUpdate()
    forgetValues()
    const stop = takeErrors(this.take)
    this.attempt(() => batch(fn))
    if (inside) return Promise.resolve().then(stop)
    stop()

    return undefined
  }

  /** Whether something on the page is broken: it may still show the user. Its errors are errors of this reset. */
  askPage(): void {
    const stop = takeErrors(this.take)
    this.attempt(() => batch(askBroken))
    stop()
    const now = brokenNow()
    this.brokenParts = now.size
    this.errors.push(...now.values())
    if (_b.e) {
      this.errors.push(
        new Error(
          '[Pyreon] Something threw on this page before `resetScope` was loaded, so nobody knows whether it still shows the user. ' +
            'Repair it: it was reported when it threw.',
        ),
      )
    }
    // Right again, or gone: no error of this reset, but somebody should hear of it.
    for (const [part, err] of this.passing) if (!now.has(part)) tellApp(err)
  }

  /** A test's reset answers for what throws in it, and for nothing that the test itself broke. */
  private readonly take: TakeError = (err, part) => {
    if (part && isClient && this.scope === 'user') this.passing.set(part, err)
    else this.errors.push(err)
  }

  /** Whether this reset leaves something marked `perUser: false` alone. */
  keeps(held: { readonly perUser?: boolean | undefined }): boolean {
    return this.scope === 'user' && held.perUser === false
  }

  /** Empty every collection. */
  clear(...held: readonly Clearable[]): void {
    for (const one of held) this.attempt(() => one.clear())
  }

  /**
   * End every instance of a registry and drop it; the next use makes a new one.
   * Whoever still has the old one (a shell that stayed on the page, an answer
   * that arrives late) reads initial values and writes nowhere.
   */
  instances(registry: Map<string, unknown>): void {
    if (this.beforeStart) return
    // Before the rest of `last`: when {@link stored} has seen every storage signal.
    this.last.unshift(() => {
      const all = [...registry] as [string, HeldInstance][]
      const cells = (held: HeldInstance): Cell[] => cellsOf(held).filter((cell) => !this.storage.has(cell))
      // A cleared instance may expose a signal of one that stays: that one keeps its value.
      const kept = all.flatMap(([, held]) => (this.keeps(held) ? cells(held) : [])).map((cell) => [cell, cell.peek()] as const)
      // What storage owns, storage resets: `reset()` would put back, and store, what was on disk when the instance was made.
      const setters = [...this.storage.values()].map(({ signal }) => [signal, signal.set] as const)
      for (const [signal] of setters) signal.set = nothing
      for (const [id, held] of all) {
        if (this.keeps(held)) continue
        registry.delete(id)
        // On a server nothing is on a page, and a signal may be shared with other requests.
        if (isClient) this.attempt(() => held.reset?.())
        this.attempt(() => held.dispose?.())
        if (isClient) for (const cell of cells(held)) seal(cell, registry)
        if (process.env.NODE_ENV !== 'production' && this.scope === 'user') this.shown.push(() => warnIfWatched(id, held))
      }
      for (const [signal, set] of setters) signal.set = set
      for (const [cell, value] of kept) cell.set(value)
    })
  }

  /**
   * The values of `@pyreon/storage`: back to the default, in memory. What lies
   * on disk is deleted by its notes. A signal made in a component or a store
   * ends: the next call of the hook makes a new one, and a late write to the
   * old one goes nowhere. One made at module level goes on for the next user,
   * because its variable is the only way to it.
   */
  stored(registry: Map<string, unknown>): void {
    const memory = registry.get('scope:memory') as Map<string, string> | undefined
    const shared = registry.get('scope:shared') as Map<string, true> | undefined
    for (const key of memory?.keys() ?? []) if (this.scope === 'test' || !shared?.has(key)) memory!.delete(key)
    // The request still carries the cookies of the user, for whoever reads one after this.
    if (this.inRequest && this.scope === 'user') registry.set('scope:ended', true)
    for (const [key, entry] of registry) {
      if (!key.startsWith('entry:')) continue
      const value = entry as HeldValue
      this.storage.set(value.signal, value)
      if (this.keeps(value.options ?? {})) {
        this.kept.add(key.slice('entry:'.length))
        continue
      }
      // A test also wants what has no note (`perUser: false`) off the disk.
      this.attempt(() => (this.scope === 'test' || !this.noted ? value.signal.remove() : value.applyExternal(value.defaultValue)))
      // It takes no writes any more (`_forUser`), and nobody may find it again.
      if (isClient && !this.beforeStart && !value.forPage) registry.delete(key)
    }
  }

  /**
   * The routed page. Off: nothing rendered, nothing kept, nothing in flight.
   * Back: loaded as the first page is. A router no provider shows is cleared
   * all the same; the next provider loads its page.
   */
  router(router: HeldRouter): () => void {
    const gate = router._initialGate
    const since = emptied.get(router)
    const at = Date.now()
    const still = since !== undefined && isEmpty(router)
    // A page that resets when it is shown (its first request finds the session gone) goes round as well.
    const loads = since !== undefined && (still || at - since.at < CALM_MS) ? since.loads : 0
    const empty: Empty = {
      loads,
      hidden: still ? since.hidden : gate.peek(),
      at,
      cancel: since?.cancel ?? router._cancel,
      shut: since?.shut ?? (async () => {
        const lost = await failed
        if (lost) loadTarget(router)

        return lost
      }),
    }
    emptied.set(router, empty)
    empty.cancel()
    // A provider inside a <UserScope> destroys the router as it leaves. What was in flight has ended already, and what
    // started since (`resetScope('user')`, then `push('/login')`) goes on when this is over.
    router._cancel = nothing
    // Its provider did not come back with the page (the host took the app away): what waited for the end of this ends too.
    this.shown.push(() => {
      if (!router._destroyed) return
      router._cancel()
      idle(router)
    })
    batch(() => {
      gate.set(true)
      router._initialError.set(null)
      // After a test the page is the one that was there, a not-found page too.
      if (this.scope === 'test') return
      router._loaderNotFound.set(null)
      router._guardNotFound = undefined
    })
    this.clear(
      router._loaderData,
      router._loaderDataKeys,
      router._loaderCache,
      router._scrollPositions,
    )
    router._committedMiddlewareData = {}
    const block = (): void => {
      // `resetScope('user')` without `await`, then `push('/login')`: its guards are asked when all is over.
      router._blockers.add(empty.shut)
      // Also while no provider shows it: a scope around the provider brings it back.
      router._navigationStartTime = 0
    }
    block()
    // `destroy()` empties the blockers, and another provider may show the router before this is over.
    router._onIdle = block
    // The title of the user's last page; the router makes a new region when it has something to say.
    document.querySelector('[data-pyreon-route-announcer]')?.remove()

    return () => {
      // The router itself lets go of `block` when it sends the visitor to another site.
      const leaves = router._onIdle !== block
      router._blockers.delete(empty.shut)
      router._onIdle = undefined
      router._cancel = empty.cancel
      if (this.scope === 'test') gate.set(empty.hidden)
      else if (!leaves) loadPage(router, empty)
    }
  }

  /**
   * The title of the tab, once the page has left: `by` is the head that wrote it. When nothing in it sets one, it is the old
   * page's. So is every `<title>` but the first: the server puts the page's after the one of the template.
   */
  title(by: { resolve(): readonly { readonly tag: string }[] } | undefined): void {
    if (this.beforeStart || !isClient) return
    for (const more of document.head.querySelectorAll('title ~ title')) more.remove()
    if (by && !by.resolve().some(({ tag }) => tag === 'title')) document.title = ''
  }

  /** A query cache. Its fetches end now, its queries go with the rest. */
  queries(cache: HeldQueryCache): (() => void) | undefined {
    if (this.beforeStart) return undefined
    const ofUser = (): HeldQuery[] => cache.getAll().filter((query) => !this.keeps(query.options))
    // Whoever awaits a fetch gets a CancelledError.
    for (const query of ofUser()) this.attempt(() => void query.cancel({ silent: true }))

    return () => {
      const observers = new Set<HeldObserver>()
      for (const query of ofUser()) {
        this.attempt(() => {
          for (const observer of query.observers) observers.add(observer)
          // Not `reset()`: that goes back to `initialData`, which may be the user's.
          query.setState({ ...query.resetState, data: undefined, dataUpdatedAt: 0, status: 'pending' })
          cache.remove(query as never)
        })
      }
      // What is still on the page asks again, once it is all over.
      this.shown.push(() => {
        for (const observer of observers) if (observer.hasListeners()) observer.setOptions(observer.options as never)
      })
    }
  }

  /** A mutation cache: every mutation of the user ends now, and those that what ended has started end with the rest. */
  mutations(cache: HeldMutationCache): (() => void) | undefined {
    if (this.beforeStart) return undefined
    const end = (): void => endMutations(this, cache)
    end()

    return end
  }
}

type Cell = Signal<unknown> & { _v: unknown }

const cellsOf = (held: HeldInstance): Cell[] =>
  Object.values(held.store ?? {}).filter((field) => typeof field === 'function' && 'set' in field) as Cell[]

/**
 * Pin a signal to its value, until an instance in `registry` exposes it again
 * (a signal made outside `setup()`). The value, not `set`: in
 * `items.set(await answer)` the method was looked up before the wait.
 */
function seal(cell: Cell, registry: Map<string, unknown>): void {
  const value = cell._v
  Object.defineProperty(cell, '_v', {
    configurable: true,
    get: () => value,
    set: (next: unknown) => {
      if ([...registry.values()].some((held) => cellsOf(held as HeldInstance).includes(cell))) {
        Object.defineProperty(cell, '_v', { configurable: true, writable: true, value: next })
      } else if (process.env.NODE_ENV !== 'production') warnLate()
    },
  })
}

/** Development: a write to what a sign-out ended is dropped. */
function warnLate(): void {
  if (process.env.NODE_ENV === 'production') return
  // oxlint-disable-next-line no-console
  console.warn(
    "[Pyreon] A store, or what a storage hook gave a component, was written to after its user signed out: the write is dropped. This is an answer that arrived after resetScope('user'), " +
      'or code that kept the store in a variable. Call the store hook (`useCart()`) where you use it, wrap an app shell outside <RouterView> in <UserScope>, ' +
      'and make the signals of a store inside its setup function.',
  )
}

interface Watchable {
  readonly _s1?: unknown
  readonly _d1?: unknown
  readonly _s?: unknown
  readonly _d?: unknown
}

/** Whether an effect or a binding reads this signal or computed. */
function isWatched(field: unknown): boolean {
  if (typeof field !== 'function') return false
  const { _s1, _d1, _s, _d } = field as Watchable

  return [_s1, _d1, _s, _d].some((slot) => (slot instanceof Set ? slot.size > 0 : Boolean(slot)))
}

/**
 * Development: every page left, so whoever still watches a cleared instance is
 * a part of the page that stays. It holds the old instance: it never shows the
 * next user's, and a `computed` over a signal the store does not expose keeps
 * the last value it had.
 */
function warnIfWatched(id: string, held: HeldInstance): void {
  if (process.env.NODE_ENV === 'production') return
  const names = Object.entries(held.store ?? {})
    .filter(([, field]) => isWatched(field))
    .map(([name]) => name)
  if (names.length === 0) return
  // oxlint-disable-next-line no-console
  console.warn(
    `[Pyreon] The store "${id}" belonged to the user who signed out, and a part of the page outside <RouterView> still reads it (${names.join(', ')}). ` +
      'It never sees the store of the next user. Wrap that part in <UserScope>, so it is built again, and call the store hook inside it.',
  )
}

/** What a mutation that a reset ended does instead of its callbacks: throws the reason. */
const ended = new WeakMap<object, () => never>()
const guarded = new WeakSet<HeldMutationCache>()

/**
 * End the mutations of the user, for good: no callback of theirs runs any more
 * (an `onSuccess` writes the cache, an `onError` rolls it back to the old
 * user's data), nothing is sent again, and whoever awaits one goes on with an
 * `AbortError`. One that must live on, a sign-out that navigates in
 * `onSuccess`, says so: `perUser: false`.
 */
function endMutations(kit: ResetKit, cache: HeldMutationCache): void {
  if (!guarded.has(cache)) {
    guarded.add(cache)
    const { config } = cache
    // The cache's own callbacks run first, with the mutation among their arguments.
    const unlessEnded = (callback: unknown, instead: (end: () => never) => unknown): Callback => (...args) => {
      const end = ended.get(args.at(-2) as object)

      return end ? instead(end) : (callback as Callback | undefined)?.apply(config, args)
    }
    cache.config = {
      ...config,
      onSuccess: unlessEnded(config.onSuccess, (end) => end()),
      onError: unlessEnded(config.onError, nothing),
      onSettled: unlessEnded(config.onSettled, nothing),
    }
  }
  const flights = [...(cache.flights ?? [])]
  // Also what a sign-out sees that was called with `await mutateAsync()`: it says what to do.
  const reason = new DOMException(`${kit.reason.message} A mutation that must go on after a sign-out says \`perUser: false\`.`, 'AbortError')
  for (const m of new Set([...cache.getAll(), ...(flights.map((flight) => flight.mutation) as HeldMutation[])])) {
    const { options } = m
    if (kit.keeps(options)) continue
    cache.remove(m as never)
    if (m.state.status !== 'pending' || ended.has(m)) continue
    let told = false
    ended.set(m, () => {
      if (process.env.NODE_ENV !== 'production' && kit.answering && !told) {
        told = true
        warnIfItSignedOut(options)
      }
      throw reason
    })
    m.setOptions({
      ...options,
      // For a retry, or one that waited for the network: not sent as the next user, and no reason to try again.
      mutationFn: () => Promise.resolve(),
      onMutate: undefined,
      onSuccess: undefined,
      onError: undefined,
      onSettled: undefined,
    } as never)
    m.setOptions = nothing
  }
  for (const flight of flights) {
    if (!ended.has(flight.mutation)) continue
    cache.flights!.delete(flight) // Its request may never settle.
    // First, so its component shows no error.
    flight.observer.reset()
    flight.reject(reason)
  }
}

/**
 * Development: the mutation that is answered as `resetScope()` settles is the
 * one that called it. Only a hint hangs on that guess.
 */
function warnIfItSignedOut(options: MutationOptions): void {
  if (process.env.NODE_ENV === 'production') return
  if (!options.onSuccess && !options.onSettled) return
  const name = options.mutationKey === undefined ? 'A mutation' : `The mutation ${JSON.stringify(options.mutationKey)}`
  // oxlint-disable-next-line no-console
  console.warn(
    `[Pyreon] ${name} called resetScope('user'), which ends every mutation of the user, this one too: its callbacks do not run. ` +
      'Navigate inside its mutationFn, after `await resetScope(\'user\')`, or mark it `perUser: false`.',
  )
}
