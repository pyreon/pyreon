/**
 * #5095: a client navigation's data request carries the page's query AS
 * WRITTEN. It used to rebuild the query from the parsed `to.query` record
 * (one value per key), so `?tag=a&tag=b` reached the server loader as
 * `?tag=b` and `?flag` as `?flag=`, while a full page load of the same URL
 * gave the server the raw query. The same holds for `from`: the route the
 * server's guards see as `from` is sent as the address bar showed it.
 *
 * The server half (a server loader sees the same URL on a page load and on a
 * data request) is in zero's `data-path-server-view.test.ts` (node).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRouter } from '../router'
import { serverData } from '../server-data'
import type { RouteRecord, RouterInstance } from '../types'

const Page = () => null
const SD = serverData()

const routes: RouteRecord[] = [
  { path: '/', component: Page },
  { path: '/list', component: Page, hasServerLoader: true, serverData: SD },
  { path: '/t', component: Page, hasServerLoader: true, serverData: SD },
]

/** Records every data request and answers it with empty data. */
function recordRequests(): Array<{ path: string | null; from: string | null }> {
  const seen: Array<{ path: string | null; from: string | null }> = []
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(String(input), 'http://localhost')
    seen.push({ path: url.searchParams.get('path'), from: url.searchParams.get('from') })
    return new Response('{"data":{}}', { status: 200, headers: { 'content-type': 'application/json' } })
  })

  return seen
}

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

describe('the data request sends the query as written (#5095)', () => {
  it('repeated keys, a bare flag and the spelling reach the endpoint unchanged', async () => {
    const seen = recordRequests()
    const router = createRouter({ routes, mode: 'history' }) as RouterInstance
    try {
      expect(await router.push('/t?tag=a&tag=b&flag&q=a+b&p=x%2Fy')).toBe('committed')
      expect(seen.at(-1)?.path).toBe('/t?tag=a&tag=b&flag&q=a+b&p=x%2Fy')
    } finally {
      router.destroy()
    }
  })

  it('the fragment is not part of the data request', async () => {
    const seen = recordRequests()
    const router = createRouter({ routes, mode: 'history' }) as RouterInstance
    try {
      await router.push('/t?tag=a&tag=b#section')
      expect(seen.at(-1)?.path).toBe('/t?tag=a&tag=b')
    } finally {
      router.destroy()
    }
  })

  it('`from` is the route left, as the address bar showed it', async () => {
    const seen = recordRequests()
    const router = createRouter({ routes, mode: 'history' }) as RouterInstance
    try {
      await router.push('/list?tag=a&tag=b&flag#top')
      await router.push('/t?x=1')
      expect(seen.at(-1)).toEqual({ path: '/t?x=1', from: '/list?tag=a&tag=b&flag' })
    } finally {
      router.destroy()
    }
  })

  it('revalidate() sends the URL on screen and the committed `from`, both as written', async () => {
    const seen = recordRequests()
    const router = createRouter({ routes, mode: 'history' }) as RouterInstance
    try {
      await router.push('/list?tag=a&tag=b&flag')
      await router.push('/t?tag=c&tag=d')
      await router.revalidate()
      expect(seen.at(-1)).toEqual({ path: '/t?tag=c&tag=d', from: '/list?tag=a&tag=b&flag' })
    } finally {
      router.destroy()
    }
  })

  it('a memory router sends the query as written too', async () => {
    const seen = recordRequests()
    const router = createRouter({ routes, mode: 'memory', url: '/' }) as RouterInstance
    try {
      await router.push('/t?tag=a&tag=b')
      expect(seen.at(-1)?.path).toBe('/t?tag=a&tag=b')
    } finally {
      router.destroy()
    }
  })
})
