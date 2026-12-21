/**
 * Production-truth probe (ssr-node / isr-node e2e, #5114): a page guard that
 * throws `notFound()` only in the browser. A client navigation here loads the
 * document (a server-rendered app's guard `notFound()` page is the server's
 * to render); the server's guard lets it through, so the server renders the
 * real page and the hydrating browser keeps it (the server's answer wins)
 * without navigating again.
 */
import { h } from '@pyreon/core'
import { isServer } from '@pyreon/reactivity'
import { notFound } from '@pyreon/router'

export const guard = () => (isServer ? true : notFound())

export default function GuardNotFoundClientPage() {
  return h('p', { 'data-testid': 'guard-nf-client-page' }, 'GUARD_NF_CLIENT_ONLY_PAGE_q8w2')
}
