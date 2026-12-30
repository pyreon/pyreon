/**
 * `resetScope()`: one call that clears everything that belongs to the
 * signed-in user, in every package. `./reset-registry` is how a package joins,
 * `./reset-kit` how each kind of holder is cleared, `./reset-disk` how a
 * package says what it stored and `./reset-clear-disk` how that is deleted,
 * `<UserScope>` in `@pyreon/core` the page itself.
 */
import { _b } from './batch'
import { _defaultErrorHandler, _errorHandler } from './effect'
import { isClient, isServer } from './environment'
import { clearDisk, stampDisk } from './reset-clear-disk'
import { _localStorage } from './reset-disk'
import { hearErrors } from './reset-broken'
import { MAX_LOADS, ResetKit, type ResetScope } from './reset-kit'
import { _resetState, type Holder, type HolderKind, type OwnHolder, type WithUsers } from './reset-registry'
import { _followSignOuts, _isLoadedAgain, _isNobodys, _isUsed, _keepWhatFailed, _loadAgain, _loadWhenBack, _NO_USERS } from './reset-tabs'
import { _hasRequestOwnerReader } from './scope'
import { runUntracked } from './tracking'
import { _sealTransfer } from './transfer'

export interface ResetOptions {
  /**
   * Tell the other tabs of this browser, which then start over. Default
   * `true` for `'user'`: the tabs share the session cookie and the storage.
   * Pass `false` when every tab has a session of its own.
   */
  tabs?: boolean | undefined
}

/** How long an app's async reset may hold the page back. */
const SETTLE_MS = 5_000
/**
 * How long deleting from IndexedDB may. Shorter, because nothing depends on
 * it: a value whose deletion is still on its way is never read (`./reset-disk`).
 */
const DATABASE_MS = 1_000

/**
 * Clear everything that belongs to the signed-in user: stores, queries, loader
 * data, permissions, storage, requests in flight, in every loaded package and
 * in every function added with `registerReset`. One call, at sign-out:
 *
 * 1. End the session on the server.
 * 2. `await resetScope('user')`.
 * 3. Navigate.
 *
 * The page inside `<RouterView>` and `<UserScope>` leaves first and is built
 * again at the end, so nothing on it keeps a value of the old user. Inside an
 * update (an event handler, an effect, a component that is being built) it
 * leaves when that has ended. Then work in flight ends with an `AbortError`.
 * What that wakes, a rollback or a `catch`, runs at once; everything is cleared
 * one task later, so what it wrote goes too. The other tabs start over
 * ({@link ResetOptions.tabs}).
 *
 * Every reset runs, also when one fails. What the failed one holds may still be
 * there then, so the page is loaded again as a document, and the promise rejects
 * with an `AggregateError` that lists them all. You need no `catch`: one that
 * goes elsewhere (`location.assign('/login')`) still does. Whatever throws on the
 * page because nobody is signed in may still show the old user, so it counts as
 * well. In the document loaded after a failure what throws is reported, and the
 * page is shown.
 *
 * What a developer marked `perUser: false` stays, and so do theme and locale.
 *
 * On a server it clears the state of the request it is called in, never that
 * of another.
 *
 * @example
 * async function signOut() {
 *   await api.logout()
 *   await resetScope('user')
 *   router.replace('/login')
 * }
 */
export const resetScope: (scope: ResetScope, options?: ResetOptions) => Promise<void> = /* @__PURE__ */ following(
  (scope, options = {}) => clearAll(scope, options, 'app'),
)

/**
 * Loading one of the two that sign a user out makes the page follow a sign-out in another tab (./reset-tabs) and remember what is
 * broken on it (./reset-broken). On both, because a bundler drops the one an app does not use.
 */
function following<T>(reset: T): T {
  _followSignOuts()
  if ((globalThis as WithUsers).__PYREON_USERS__ !== false) hearErrors()

  return reset
}

/**
 * @internal For a page that loaded after the sign-out, before it starts: what
 * the server wrote into this document stays, it is not that user's.
 */
export function _resetBeforeStart(): Promise<void> {
  return clearAll('user', {}, 'start')
}

/** @internal `resetScope('user')` for a sign-out that has to do more before the page goes: when it rejects, the caller loads the document. */
export const _resetUser: () => Promise<void> = /* @__PURE__ */ following(() => clearAll('user', {}, 'held'))

