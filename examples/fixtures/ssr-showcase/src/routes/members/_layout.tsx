/**
 * Redirecting folder gate for the ssr-node e2e (#5084): the shape of
 * `requireUser({ redirectTo })` without a session — a visitor without the
 * demo header is sent to `/about?next=<page>`. On a CLIENT navigation the gate
 * answers the page's data request; the router must land on `/about?next=…`
 * without a reload, with `next` naming the page (never `/_pyreon/data`).
 */
import { h } from '@pyreon/core'
import { RouterView } from '@pyreon/router'

export const middleware = (ctx: { url: URL; req: Request }) => {
  if (ctx.req.headers.get('x-demo-auth') === 'let-me-in') return undefined
  const target = new URL('/about', ctx.url)
  target.searchParams.set('next', ctx.url.pathname + ctx.url.search)
  return new Response(null, {
    status: 302,
    headers: { location: target.pathname + target.search, 'set-cookie': 'members_gate=seen; Path=/' },
  })
}

export function layout() {
  return h('section', { 'data-testid': 'members-layout' }, h(RouterView, null))
}
