/**
 * Production-truth probe (ssr-node / isr-node e2e, #5114): a page guard that
 * throws `notFound()` only in the browser. A client navigation here renders
 * the app's not-found page in place (the browser's guard decides, no
 * document load); the server renders the real page for a direct load.
 */
import { h } from '@pyreon/core'
import { isServer } from '@pyreon/reactivity'
import { notFound } from '@pyreon/router'

export const guard = () => (isServer ? true : notFound())

export default function GuardNotFoundClientPage() {
  return h('p', { 'data-testid': 'guard-nf-client-page' }, 'GUARD_NF_CLIENT_ONLY_PAGE_q8w2')
}