/** Counts the calls: the last one brings the pages back. */
let turns = 0
/** The last call that failed. The page goes with its document, also when an earlier call ends well after that. */
let lost = 0
/** What waits for that. Of a page only, and as long as a call is running: when the last one failed, nobody shows it. */
const whenShown: (() => void)[] = []
let running = 0
/** While the pages are built again, and how often in a row something on them called `resetScope` meanwhile. */
let isShowing = false
let inRow = 0

/** Throws when the page takes itself off for ever. Nothing is left to clear: it was cleared before the page was built. */
function needsAnEnd(scope: ResetScope): void {
  if (!isShowing || inRow < MAX_LOADS) return
  throw new Error(
    `[Pyreon] resetScope('${scope}') was called ${MAX_LOADS} times in a row by the page it had just shown, so this call did nothing. A component, an effect or ` +
      'an `onMount` inside <UserScope> calls it whenever it is built. Call it where the user signs out instead.',
  )
}

/** Throws on a server outside a request. */
function needsOneUser(request: Map<unknown, unknown> | undefined): void {
  if (request !== undefined || !isServer || !_hasRequestOwnerReader()) return
  throw new Error(
    "[Pyreon] resetScope('user') was called on a server outside a request, where no state belongs to one user. " +
      'Call it in the browser after the sign-out request, or inside the action or middleware that handles it.',
  )
}

/** Development: the page goes on before every database is deleted. */
function saySlowDatabase(): void {
  if (process.env.NODE_ENV === 'production') return
  // oxlint-disable-next-line no-console
  console.error(
    "[Pyreon] resetScope('user') did not wait any longer for IndexedDB: a deletion takes more than 1 s, usually because another tab has the " +
      'database open. The page goes on. What is not deleted yet is never read for the next user, and it goes when that tab lets it.',
  )
}

async function clearAll(scope: ResetScope, options: ResetOptions, caller: 'app' | 'start' | 'held'): Promise<void> {
  const beforeStart = caller === 'start'
  const request = _requestMap()
  if (scope === 'user') needsOneUser(request)
  needsAnEnd(scope)
  const kit = new ResetKit(scope, beforeStart, isServer || _localStorage() !== null, request !== undefined)
  // Nothing of the packages is registered: what they hold goes with the document.
  if ((globalThis as WithUsers).__PYREON_USERS__ === false && !beforeStart) kit.errors.push(new Error(_resetState()[_NO_USERS]))
  const turn = ++turns
  running++
  let failed = true
  // Not a handler on the promise of this function: a failure that nobody awaits has to stay an unhandled rejection.
  try {
    const showPages = await clearEverything(kit, request, options)
    forgive(kit)
    if (kit.errors.length === 0 && isClient) {
      whenShown.push(...kit.shown)
      // A second call (a double click) that has not cleared yet would clear under a page built now: it shows the pages.
      if (turn === turns) show(kit, showPages)
    }
    if (kit.errors.length > 0) throw failure(kit)
    failed = false
    if (turn > lost) _loadWhenBack(false)
  } finally {
    kit.end(failed)
    // The next test is not the one that left something behind. A page that has not started yet shows nothing of the
    // user: it starts, and what is still on the disk is not read (`_claimUserData`).
    if (failed && (scope === 'test' || beforeStart)) _resetState().joins = undefined
    else if (failed && isClient) {
      lost = Math.max(lost, turn)
      if (caller === 'app') _loadAgain()
    }
    // Nor is it in a document that a sign-out loaded, or that is on its way out.
    if (scope === 'test') _isUsed()
    if (--running === 0) whenShown.length = 0
  }
  if (process.env.NODE_ENV !== 'production') {
    kit.answering = true
    void nextTask().then(() => (kit.answering = false))
  }
}

/** Build the pages again, then run what waits for them. When something on them calls `resetScope`, the rest is left to that call. */
function show(kit: ResetKit, showPages: () => void): void {
  const turn = turns
  isShowing = true
  showPages()
  while (turn === turns && whenShown.length > 0) kit.attempt(whenShown.shift()!)
  isShowing = false
  inRow = turn === turns ? 0 : inRow + 1
  forgive(kit)
}

/** `fn`, to be called twice. Only its first error is thrown: what is broken in the document then is broken the second time as well. */
function tryAgain(fn: () => void): () => void {
  let hasFailed = false

  return () => {
    try {
      fn()
    } catch (err) {
      if (hasFailed) return
      hasFailed = true
      throw err
    }
  }
}

