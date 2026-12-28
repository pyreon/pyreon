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

/** Does `value` under `key` carry visitor data (see `provideRequestLocals`)? */
export function carriesVisitorData(key: PropertyKey, value: unknown): boolean {
  if (value === undefined || value === null) return false
  if (!_frameworkLocals.has(key)) return true
  const predicate = _frameworkLocals.get(key)

  return predicate !== null && predicate !== undefined && predicate(value)
}
