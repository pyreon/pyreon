// Default (happy-dom) environment ON PURPOSE: DOM globals are registered, so
// `isServer` (`typeof document === 'undefined'`) is false — the shape of a
// server that installs happy-dom/jsdom globals. Per-request isolation must not
// depend on it: it keys on the request scope, which exists only while the
// server renders a request.
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h } from '@pyreon/core'
import { isServer } from '@pyreon/reactivity'
import { RouterView } from '@pyreon/router'
import { createHandler, useRequestLocals } from '@pyreon/server'
import { expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider, useQuery } from '../index'

it('a module-level client is still isolated per request when DOM globals exist on the server', async () => {
  expect(isServer).toBe(false)
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    const shared = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } })
    const Profile: ComponentFn = () => {
      const user = useRequestLocals().user as string
      const me = useQuery(() => ({ queryKey: ['me'], queryFn: async () => `secret-of-${user}` }))

      return h('p', null, () => me.data() ?? 'loading')
    }
    const App: ComponentFn = () =>
      h(QueryClientProvider, { client: shared }, h(RouterView, null) as VNodeChild)
    const handler = createHandler({
      App,
      routes: [
        { path: '/', component: Profile },
        { path: '*', component: () => h('p', null, 'not found') },
      ],
      middleware: [(ctx) => void (ctx.locals.user = ctx.req.headers.get('x-user'))],
    })
    await (await handler(new Request('http://localhost/', { headers: { 'x-user': 'alice' } }))).text()
    await new Promise((r) => setTimeout(r, 0))
    const b = await (await handler(new Request('http://localhost/', { headers: { 'x-user': 'bob' } }))).text()
    expect(b).not.toContain('secret-of-alice')
    expect(warn.mock.calls.some((c) => String(c[0]).includes('two different server requests'))).toBe(true)
  } finally {
    warn.mockRestore()
  }
})