/** In a document that was just loaded because of a reset nothing more can be done about errors than what was done: they are reported, and the page works. */
function forgive(kit: ResetKit): void {
  if (kit.scope === 'user' && _isLoadedAgain()) for (const err of kit.errors.splice(0)) report(err)
  if (kit.errors.length === 0 || kit.scope === 'test') _b.e = false
}

/** A handler of the app that throws takes no page away, and no error after this one. */
function report(err: unknown): void {
  try {
    _errorHandler(err)
  } catch (thrown) {
    _defaultErrorHandler(thrown)
  }
}

/** Take the pages off and clear everything. What it returns shows them again. */
async function clearEverything(kit: ResetKit, request: Map<unknown, unknown> | undefined, options: ResetOptions): Promise<() => void> {
  const { scope, beforeStart } = kit
  const databases: Promise<void>[] = []
  const state = _resetState()
  // Before the pages leave: what a component registered goes with it.
  const { own = [] } = state
  let showPages = (): void => {}
  // On a server no page is on screen: the one of this request is being made, for the visitor who asked for it.
  const left = isClient ? kit.settle(() => (showPages = runKind(kit, own, 'page'))) : undefined
  const forgetState = tryAgain(forgetServerState)
  const forget = (): void => {
    if (isClient && scope === 'user' && !beforeStart) kit.attempt(forgetState)
    // The next test has a document of its own.
    if (scope === 'test') state.stale = undefined
  }
  // At once, so a client that starts from here on finds nothing, and again at the end: a page may still be streaming.
  forget()
  // Inside an update they leave when it ends, and their unmount hooks (a draft that is saved) run before the rest.
  if (left) await left

  const endWork = (): void => {
    const signals = signalsOf(request)
    const abort = signals.get(ABORT)
    signals.delete(ABORT)
    kit.attempt(() => abort?.abort(kit.reason))
    for (const flight of takeFlights(request)) kit.attempt(() => flight.abort(kit.reason))
  }
  const clearWork = runUntracked(() => {
    endWork()

    return runKind(kit, own, 'work')
  })
  await nextTask()

  runUntracked(() => {
    endWork()
    void kit.settle(() => {
      clearWork()
      if (isClient && !beforeStart) state.starts = (state.starts ?? 0) + 1
      for (const holder of [...state]) kit.attempt(() => holder(kit))
      for (const entry of own) if (!entry[2]) kit.attempt(() => run(entry, kit))
      for (const fn of kit.last) kit.attempt(fn)
      // From here on what was made for this user writes nowhere (`_forUser`).
      if (isClient && !beforeStart) state.users = (state.users ?? 0) + 1
    })
  })
  forget()
  if (isClient) {
    clearDisk(kit, databases)
    // Last, when nothing is left for the page another tab loads now. Before the start it is the server that signed somebody out.
    if (scope === 'user' && options.tabs !== false && (beforeStart || !_isNobodys())) {
      // Without users nothing on the page knows that the user left (`_forUser`): unless it goes on, it must not store anything until it is gone.
      kit.attempt(() => stampDisk((globalThis as WithUsers).__PYREON_USERS__ !== false || beforeStart))
    }
  }

  if (!(await settledIn(SETTLE_MS, kit.pending))) {
    kit.errors.push(
      new Error(
        '[Pyreon] A reset was still running after 5 s, and was not waited for any longer. One that awaits a navigation waits for itself, ' +
          "because the router goes on when the reset is over: navigate after `await resetScope('user')` instead.",
      ),
    )
  }
  if (!(await settledIn(DATABASE_MS, databases))) saySlowDatabase()
  // Now that everything is cleared, also by the app (`user.set(null)`, before this call or in an async reset).
  if (isClient && scope === 'user') kit.askPage()

  return showPages
}

