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
 *   the report of an error, `onUpdate`. Of the renders of a request it is in the
 *   one that created it ({@link CallbackPlace}), never in another that is open
 *   too. Once that render has ended, the frames its components provided are
 *   gone: `useContext()` gives what the request provides, or the default.
 * - An error is thrown at whatever called the callback when it was created
 *   outside every request (so a listener of startup can refuse an action) or
 *   belongs to the same visitor: an action or `patch()` throws it, and a signal
 *   reports it at the end of the update, as in a browser. Else it is reported
 *   where the callback runs.
 * - Only our own stores change: the renderer's, and the request of
 *   `@pyreon/http`. An `AsyncLocalStorage` of the application is the writer's: a
 *   runtime may refuse to enter the whole async context of another request
 *   (Cloudflare does).
 * - A callback holds only its {@link CallbackPlace}, whose home has nothing left
 *   once the request has ended.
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
  /**
   * The view each render that joined the request has of it, with a context stack
   * of its own. Weak: one goes when no callback of that render is left.
   */
  views: WeakMap<CallbackPlace<Req>, Req> | undefined
}

/** Where a callback was created: in the code of a request, or in one of its renders (`views`). */
export interface CallbackPlace<Req = unknown> {
  readonly home: CallbackHome<Req>
}

/** The request has ended: from now on its callbacks run in no request. */
export function endCallbackHome(home: CallbackHome): void {
  home.req = undefined
  home.bag = undefined
  home.http = undefined
  home.visitor = undefined
  home.views = undefined
}

/** How the renderer knows its requests. */
export interface CallbackHost<Req> {
  current(): CallbackPlace<Req> | undefined
  /** Run `fn` in `place`: in no request without one, or when its request has ended. */
  enter(place: CallbackPlace<Req> | undefined, fn: () => void): void
}

export function callbackBinder<Req>(host: CallbackHost<Req>): CallbackBinder {
  type Place = CallbackPlace<Req> | undefined
  /** On what `bind` returns. */
  interface Bound {
    place?: Place
  }
  /**
   * What the sources call for a listener of the application, and where it was
   * given: one place per request, the first. One function stays one listener,
   * however often it is given.
   */
  const listeners = new WeakMap<object, { run: unknown; places: Place[] }>()
  const hasEnded = (place: Place): boolean => place !== undefined && place.home.req === undefined
  /** For a listener that more than one open request has given, and the writer is none of them. */
  const nowhere: CallbackPlace<Req> = {
    home: { req: undefined, bag: undefined, http: undefined, visitor: undefined, views: undefined },
  }

  /** Where a listener runs that was given in each of `open`. */
  function placeFor(writer: Place, open: Place[]): Place {
    const own = open.find((place) => place?.home === writer?.home)
    // Given outside every request too: for everybody else it is that listener.
    if (own !== undefined || open.includes(undefined)) return own

    return open.length === 1 ? open[0] : nowhere
  }

  function call<A extends unknown[]>(place: Place, fn: (...args: A) => void, args: A): void {
    const writer = host.current()
    if (writer === place && !hasEnded(place)) return fn(...args)
    const run = (): void => fn(...args)
    const visitor = place?.home.visitor
    if (place === undefined || (visitor !== undefined && visitor === writer?.home.visitor)) return host.enter(place, run)
    try {
      host.enter(place, run)
    } catch (err) {
      try {
        host.enter(place, () => _errorHandler(err))
      } catch (thrown) {
        console.error('[Pyreon SSR] An error handler threw:', thrown)
      }
    }
  }

  return {
    bind(fn) {
      const place = host.current()
      const run = (...args: Parameters<typeof fn>): void => call(place, fn, args)
      ;(run as Bound).place = place

      return run
    },
    listen<A extends unknown[]>(fn: (...args: A) => void): (...args: A) => void {
      const place = host.current()
      const known = listeners.get(fn)
      if (known !== undefined) {
        if (!known.places.some((other) => other?.home === place?.home)) {
          known.places = [...known.places.filter((other) => !hasEnded(other)), place]
        }

        return known.run as (...args: A) => void
      }
      const listener = {
        places: [place],
        run(...args: A): void {
          call(placeFor(host.current(), listener.places.filter((other) => !hasEnded(other))), fn, args)
        },
      }
      listeners.set(fn, listener)

      return listener.run
    },
    leave(fn) {
      listeners.set(fn, { run: fn, places: [] })
    },
    within(bound, fn) {
      // An effect created before this module was loaded is bound to nothing.
      if ('place' in bound) call((bound as Bound).place, fn, [])
      else fn()
    },
  }
}
