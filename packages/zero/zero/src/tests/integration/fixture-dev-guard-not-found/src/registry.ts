/**
 * A request-scoped store entry, written straight into the request's registry,
 * and sent with the page (as `@pyreon/store` does).
 */
import { _provideTransfer, type TransferPart } from '@pyreon/reactivity/internal'

const SSR = Symbol.for('pyreon.ssr')

const stores = (): Map<string, unknown> | undefined =>
  (globalThis as { __PYREON_REQUEST_REGISTRY__?: (n: string) => Map<string, unknown> | undefined }).__PYREON_REQUEST_REGISTRY__?.('store')

_provideTransfer('store', () => stores() as Map<string, TransferPart> | undefined)

export function put(id: string, state: Record<string, unknown>): void {
  stores()?.set(id, { state, [SSR]: true })
}