/** What `resetScope()` rejects with. The pages are still hidden: what a failed reset holds could be on them. */
function failure({ scope, beforeStart, errors, brokenParts }: ResetKit): AggregateError {
  const then = scope === 'test' ? ', and the next test may meet it' : isClient && !beforeStart ? ', so the page is loaded again' : ''
  const error = new AggregateError(
    errors,
    `[Pyreon] resetScope('${scope}'): ${errors.length} of the resets failed, every other one ran. What the failed ones hold may still be ` +
      `there${then}. Fix the errors listed in \`errors\`.`,
  )
  if (process.env.NODE_ENV !== 'production' && isClient) {
    const message =
      brokenParts === 0
        ? error.message
        : `${error.message} ${brokenParts} of them: something outside <UserScope> threw when it last ran. It goes on showing what it showed before, maybe the user, ` +
          'also when it broke long ago and has nothing to do with the sign-out. Repair it, or put it into <UserScope>.'
    // Loud, because the caller may have dropped the promise.
    // oxlint-disable-next-line no-console
    console.error(message, ...errors)
    if (scope === 'user') _keepWhatFailed([message, ...errors.map((err) => (err instanceof Error && err.stack) || String(err))].join('\n'))
  }

  return error
}

/**
 * The next task. What an abort wakes runs before it: rejections, and whatever
 * awaits them. Not a timer, which a test may have faked.
 */
function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof MessageChannel === 'undefined') return void setTimeout(resolve)
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close() // An open one keeps a Node process alive.
      resolve()
    }
    port2.postMessage(null)
  })
}

/**
 * A signal the next `resetScope()` aborts. Pass it to a request the app makes
 * itself, so its answer cannot arrive after the user signed out
 * (`@pyreon/http` and `@pyreon/query` do this for theirs).
 *
 * @example
 * const res = await fetch('/api/profile', { signal: resetSignal() })
 */
export function resetSignal(): AbortSignal {
  const signals = signalsOf(_requestMap())
  const abort = signals.get(ABORT) ?? new AbortController()
  signals.set(ABORT, abort)

  return abort.signal
}

/** Clears one holder of state. A promise is waited for (at most 5 s). */
export type ResetFn = (scope: ResetScope) => void | Promise<void>

export interface RegisterResetOptions {
  /**
   * Which call runs it. Default `'user'`: every `resetScope()`. `'test'`: only
   * `resetScope('test')`, for state only a test has to put back.
   */
  scope?: ResetScope | undefined
}

/**
 * Say how to clear something of the app's own that belongs to the signed-in
 * user: `resetScope('user')` runs it at sign-out, `resetScope('test')` between
 * tests. Returns the function that unregisters it.
 *
 * Every Pyreon package that holds state does this itself. An app needs it for
 * its own module-level state only.
 *
 * On a server, a registration belongs to the request it was made in; one made
 * outside a request never runs for a request.
 *
 * @example
 * const recent = signal<Doc[]>([])
 * registerReset(() => recent.set([]))
 *
 * // In a component: for as long as it is mounted.
 * onMount(() => registerReset(() => map.clear()))
 */
export function registerReset(fn: ResetFn, options: RegisterResetOptions = {}): () => void {
  const state = _resetState()
  const entry: OwnHolder = [
    { deref: () => fn },
    (kit) => (options.scope !== 'test' || kit.scope === 'test' ? fn(kit.scope) : undefined),
  ]
  state.own = [...(state.own ?? []), entry]

  return () => void (state.own = state.own?.filter((other) => other !== entry))
}

/** Calls the holder of an instance, unless nobody uses the instance any more. */
function run([ref, holder]: OwnHolder, kit: ResetKit): unknown {
  const owner = ref.deref()

  return owner && (holder as Holder<unknown>)(kit, owner)
}

/**
 * What the running server request keeps for a reset, `undefined` outside one
 * (a browser). Only a FUNCTION is the resolver: markup with that `id` makes
 * the global an element (named access on Window).
 */
function _requestMap(): Map<unknown, unknown> | undefined {
  const resolve: unknown = (globalThis as { __PYREON_REQUEST_REGISTRY__?: unknown }).__PYREON_REQUEST_REGISTRY__

  return typeof resolve === 'function' ? (resolve as (name: string) => Map<unknown, unknown> | undefined)('reset') : undefined
}

const ABORT = 'abort'
const pageSignals = /* @__PURE__ */ new Map<unknown, AbortController>()

/** Where the controller of `resetSignal()` is: the page's own, or the request's. */
const signalsOf = (request: Map<unknown, unknown> | undefined): Map<unknown, AbortController> =>
  (request as Map<unknown, AbortController> | undefined) ?? pageSignals

/**
 * The http requests and streams in flight: a set per page, or per server
 * request, under this key. `@pyreon/http` depends on nothing, so it does not
 * register: it makes a new set when there is none.
 */
