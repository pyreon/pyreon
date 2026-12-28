import { h } from '@pyreon/core'

// Route middleware as untyped code writes it: the test names the value.
const values: Record<string, unknown> = {
  false: false,
  path: '/login',
  redirect: { redirect: '/login' },
  user: { id: 1 },
  package: { [Symbol.toStringTag]: 'Response', status: 401 },
}

export const middleware = (ctx: { req: Request }): unknown => values[ctx.req.headers.get('x-returns') ?? '']

export default function Answers() {
  return h('p', null, 'the answers page')
}
