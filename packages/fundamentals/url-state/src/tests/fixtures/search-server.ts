/** A server on Node: `/<library>` checks its search in the route, `/<library>/cells` in the component. */
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { h } from '@pyreon/core'
import { createRouter, defineSearch, prefetchLoaderData, type RouteRecord, RouterProvider, RouterView, useLoaderData } from '@pyreon/router'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { useUrlState } from '../../index'
import { searches } from './json-searches'

const routes: RouteRecord[] = Object.entries(searches).flatMap(([name, schema]) => [
  {
    path: `/${name}`,
    search: defineSearch(schema),
    loader: async ({ search }: { search: unknown }) => JSON.stringify(search),
    component: () => h('p', null, useLoaderData<string>()),
  } as unknown as RouteRecord,
  { path: `/${name}/cells`, component: () => h('p', null, JSON.stringify({ filter: useUrlState(defineSearch(schema)).filter() })) },
])

const server = createServer((req, res) => {
  void runWithRequestContext(async () => {
    const router = createRouter({ routes, mode: 'history', url: req.url! })
    await prefetchLoaderData(router as never, req.url!)
    res.end(await renderToString(h(RouterProvider, { router }, h(RouterView, null))))
  }).catch((error: unknown) => {
    res.statusCode = 500
    res.end(String(error))
  })
})
server.listen(0, '127.0.0.1', () => process.stdout.write(`${(server.address() as AddressInfo).port}\n`))