function takeFlights(request: Map<unknown, unknown> | undefined): Iterable<{ abort(reason: unknown): void }> {
  const key = Symbol.for('pyreon/in-flight')
  const g = globalThis as { [key: symbol]: Set<never> | undefined }
  const flights = request === undefined ? g[key] : (request.get(key) as Set<never> | undefined)
  if (request === undefined) g[key] = undefined
  else request.delete(key)

  return flights ?? []
}

/**
 * Runs the holders of one kind. The result runs what they returned; a part of
 * the page only if it is still registered. A part that joins the page before
 * that is taken off as well: what it shows may not be cleared yet.
 */
function runKind(kit: ResetKit, own: readonly OwnHolder[], kind: HolderKind): () => void {
  const state = _resetState()
  const then = new Map<OwnHolder, unknown>()
  const hold = (entry: OwnHolder): void => {
    if (entry[2] === kind) runUntracked(() => kit.attempt(() => void then.set(entry, run(entry, kit))))
  }
  own.forEach(hold)
  if (kind === 'page') state.joins = hold

  return () => {
    const { own: left = [] } = state
    const turn = turns
    if (kind === 'page') state.joins = undefined
    for (const [entry, fn] of then) {
      // A part that was just built called `resetScope`: that call clears first, and shows the others.
      if (kind === 'page' && turn !== turns) return
      if (typeof fn === 'function' && (kind === 'work' || left.includes(entry))) kit.attempt(fn as () => void)
    }
  }
}

/** Whether all of `work` settled in time. */
async function settledIn(ms: number, work: Promise<unknown>[]): Promise<boolean> {
  if (work.length === 0) return true
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<boolean>((resolve) => {
    timer = setTimeout(resolve, ms, false)
  })
  try {
    return await Promise.race([Promise.all(work).then(() => true), late])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * On a page of islands no app takes the page off. An island that still waits
 * (to be seen, for its code) would start with the props the server wrote for
 * the user who leaves, so it goes, and its element with it: the props are on
 * it. An island that runs stays, and so does one an app rendered
 * (`data-island-owned`): that app says what belongs to the user (`<UserScope>`).
 * A server island asks for nothing any more, and what is on its way is not
 * written into it. A part that was streamed can still be in its `<template>`.
 *
 * It is here and not in `@pyreon/server`, which looks at both marks anyway: a
 * page of islands that signs nobody out carries nothing for this.
 */
function endIslands(root: ParentNode, serverIslands: string): void {
  for (const { content } of root.querySelectorAll<Element & { content?: ParentNode }>('template')) {
    // One in an `<svg>` has none: what it holds is part of the page already.
    if (content) endIslands(content, serverIslands)
  }
  for (const island of root.querySelectorAll('pyreon-island[data-props]:not([data-island-hydrated],[data-island-owned])')) {
    // Whoever holds the element gives up: this says that its island has started.
    island.setAttribute('data-island-hydrated', '')
    island.remove()
  }
  for (const island of root.querySelectorAll(serverIslands)) island.setAttribute(ASKED, '')
}

/** On a server island that has asked for its fragment; empty when it is not wanted any more. */
const ASKED = 'data-pyreon-si'

/**
 * The parts of a document that is still arriving were written for that user as
 * well, so their islands end as they come in. Not those of the next user's
 * page, which may be shown by then: a server island an app renders has asked.
 */
function endLaterIslands(): void {
  if (document.readyState !== 'loading') return
  const later = new MutationObserver(() => endIslands(document, `pyreon-server-island:not([${ASKED}])`))
  later.observe(document, { childList: true, subtree: true })
  const arrived = (): void => {
    later.disconnect()
    document.removeEventListener('DOMContentLoaded', arrived)
  }
  document.addEventListener('DOMContentLoaded', arrived)
}

/**
 * The state the server wrote into this document: the inline scripts that still
 * hold it, the globals they set, the props of islands that wait, and whatever
 * a page that is still streaming pushes from now on.
 */
function forgetServerState(): void {
  const state = _resetState()
  if (!state.stale) endLaterIslands()
  state.stale = true
  _sealTransfer()
  const g = globalThis as Record<string, unknown>
  for (const name of ['__PYREON_LOADER_DATA__', '__PYREON_STORE_STATE__']) delete g[name]
  for (const script of document.querySelectorAll('script:not([src])')) {
    if (script.textContent?.includes('.__PYREON_')) script.remove()
  }
  endIslands(document, 'pyreon-server-island')
}
