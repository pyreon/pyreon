/**
 * The page writer of the server-to-browser state channel
 * (`@pyreon/reactivity/internal`'s transfer protocol): one inline script with
 * whatever the active request's producers have to send at this point.
 *
 * `renderPage` writes it once, after the render. The stream branch writes it
 * at every point `renderToStream` lets it write (`interleave`: after the shell,
 * after each Suspense swap, at the end), each time with only what changed.
 *
 * The values go through `stringifyLoaderDataForScript`, the serializer for
 * loader data: `</script>`, `<!--`, U+2028/9 and `__proto__` keys are neutral.
 */
import { stringifyLoaderDataForScript } from '@pyreon/router'
import { _collectTransfer, _hasTransfer, TRANSFER_GLOBAL } from '@pyreon/reactivity/internal'

// Named access on Window can make the global an element (markup with that
// id): only an array is the queue.
const QUEUE = `(self.${TRANSFER_GLOBAL}=Array.isArray(self.${TRANSFER_GLOBAL})?self.${TRANSFER_GLOBAL}:[])`
// A streamed script lands inside the app container: it removes itself so
// hydration never meets it (as the streamed head's scripts do), without
// declaring a global.
const SELF_REMOVE = ';document.currentScript&&document.currentScript.remove()'

/**
 * Whether the page's route chain was approved — the condition under which
 * `serializeLoaderData` writes loader data, and the one under which the
 * transfer is written: a chain a guard refused rendered nothing of the page,
 * so what its guards and middleware wrote is never sent.
 */
export function routeChainApproved(router: object): boolean {
  return (router as { _initialGate?: () => boolean })._initialGate?.() !== true
}

/** The store bridge an `@pyreon/store` from before the transfer channel registers. */
interface LegacyStoreBridge {
  __PYREON_DEHYDRATE_STORES__?: unknown
}

/**
 * A writer for one page: each call returns the transfer script for the
 * active request at that point, or `''` when nothing is new. Call it inside
 * the request's render context, once for a string render, at every
 * interleave point of a stream.
 *
 * An entry that cannot be serialized is reported and left out; the others
 * are written. A producer hears that its value was `sent` only once its
 * entry is in the script, so a value that could not be written is offered
 * again at the next point.
 *
 * Mixed versions: when the request has no `store` producer but an
 * `@pyreon/store` from before the channel left its bridge
 * (`__PYREON_DEHYDRATE_STORES__`), its state is written the old way
 * (`window.__PYREON_STORE_STATE__`, the whole snapshot, again whenever it
 * changed), which that version's client reads.
 *
 * @param nonceAttr ` nonce="…"` (already sanitized) or `''`
 * @param streamed the scripts are written into the streamed app markup
 */
export function createTransferWriter(nonceAttr: string, streamed: boolean): () => string {
  let legacy = ''

  return () => {
    const entries = _collectTransfer()
    const statements: string[] = []
    const values: string[] = []
    for (const entry of entries) {
      try {
        values.push(stringifyLoaderDataForScript({ k: entry.k, v: entry.v }))
        entry.sent()
      } catch (err) {
        console.error(`[Pyreon] The "${entry.k}" state is not JSON-serializable and was left out of the page:`, err)
      }
    }
    if (values.length > 0) statements.push(`${QUEUE}.push(${values.join(',')})`)
    const bridge = (globalThis as LegacyStoreBridge).__PYREON_DEHYDRATE_STORES__
    if (!_hasTransfer('store') && typeof bridge === 'function') {
      try {
        const state: unknown = bridge()
        const json = state && typeof state === 'object' && Object.keys(state).length > 0 ? stringifyLoaderDataForScript(state) : ''
        if (json !== '' && json !== legacy) {
          legacy = json
          statements.push(`window.__PYREON_STORE_STATE__=${json}`)
        }
      } catch (err) {
        console.error('[Pyreon] The store state could not be serialized and was left out of the page:', err)
      }
    }
    if (statements.length === 0) return ''

    return `<script${nonceAttr}>${statements.join(';')}${streamed ? SELF_REMOVE : ''}</script>`
  }
}
