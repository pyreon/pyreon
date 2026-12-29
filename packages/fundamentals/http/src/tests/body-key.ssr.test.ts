// @vitest-environment node
import { h } from '@pyreon/core'
import { QueryClient, QueryClientProvider, useQuery } from '@pyreon/query'
import { RouterView } from '@pyreon/router'
import { createHandler } from '@pyreon/server'
import { createHttp } from '../client'
import { toHttpResponse } from '../transport'

it.each(['string', 'stream'] as const)('a page that the server renders (%s) holds the answer under the body of its request', async (mode) => {
  const bodies: string[] = []
  const api = createHttp({
    baseUrl: 'https://api.test',
    transport: async (request) => {
      bodies.push(await new Response(request.body as BodyInit | null).text())

      return toHttpResponse(new Response('{"count":3}', { headers: { 'content-type': 'application/json' } }), request)
    },
  })
  const search = api.endpoint('POST /search')
  const args = { json: { text: 'cats </script><script>alert(1)</script>' } }
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } })
  const Page = () => {
    const found = useQuery(() => search.query(args))

    return h('p', null, () => JSON.stringify(found.data()))
  }
  const handler = createHandler({
    App: () => h(QueryClientProvider, { client }, h(RouterView, null)),
    routes: [
      { path: '/', component: Page, loader: () => client.prefetchQuery(search.query(args)) },
      { path: '*', component: () => null },
    ],
    mode,
    template:
      '<!DOCTYPE html><html><head><!--pyreon-head--></head><body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>',
    clientEntry: false,
  })

  const html = await (await handler(new Request('http://x/'))).text()
  expect(bodies).toEqual([JSON.stringify(args.json)])
  expect(html).toContain('count')
  // The answer travels with the page, under the key of the search, and a text in the key cannot end the script.
  expect(html).toContain('cats ')
  expect(html).not.toContain('alert(1)</script>')
  expect(html).not.toContain('<script>alert')
})
