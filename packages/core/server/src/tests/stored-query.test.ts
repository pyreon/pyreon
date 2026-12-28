// @vitest-environment node
/**
 * A page that is stored answers more than one address, so it is rendered at
 * the query its cache chose, not at the visitor's, and it says which one that
 * is: the browser hydrates it as it was rendered (`stored-page.test.ts` in the
 * router). A page for one visitor says nothing.
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { createRouter, type RouteRecord, RouterView, useRoute } from '@pyreon/router'
import { createHandler } from '../handler'
import { _renderForStore } from '../internal'
import { renderPage } from '../render-page'
import { prerender } from '../ssg'

const Page: ComponentFn = () => {
  const route = useRoute()

  return h('p', null, () => `page=${route().query.page ?? 'none'}`)
}

const routes: RouteRecord[] = [{ path: '/list', component: Page }]
const TAG = '<meta name="pyreon-query"'

const serve = async (address: string, query?: string, mode: 'string' | 'stream' = 'string'): Promise<string> => {
  const req = new Request(`http://localhost${address}`)
  if (query !== undefined) _renderForStore(req, query)
  const res = await createHandler({ App: RouterView, routes, mode, clientEntry: false })(req)
  expect(res.status).toBe(200)

  return await res.text()
}

describe('a page that will be stored', () => {
  for (const mode of ['string', 'stream'] as const) {
    test(`${mode}: is rendered at the query of its key and states it`, async () => {
      const html = await serve('/list?page=9&utm_source=x', '?page=2', mode)
      expect(html).toContain('page=2')
      expect(html).not.toContain('page=9')
      expect(html).toContain(`${TAG} content="?page=2">`)
    })

    test(`${mode}: without a query it states the empty one`, async () => {
      const html = await serve('/list?page=9', '', mode)
      expect(html).toContain('page=none')
      expect(html).toContain(`${TAG} content="">`)
    })

    test(`${mode}: a page for one visitor is rendered at the address and states nothing`, async () => {
      const html = await serve('/list?page=9', undefined, mode)
      expect(html).toContain('page=9')
      expect(html).not.toContain(TAG)
    })
  }

  test('the query is text in an attribute', async () => {
    const html = await serve('/list', '?q="><b>&page=1')
    expect(html).toContain(`${TAG} content="?q=&quot;&gt;&lt;b&gt;&amp;page=1">`)
  })
})

test('renderPage({ stored }) states the query of its path (zero prerenders with it)', async () => {
  const render = async (stored: boolean): Promise<string> => {
    const make = () => createRouter({ routes, mode: 'history', url: '/list?page=2' })
    const result = await renderPage(RouterView, make, '/list?page=2', { stored })

    return result.kind === 'html' ? result.head : result.kind
  }
  expect(await render(true)).toContain(`${TAG} content="?page=2">`)
  expect(await render(false)).not.toContain(TAG)
})

describe('prerender', () => {
  let dir: string
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'pyreon-stored-'))
  })
  afterAll(() => rm(dir, { recursive: true }))

  test('a static page states that it is the page without a query', async () => {
    const result = await prerender({
      handler: createHandler({ App: RouterView, routes, clientEntry: false }),
      paths: ['/list'],
      outDir: dir,
    })
    expect(result.errors).toEqual([])
    const html = await readFile(join(dir, 'list/index.html'), 'utf-8')
    expect(html).toContain('page=none')
    expect(html).toContain(`${TAG} content="">`)
  })
})
