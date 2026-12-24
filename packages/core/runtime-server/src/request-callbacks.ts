/**
 * A callback never runs in another request: it runs in the one that created it;
 * if there is none, or it has ended, it runs in no request.
 *
 * A signal that outlives a request calls the effects and listeners of every
 * visitor who reads it, and it calls them where it is written: in the async
 * context of whoever writes. So `@pyreon/reactivity` passes each callback
 * through the binder below when it is created (see `_bound` there).
 *
 * - The whole run is in the request of the callback: clean-ups, the function,
 *   the report of an error, `onUpdate`. The frames of `provide()` are gone by
 *   then, so `useContext()` in it gives the default.
 * - An error is thrown at whatever called the callback when it was created
 *   outside every request (so a listener of startup can refuse an action) or
 *   belongs to the same visitor: an action or `patch()` throws it, and a signal
 *   reports it at the end of the update, as in a browser. Else it is reported
 *   where the callback runs.
 * - Only our own stores change: the renderer's, and the request of
 *   `@pyreon/http`. An `AsyncLocalStorage` of the application is the writer's: a
 *   runtime may refuse to enter the whole async context of another request
 *   (Cloudflare does).
 * - A callback holds only its {@link CallbackHome}, which has nothing left once
 *   the request has ended.
 */
import { _errorHandler, type CallbackBinder } from '@pyreon/reactivity/internal'

/** What the callbacks of one request hold of it. */
export interface CallbackHome<Req = unknown> {
  /** `undefined` once the request has ended. */
  req: Req | undefined
  /** The styler bag its rules go to. */
  bag: Record<string, unknown> | undefined
  /** The request `@pyreon/http` has for it (`runWithRequest`). */
  http: unknown
  /** What the requests opened for one visitor share: a handler and the page it renders. */
  visitor: object | undefined
}

/** The request has ended: from now on its callbacks run in no request. */
export function endCallbackHome(home: CallbackHome): void {
  home.req = undefined
  home.bag = undefined
  home.http = undefined
  home.visitor = undefined
}

/** How the renderer knows its requests. */
export interface CallbackHost<Req> {
  current(): CallbackHome<Req> | undefined
  /** Run `fn` in the request of `home`: in none without a home, or when it has ended. */
  enter(home: CallbackHome<Req> | undefined, fn: () => void): void
}

export function callbackBinder<Req>(host: CallbackHost<Req>): CallbackBinder {
  type Home = CallbackHome<Req> | undefined
  /** On what `bind` returns. */
  interface Bound {
    home?: Home
  }
  /**
   * What the sources call for a listener of the application, and the homes it was
   * given in. One function stays one listener, however often it is given.
   */
  const listeners = new WeakMap<object, { run: unknown; homes: Home[] }>()
  const hasEnded = (home: Home): boolean => home !== undefined && home.req === undefined
  /** For a listener that more than one open request has given, and the writer is none of them. */
  const nowhere: CallbackHome<Req> = { req: undefined, bag: undefined, http: undefined, visitor: undefined }

  /** Where a listener runs that was given in each of `open`. */
  function homeFor(writer: Home, open: Home[]): Home {
    if (open.includes(writer)) return writer
    // Given outside every request too: for everybody else it is that listener.
    if (open.includes(undefined)) return undefined

    return open.length === 1 ? open[0] : nowhere
  }

  function call<A extends unknown[]>(home: Home, fn: (...args: A) => void, args: A): void {
    const writer = host.current()
    if (writer === home && !hasEnded(home)) return fn(...args)
    const run = (): void => fn(...args)
    if (home === undefined || (home.visitor !== undefined && home.visitor === writer?.visitor)) return host.enter(home, run)
    try {
      host.enter(home, run)
    } catch (err) {
      try {
        host.enter(home, () => _errorHandler(err))
      } catch (thrown) {
        console.error('[Pyreon SSR] An error handler threw:', thrown)
      }
    }
  }

  return {
    bind(fn) {
      const home = host.current()
      const run = (...args: Parameters<typeof fn>): void => call(home, fn, args)
      ;(run as Bound).home = home

      return run
    },
    listen<A extends unknown[]>(fn: (...args: A) => void): (...args: A) => void {
      const home = host.current()
      const known = listeners.get(fn)
      if (known !== undefined) {
        if (!known.homes.includes(home)) known.homes = [...known.homes.filter((other) => !hasEnded(other)), home]

        return known.run as (...args: A) => void
      }
      const listener = {
        homes: [home],
        run(...args: A): void {
          call(homeFor(host.current(), listener.homes.filter((other) => !hasEnded(other))), fn, args)
        },
      }
      listeners.set(fn, listener)

      return listener.run
    },
    leave(fn) {
      listeners.set(fn, { run: fn, homes: [] })
    },
    within(bound, fn) {
      // An effect created before this module was loaded is bound to nothing.
      if ('home' in bound) call((bound as Bound).home, fn, [])
      else fn()
    },
  }
}
