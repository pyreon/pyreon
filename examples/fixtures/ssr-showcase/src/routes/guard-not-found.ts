/**
 * Production-truth probe (ssr-node / isr-node e2e, #5102, #5114): a route
 * guard that throws `notFound()`. The answer is the app's not-found page
 * (`_404`) inside the root layout, status 404: nothing of this page renders
 * and its loader never runs. A client navigation loads the document, so the
 * browser shows the page the server rendered.
 */
import { h } from '@pyreon/core'
import { notFound, useLoaderData } from '@pyreon/router'

export const guard = () => notFound()

export const loader = () => ({ secret: 'GUARD_NF_DATA_SENTINEL_k5p9' })

export default function GuardNotFoundPage() {
  const data = useLoaderData<{ secret: string }>()
  return h('p', null, 'GUARD_NF_PAGE_SENTINEL_h3d7 ', () => data()?.secret ?? '')
}
