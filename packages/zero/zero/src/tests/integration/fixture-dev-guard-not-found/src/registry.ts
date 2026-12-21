/**
 * A request-scoped store entry, written straight into the request's registry
 * (as `@pyreon/store` does), so the page's transfer carries it.
 */
const SSR = Symbol.for('pyreon.ssr')

export function put(id: string, state: Record<string, unknown>): void {
  const resolve = (globalThis as { __PYREON_REQUEST_REGISTRY__?: (n: string) => Map<string, unknown> | undefined })
    .__PYREON_REQUEST_REGISTRY__
  resolve?.('store')?.set(id, { state, [SSR]: true })
}
