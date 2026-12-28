import { instanceMeta } from './registry'
import type { ActionCall, InstanceMeta, MiddlewareFn } from './types'

// ─── Action runner ────────────────────────────────────────────────────────────

/**
 * Run an action through the middleware chain registered on `meta`.
 * Each middleware receives the call descriptor and a `next` function.
 * If no middlewares, the action runs directly.
 *
 * **Sync + async actions are both supported.** If the underlying action
 * function returns a `Promise`, that promise propagates verbatim through
 * the middleware chain to the caller — `await u.fetchPosts()` works
 * end-to-end. Signal writes inside the async body fire reactively at each
 * `await` checkpoint (Pyreon signals are sync writes); patch listeners
 * see each write as it happens.
 *
 * **Middleware that wants to observe async completion** must explicitly
 * await `next(call)` — the dispatcher does NOT await internally because
 * middleware that doesn't care (e.g. logging the call name on entry)
 * should stay sync. Pattern:
 *
 * ```ts
 * addMiddleware(instance, async (call, next) => {
 *   const start = Date.now()
 *   try {
 *     const result = await next(call)        // observe completion
 *     console.log(`${call.name} ok in ${Date.now() - start}ms`)
 *     return result
 *   } catch (err) {
 *     console.error(`${call.name} threw`, err)
 *     throw err
 *   }
 * })
 * ```
 */
export function runAction(
  meta: InstanceMeta,
  name: string,
  fn: (...fnArgs: unknown[]) => unknown,
  args: unknown[],
): unknown {
  // Guard: an action invoked on a destroyed instance is almost always a bug
  // (a stale handler firing after teardown). Dev-warn + no-op. Tree-shaken in prod.
  if (!meta.alive) {
    /* v8 ignore start -- dev-only warning; the production branch is tree-shaken and never taken under test */
    if (process.env.NODE_ENV !== 'production') {
      console.warn(
        `[Pyreon] state-tree: action "${name}" called on a destroyed model instance — ignored. ` +
          'Stop calling actions after destroy(instance).',
      )
    }
    /* v8 ignore stop */
    return undefined
  }

  // The chain of this call. `addMiddleware` and its unsubscribe function replace
  // the list instead of changing it, so a middleware that removes itself while
  // it runs does not move the others, and none of them is skipped. One that is
  // added while the call runs starts with the next call.
  const chain = meta.middlewares

  // Zero-middleware fast path (the overwhelmingly common case — middleware is
  // opt-in). Without it, every action call allocated the `call` object literal,
  // the `` `/${name}` `` path string (read only by middleware), and the
  // `dispatch` closure, only to fall straight through to `fn(...args)`. Mirrors
  // `@pyreon/store`'s `wrapAction`, which already skips its ActionContext
  // allocation when there are no listeners.
  if (chain.length === 0) return fn(...args)

  const call: ActionCall = { name, args, path: `/${name}` }

  const dispatch = (idx: number, c: ActionCall): unknown => {
    let i = idx
    // One that was removed since the call began (or by `destroy`) does not run.
    while (i < chain.length && !meta.middlewares.includes(chain[i]!)) i++
    const mw = chain[i]
    if (!mw) return fn(...c.args)

    return mw(c, (nextCall) => dispatch(i + 1, nextCall))
  }

  return dispatch(0, call)
}

// ─── addMiddleware ────────────────────────────────────────────────────────────

/**
 * Intercept every action call on `instance`.
 * Middlewares run in registration order — call `next(call)` to continue.
 *
 * Returns an unsubscribe function.
 *
 * @example
 * const unsub = addMiddleware(counter, (call, next) => {
 *   console.log(`> ${call.name}(${call.args})`)
 *   const result = next(call)
 *   console.log(`< ${call.name}`)
 *   return result
 * })
 */
export function addMiddleware(instance: object, middleware: MiddlewareFn): () => void {
  const meta = instanceMeta.get(instance)
  if (!meta) throw new Error('[Pyreon] state-tree addMiddleware: not a model instance')
  // Each registration has an identity of its own, so the unsubscribe function
  // removes this one, also when the same middleware is added twice. A missing
  // function (untyped code) passes the call on.
  const entry: MiddlewareFn = (call, next) => (middleware ? middleware(call, next) : next(call))
  meta.middlewares = [...meta.middlewares, entry]

  return () => {
    meta.middlewares = meta.middlewares.filter((mw) => mw !== entry)
  }
}

// ─── onAction ──────────────────────────────────────────────────────────────────

/**
 * Subscribe to every action call on `instance` — a read-only observer (logging,
 * analytics, devtools). The listener receives the {@link ActionCall} descriptor
 * (`name`, `args`, `path`) BEFORE the action runs; it cannot block or alter the
 * call (use `addMiddleware` for interception). Returns an unsubscribe function.
 *
 * Sugar over `addMiddleware` — a middleware that observes then unconditionally
 * proceeds.
 *
 * @example
 * const unsub = onAction(store, (call) => analytics.track(call.name, call.args))
 */
export function onAction(instance: object, listener: (call: ActionCall) => void): () => void {
  return addMiddleware(instance, (call, next) => {
    listener(call)
    return next(call)
  })
}
