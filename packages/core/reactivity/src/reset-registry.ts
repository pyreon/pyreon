/**
 * What every package that holds state of the signed-in user carries, so that
 * `resetScope()` (./reset) can clear it: one registration, nothing else. How a
 * holder is cleared is not here: it is handed a {@link ResetKit}, which ships
 * with `resetScope`, so an app that never signs anybody out does not pay for
 * it.
 */
import { isClient } from './environment'
import type { Clearable, ResetKit } from './reset-kit'

/**
 * A build may say that the app has no users: `false` when
 * `@pyreon/vite-plugin` found nothing that signs one out (its `users-flag.ts`,
 * which also checks the finished files). Then nothing registers here. A
 * `resetScope()` that is called all the same is one that failed: it clears what
 * it knows, and the page is loaded again. Not defined anywhere else, which means
 * yes. Read it as `(globalThis as WithUsers).__PYREON_USERS__`, in place: a
 * bundler folds it only there.
 */
export interface WithUsers {
  readonly __PYREON_USERS__?: boolean
}

/** Says what to clear by calling the kit. Runs inside a batch; a promise is waited for. */
export type Holder<T = void> = (kit: ResetKit, owner: T) => unknown

/**
 * `'page'`: a part of the page. It leaves first, and what its holder returns
 * builds it again when all is over. `'work'`: ends work in flight. It runs when
 * the pages have left, and what it returns runs one task later, with the
 * others: what the ended work has woken (a rollback, a `catch`) ran before.
 */
export type HolderKind = 'page' | 'work'

/** One holder of a page or of a server request, with the owner it lives as long as. */
export type OwnHolder = readonly [owner: { deref(): unknown }, holder: Holder<never>, kind?: HolderKind | undefined]

/** The holders of the packages' modules. They last as long as the page or the server, and look up the state of the running request. */
export interface ResetState extends Array<Holder> {
  /** Of the instances. On a server each request has a list of its own (`@pyreon/runtime-server` installs it). */
  own?: readonly OwnHolder[] | undefined
  /** The last sign-out in this browser as this page knows it (./reset-disk). */
  stamp?: string | undefined
  /** Whether this page follows a sign-out in another tab (./reset-tabs). */
  follows?: boolean | undefined
  /** When this document had loaded, if the one before loaded it because of a sign-out (./reset-tabs). */
  startedOver?: number | undefined
  /** When this document asked for the next one because of a sign-out, until somebody uses it all the same (./reset-tabs). */
  leaves?: number | undefined
  /** Why a reset cannot clear this page: its build left out what that needs (./reset-tabs). */
  'pyreon:no-users'?: string | undefined
  /** Set while a reset runs, and after one that failed: what joins the page then is not shown, and comes when the page does. */
  joins?: ((entry: OwnHolder) => void) | undefined
  /** While a reset runs in a browser: the end of all that run now, failed or not. What starts meanwhile and must not be cleared with the rest waits for it. */
  over?: Promise<unknown> | undefined
  /** The server made this document for a user who has signed out since: a client that starts now does not take it over. */
  stale?: boolean | undefined
  /** How many users this page has cleared. Not counted on a server. */
  users?: number | undefined
  /** How often this page has started again, counted just before the resets run: what they write belongs to the new start (./linked). Not counted on a server. */
  starts?: number | undefined
  /** Development: says that something of a user who left was written to. */
  warnLate?: (() => void) | undefined
}

/** @internal The one state. On `globalThis`, so two copies of this module share it. */
export const _resetState = (): ResetState =>
  ((globalThis as { [key: symbol]: ResetState | undefined })[Symbol.for('pyreon/reset')] ??= [])

/** @internal Register a package's module-level holder. Call it at the top level of a module only: nothing unregisters it. */
export const _holds = (holder: Holder): void => {
  if ((globalThis as WithUsers).__PYREON_USERS__ !== false) _resetState().push(holder)
}

/**
 * @internal Make a piece of module-level state that a reset clears (with its
 * `clear()`, or as `holder` says). One expression, so a bundler drops state
 * nobody uses: write `/* @__PURE__ *\/` before the call.
 */
export function _held<T extends Clearable>(state: T): T
export function _held<T>(state: T, holder: (kit: ResetKit, state: T) => unknown): T
export function _held<T>(state: T, holder = (kit: ResetKit, held: T): unknown => kit.clear(held as Clearable)): T {
  _holds((kit) => holder(kit, state))

  return state
}

/**
 * @internal Register an instance nobody closes (a router, a query cache).
 * `owner` is held weakly, and `holder` must not close over it: it gets it. It
 * must be what every part of the instance closes over, not the object handed
 * out: that one is gone as soon as an app keeps only `const { user } = auth`.
 * Once per owner; entries whose owner is gone leave here, so instances made in
 * a loop do not pile up.
 */
export function _holdsInstance<T extends object>(owner: T, holder: Holder<T>, kind?: HolderKind): void {
  if ((globalThis as WithUsers).__PYREON_USERS__ === false) return
  const state = _resetState()
  // Some edge runtimes have no WeakRef; a request's list ends with the request.
  const ref = typeof WeakRef === 'undefined' ? { deref: () => owner } : new WeakRef(owner)
  const entry: OwnHolder = [ref, holder, kind]
  state.own = [...(state.own ?? []).filter(([other]) => (other.deref() ?? owner) !== owner), entry]
  state.joins?.(entry)
}

/**
 * @internal Register something with an end (a component's part of the page, an
 * uploader), until the returned function is called. For a page only: on a
 * server nothing is mounted, and nobody may ever call that function.
 */
export function _holdsUntil(holder: Holder, kind?: HolderKind): () => void {
  if (!isClient || (globalThis as WithUsers).__PYREON_USERS__ === false) return () => {}
  const state = _resetState()
  const entry: OwnHolder = [{ deref: () => holder }, holder, kind]
  state.own = [...(state.own ?? []), entry]
  state.joins?.(entry)

  return () => void (state.own = state.own?.filter((other) => other !== entry))
}

/**
 * @internal For a handle that writes for one user (a storage signal, a
 * database): call it when the handle is made; what it returns says whether
 * that user signed out since. Then the handle writes nowhere: its value would
 * be the next user's. A registry cannot tell, because the page, and with it
 * the handle, leaves before a reset looks at it. So a handle that writes later
 * asks again then, `quiet`: that is not a mistake to hint at.
 */
export function _forUser(): (quiet?: true) => boolean {
  if ((globalThis as WithUsers).__PYREON_USERS__ === false) return () => false
  const state = _resetState()
  const { users } = state

  return (quiet) => {
    const left = state.users !== users
    if (process.env.NODE_ENV !== 'production' && left && !quiet) state.warnLate?.()

    return left
  }
}
