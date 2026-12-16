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
import { _collectTransfer, TRANSFER_GLOBAL } from '@pyreon/reactivity/internal'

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

/**
 * The transfer script for the active request, or `''` when no producer has
 * anything to send. Call inside the request's render context.
 *
 * @param nonceAttr ` nonce="…"` (already sanitized) or `''`
 * @param streamed the script is written into the streamed app markup
 */
export function transferScript(nonceAttr: string, streamed: boolean): string {
  const entries = _collectTransfer()
  if (entries.length === 0) return ''
  const values: string[] = []
  for (const entry of entries) {
    try {
      values.push(stringifyLoaderDataForScript({ k: entry.k, v: entry.v }))
    } catch (err) {
      console.error(`[Pyreon] The "${entry.k}" state is not JSON-serializable and was left out of the page:`, err)
    }
  }
  if (values.length === 0) return ''

  return `<script${nonceAttr}>${QUEUE}.push(${values.join(',')})${streamed ? SELF_REMOVE : ''}</script>`
}
