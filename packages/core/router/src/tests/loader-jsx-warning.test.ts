// @vitest-environment node
/**
 * Loader data reaches the browser as JSON, which cannot carry JSX. The server
 * knows the route and the field, so the development warning comes from there.
 */
import { h } from '@pyreon/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { serializeLoaderData } from '../loader'
import { createRouter } from '../router'
import { preloadRoute, runServerLoaders } from '../server-loaders'
import type { RouteRecord, RouterInstance } from '../types'

const Page = () => null
const parsed: unknown = JSON.parse('{"type":"b","props":{},"children":["x"],"key":null}')

const routes = (data: unknown): RouteRecord[] => [
  { path: '/posts/:id', component: Page, serverLoader: async () => data } as RouteRecord,
]

/** The first sentence of each warning about loader data. */
const warnings = (): string[] =>
  vi.mocked(console.warn).mock.calls.map((c) => String(c[0]).split('. ')[0] as string)

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}))
afterEach(() => vi.restoreAllMocks())

const CASES: [name: string, data: unknown, warning: string[]][] = [
  ['JSX in a field', { rows: [{ badge: h('b', null, 'new') }] }, ['[Pyreon Router] The loader of "/posts/:id" returned JSX at "rows[0].badge" (and possibly other places)']],
  ['JSX itself', h('b', null, 'new'), ['[Pyreon Router] The loader of "/posts/:id" returned JSX']],
  ['data, whatever its keys are', { parsed, n: 1 }, []],
  ['nothing', undefined, []],
]

describe('a loader that returned JSX is reported with its route and field', () => {
  it.each(CASES)('in the page: %s', async (_name, data, expected) => {
    const router = createRouter({ routes: routes(data), url: '/posts/1' })
    await preloadRoute(router, '/posts/1')
    expect(warnings()).toEqual([])
    expect(serializeLoaderData(router as unknown as RouterInstance)).toEqual(data === undefined ? { __pyreonEmpty: ['/posts/:id'] } : { '/posts/:id': data })
    expect(warnings()).toEqual(expected)
  })

  it.each(CASES)('from the data endpoint: %s', async (_name, data, expected) => {
    const router = createRouter({ routes: routes(data), url: '/posts/1' })
    expect(await runServerLoaders(router, '/posts/1')).toEqual({ kind: 'data', data: { 0: data } })
    expect(warnings()).toEqual(expected)
  })
})
