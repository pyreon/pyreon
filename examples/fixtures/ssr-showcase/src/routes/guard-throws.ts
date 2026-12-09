/**
 * Production-truth probe (ssr-node / isr-node e2e, #5102): a route guard that
 * THROWS on the server (an auth service that is down). The server must fail
 * closed: a 500 that carries neither this page's markup nor its server data,
 * on the page AND on the single-fetch data endpoint. It used to render the
 * page with its data and leave the decision to the client.
 */
import { h } from '@pyreon/core'
import { useLoaderData } from '@pyreon/router'

export const guard = () => {
  throw new Error('GUARD_PROBE_auth_service_down')
}

export default function GuardThrowsPage() {
  const data = useLoaderData<{ secret: string }>()
  return h(
    'div',
    { 'data-testid': 'guard-throws-page' },
    h('h1', null, 'GUARD_PAGE_SENTINEL_r8n3'),
    h('p', null, () => data()?.secret ?? 'none'),
  )
}
