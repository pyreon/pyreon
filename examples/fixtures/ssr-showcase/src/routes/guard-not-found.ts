/**
 * Production-truth probe (ssr-node / isr-node e2e, #5102): a route guard that
 * throws `notFound()` on the server. The answer is a bare 404: nothing of the
 * app renders (no layout, no page, no loader data), never cached.
 */
import { h } from '@pyreon/core'
import { notFound, useLoaderData } from '@pyreon/router'

export const guard = () => notFound()

export const loader = () => ({ secret: 'GUARD_NF_DATA_SENTINEL_k5p9' })

export default function GuardNotFoundPage() {
  const data = useLoaderData<{ secret: string }>()
  return h('p', null, 'GUARD_NF_PAGE_SENTINEL_h3d7 ', () => data()?.secret ?? '')
}
