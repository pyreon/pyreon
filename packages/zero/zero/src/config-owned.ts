/**
 * Internal: `zero({ security })` and `zero({ compression })` own what the
 * `securityHeaders()` and `compressionMiddleware()` middleware do. The pipeline
 * marks each request it handles; the middleware, wherever it is listed (the
 * app's list, a route's `middleware` export, inside `compose()`), sees the mark
 * when it runs.
 *
 * Checked per request, not when the server is created: a list does not show
 * what a composed middleware contains, and in `zero dev` an error thrown by a
 * request reaches the overlay, while one thrown by the entry module only
 * disables the entry's middleware.
 */
export type ConfigOwnedKey = 'security' | 'compression'

/** On `globalThis`: a server bundle can hold two copies of zero's modules. */
function owned(key: ConfigOwnedKey): WeakSet<Request> {
  const g = globalThis as unknown as Record<symbol, WeakSet<Request> | undefined>

  return (g[Symbol.for(`pyreon.zero.configOwned.${key}`)] ??= new WeakSet())
}

/** @internal The config key `key` handles `req`. */
export function _markConfigOwned(req: Request, key: ConfigOwnedKey): void {
  owned(key).add(req)
}

/** @internal Whether the config key still handles `req` ({@link _takeOver} ends it). */
export function _isConfigOwned(req: Request, key: ConfigOwnedKey): boolean {
  return owned(key).has(req)
}

/**
 * @internal A middleware `factory` made does the job of config key `key` for
 * `req`. When the config already does it, that is an error naming the key in
 * development: two owners would hide which options apply. In production the
 * middleware takes the request over, so options that protect something (a
 * compression `filter`) keep working in an app that was not changed yet.
 */
export function _takeOver(req: Request, key: ConfigOwnedKey, factory: string): void {
  if (!_isConfigOwned(req, key)) return
  if (process.env.NODE_ENV !== 'production') {
    throw new Error(
      `[Pyreon] ${factory} is in a middleware list, but zero already does this for every answer: \`${key}\` in the ` +
        `zero config owns it. Remove the middleware and put its options in \`${key}: { … }\`, or set \`${key}: false\` ` +
        'to keep wiring it yourself. `pyreon upgrade` makes this change (codemod zero-security-defaults).',
    )
  }
  owned(key).delete(req)
}
