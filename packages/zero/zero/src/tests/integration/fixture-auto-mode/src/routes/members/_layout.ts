import { h } from '@pyreon/core'
import { RouterView } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'

// Middleware for every page under members/, whichever file the page is in.
export const middleware: Middleware = (ctx) => {
  if (ctx.req.headers.get('x-member') !== 'yes') return new Response('members only', { status: 401 })
}

export function layout() {
  return h('section', null, h(RouterView, null))
}
