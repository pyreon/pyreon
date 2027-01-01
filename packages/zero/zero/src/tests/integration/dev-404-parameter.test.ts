/**
 * `routes/[lang]/_404.tsx`: an address below a layout with a parameter that has
 * no page is answered with status 404 and the not-found page of that layout. The
 * layout runs as for a page: it has its parameter, and its loader ran.
 */
import { resolve } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createServer, type ViteDevServer } from 'vite'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'
import { DEV_SERVER_BOOT_TIMEOUT_MS, DEV_SERVER_TEST_TIMEOUT_MS, devFetch } from './dev-server-budget'

const PYREON = ['core', 'reactivity', 'router', 'runtime-dom', 'runtime-server', 'head', 'server', 'vite-plugin'].map((name) => `@pyreon/${name}`)

describe('the not-found page of a layout with a parameter', { timeout: DEV_SERVER_TEST_TIMEOUT_MS }, () => {
  let server: ViteDevServer
  let origin = ''

  beforeAll(async () => {
    server = await createServer({
      cacheDir: testCacheDir(),
      root: resolve(import.meta.dirname, 'fixture-param-404'),
      configFile: false,
      plugins: [pyreon(), zeroPlugin({ mode: 'ssr' })],
      resolve: { conditions: ['bun'] },
      ssr: { resolve: { conditions: ['bun'] } },
      optimizeDeps: { exclude: PYREON },
      server: { port: 0 },
      logLevel: 'silent',
    })
    await server.listen()
    const address = server.httpServer?.address()
    if (address && typeof address === 'object') origin = `http://localhost:${address.port}`
  }, DEV_SERVER_BOOT_TIMEOUT_MS)

  afterAll(() => server?.close())

  /** The status of an address, and its text without the tags. */
  async function get(path: string): Promise<[status: number, text: string]> {
    const res = await devFetch(`${origin}${path}`, `GET ${path}`, { observe: () => origin })
    const body = (await res.text()).replace(/^[\s\S]*<body[^>]*>/, '').replace(/<script[\s\S]*?<\/script>/g, '')

    return [res.status, body.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()]
  }

  it.each([
    ['below the layout', '/de/unknown', 'The site loaded for de Nothing in de'],
    ['below one of its pages', '/fr/team/unknown', 'The site loaded for fr Nothing in fr'],
    ['at the layout itself, which has no index.tsx', '/de', 'The site loaded for de Nothing in de'],
    ['below a page that is written out: the page of the site', '/shop/unknown', 'The site Nothing on this site'],
  ])('%s', async (_name, path, text) => {
    expect(await get(path)).toEqual([404, text])
  })

  it('and a page is a page', async () => {
    expect(await get('/de/team')).toEqual([200, 'The site loaded for de Team'])
  })
})
