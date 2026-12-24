/**
 * The browser half of the request rule without a browser: what it tells
 * Playwright and the proxy to do with a request, and what its script gives a
 * page. What Chromium makes of both is in `requests.test.ts`.
 */
import { describe, expect, it } from 'vitest'
import { FONT_CSS_URL } from '../../dev/plugin'
import {
  type ChooseAnswer,
  closedMessage,
  fetchTarget,
  requestIsOpen,
  requestRule,
} from '../../verify/requests'
import {
  type ContextLike,
  guardRequests,
  shapeFailures,
  shapeFailuresSource,
  type SocketLike,
} from '../request-guard'
import type { RequestProxy } from '../request-proxy'

const OWN = 'http://localhost:5219'
const OTHER = 'https://api.example.com'
const ALLOWED = 'https://sandbox.example.com'
const RULE = requestRule([ALLOWED], OWN)

interface Asked {
  method?: string
  type?: string
  referer?: string
  /** It would load a document. */
  navigates?: boolean
  /** The page is gone when Playwright is told what to do. */
  gone?: boolean
}

/** The guard on a context that hands over what it registers, to be called as Playwright and the proxy call it. */
async function guarded(choose?: ChooseAnswer) {
  const registered = {} as {
    onRoute: Parameters<ContextLike['route']>[1]
    isRouted: Parameters<NonNullable<ContextLike['routeWebSocket']>>[0]
    onSocket: Parameters<NonNullable<ContextLike['routeWebSocket']>>[1]
  }
  const proxy: RequestProxy = { launch: {}, judge: () => 'refused', close: async () => {} }
  const take = await guardRequests(
    {
      route: async (_url, onRoute) => Object.assign(registered, { onRoute }),
      routeWebSocket: async (isRouted, onSocket) => Object.assign(registered, { isRouted, onSocket }),
      addInitScript: async () => {},
    },
    { ...RULE, choose },
    proxy,
  )

  return {
    take: (): string[] => take().map(({ method, address, answer }) => `${method} ${address} ${answer}`),
    judge: (method: string, url: string) => proxy.judge(method, new URL(url)),
    isRouted: (url: string): boolean => registered.isRouted(new URL(url)),
    /** What Playwright is told to do with a request. */
    async route(url: string, asked: Asked = {}): Promise<string> {
      let told = 'nothing'
      const tell = async (what: string): Promise<void> => {
        told = what
        if (asked.gone) throw new Error('Target page, context or browser has been closed')
      }
      await registered.onRoute({
        request: () => ({
          url: () => url,
          method: () => asked.method ?? 'GET',
          resourceType: () => asked.type ?? 'fetch',
          isNavigationRequest: () => asked.navigates ?? false,
          headers: (): Record<string, string> => (asked.referer ? { referer: asked.referer } : {}),
        }),
        continue: () => tell('continue'),
        abort: (code) => tell(`abort: ${code}`),
        fulfill: ({ status }) => tell(`answer: ${status}`),
      })

      return told
    },
    /** What Playwright is told to do with a WebSocket, and whether it then calls it connected. */
    async socket(url: string, gone = false): Promise<string> {
      let told = 'nothing'
      const socket: SocketLike = {
        url: () => url,
        close: async ({ code }) => {
          told = `close: ${code}`
          if (gone) throw new Error('Target page, context or browser has been closed')
        },
        connectToServer: () => (told = 'connect'),
      }
      let isConnected = false
      void Promise.resolve(registered.onSocket(socket)).then(() => (isConnected = true))
      await new Promise((done) => setTimeout(done, 20))

      return isConnected ? told : `${told}, still connecting`
    },
  }
}

describe('what Playwright is told', () => {
  it('names the version it needs', async () => {
    const context = { route: async () => {}, addInitScript: async () => {} }
    await expect(guardRequests(context, requestRule(undefined))).rejects.toThrow(
      'Playwright 1.48 or newer',
    )
  })

  it('reads its own origin and what is allowed, and closes the rest in the way its sender understands', async () => {
    const { route, take } = await guarded()
    expect(await route(`${OWN}/items?token=secret`)).toBe('continue')
    expect(await route(`${ALLOWED}/pay`, { method: 'POST' })).toBe('continue')
    expect(await route(`${OWN}/api/save`, { method: 'POST' })).toBe('abort: failed')
    expect(await route(`${OTHER}/pixel`, { type: 'image' })).toBe('abort: failed')
    // It would try again after a failure.
    expect(await route(`${OTHER}/events`, { type: 'eventsource' })).toBe('answer: 204')
    // A failed one would replace the component with an error page.
    expect(await route(`${OTHER}/checkout`, { type: 'document', navigates: true })).toBe('abort: aborted')
    expect(take()).toEqual([
      'GET /items open',
      `POST ${ALLOWED}/pay open`,
      'POST /api/save closed',
      `GET ${OTHER}/pixel closed`,
      `GET ${OTHER}/events closed`,
      `GET ${OTHER}/checkout closed`,
    ])
    expect(take()).toEqual([])
  })

  it('does not count the files a page loads from an open origin as requests of a component', async () => {
    const { route, take } = await guarded()
    expect(await route(`${OWN}/src/card.tsx`, { type: 'script' })).toBe('continue')
    expect(take()).toEqual([])
  })

  it('leaves a held request without an answer, and fails one that a check wants failed', async () => {
    const held = await guarded(() => 'held')
    expect(await held.route(`${OWN}/items`)).toBe('nothing')
    expect(await held.socket('wss://api.example.com/live')).toBe('nothing, still connecting')
    expect(held.take()).toEqual(['GET /items held', 'WebSocket wss://api.example.com/live held'])
    const failed = await guarded(() => 'failed')
    expect(await failed.route(`${OWN}/items`)).toBe('abort: failed')
    expect(await failed.socket('wss://api.example.com/live')).toBe('close: 1006')
  })

  it('connects an allowed WebSocket, and closes another as a lost one', async () => {
    const { socket, take } = await guarded()
    expect(await socket('wss://sandbox.example.com/live')).toBe('connect')
    expect(await socket('wss://api.example.com/live?token=secret')).toBe('close: 1006')
    expect(take()).toEqual([
      'WebSocket wss://sandbox.example.com/live open',
      'WebSocket wss://api.example.com/live closed',
    ])
  })

  it('goes on when the page has closed before it is told', async () => {
    const { route, socket } = await guarded()
    expect(await route(`${OWN}/items`, { gone: true })).toBe('continue')
    expect(await route(`${OTHER}/items`, { gone: true })).toBe('abort: failed')
    expect(await socket('wss://api.example.com/live', true)).toBe('close: 1006')
  })

  it('lets the workbench have what it needs itself', async () => {
    const { route, isRouted, take } = await guarded()
    expect(await route(`${OWN}/__atlas/rpc`, { method: 'POST' })).toBe('continue')
    expect(await route(FONT_CSS_URL, { type: 'stylesheet' })).toBe('continue')
    const font = 'https://fonts.gstatic.com/s/publicsans/v21/a.woff2'
    expect(await route(font, { type: 'font', referer: 'https://fonts.googleapis.com/' })).toBe('continue')
    expect(take()).toEqual([])

    expect(await route(`${OTHER}/__atlas/rpc`, { method: 'POST' })).toBe('abort: failed')
    const lobster = 'https://fonts.googleapis.com/css2?family=Lobster'
    expect(await route(lobster, { type: 'stylesheet' })).toBe('abort: failed')
    expect(await route(font, { type: 'font', referer: `${OWN}/` })).toBe('abort: failed')

    // Vite's own socket.
    expect(isRouted('ws://localhost:5219/?token=x')).toBe(false)
    expect(isRouted('ws://localhost:5219/live?token=x')).toBe(true)
    expect(isRouted('ws://localhost:5219/')).toBe(true)
    expect(isRouted('wss://api.example.com/?token=x')).toBe(true)
  })
})

describe('what the proxy is told, for a request Playwright was not asked about', () => {
  it('opens what the rule opens, and refuses and remembers the rest', async () => {
    const { judge, take } = await guarded()
    expect(judge('GET', `${OWN}/items`)).toBe('open')
    expect(judge('POST', `${ALLOWED}/pay`)).toBe('open')
    expect(judge('CONNECT', `${ALLOWED}/`)).toBe('open')
    expect(take()).toEqual([])

    expect(judge('POST', `${OWN}/api/save`)).toBe('refused')
    expect(judge('CONNECT', `${OTHER}/`)).toBe('refused')
    expect(judge('WebSocket', 'ws://localhost:5219/live')).toBe('refused')
    expect(take()).toEqual(['POST /api/save closed', `CONNECT ${OTHER}/ closed`, 'WebSocket /live closed'])
  })

  it('opens what the workbench needs itself', async () => {
    const { judge, take } = await guarded(() => 'failed')
    expect(judge('POST', `${OWN}/__atlas/rpc`)).toBe('open')
    expect(judge('WebSocket', 'ws://localhost:5219/?token=x')).toBe('open')
    expect(judge('CONNECT', 'https://fonts.googleapis.com/')).toBe('open')
    expect(judge('CONNECT', 'https://fonts.gstatic.com/')).toBe('open')
    expect(take()).toEqual([])
  })

  it('leaves a held one without an answer', async () => {
    const { judge, take } = await guarded(() => 'held')
    expect(judge('POST', `${OTHER}/pay`)).toBe('held')
    expect(take()).toEqual([`POST ${OTHER}/pay held`])
  })
})

/** What the script finds in a page, with a browser's `fetch` and `sendBeacon` that do as they are told. */
function pageWith({ fetch, beacon = true }: { fetch?: () => Promise<unknown>; beacon?: boolean } = {}) {
  class Navigator {
    sendBeacon(_url: string, _data?: string): boolean {
      return beacon
    }
  }
  class Socket extends EventTarget {
    constructor(readonly url: string) {
      super()
    }
  }

  return {
    fetch: fetch ?? (async () => 'answered'),
    WebSocket: Socket,
    Navigator,
    document: { baseURI: `${OWN}/preview/` },
  }
}

describe('the script in the page', () => {
  function shaped(options?: Parameters<typeof pageWith>[0]) {
    const page = pageWith(options)
    shapeFailures(page as never, RULE, closedMessage(), requestIsOpen, fetchTarget)

    return page as unknown as Pick<Window & typeof globalThis, 'fetch' | 'WebSocket'> & {
      Navigator: new () => Navigator
    }
  }

  it('stands on its own', () => {
    // A name from its module inside it would only surface in a page, as a component without its failure.
    const run = new Function('globalThis', shapeFailuresSource(RULE))
    const page = pageWith()
    run(page)
    expect(new page.Navigator().sendBeacon('/log')).toBe(false)
    expect(new page.Navigator().sendBeacon('data:,')).toBe(true)
  })

  it('says what to change when a closed `fetch` fails, and keeps the browser’s own error', async () => {
    const lost = new TypeError('Failed to fetch')
    const { fetch } = shaped({ fetch: () => Promise.reject(lost) })
    const error = await fetch(`${OTHER}/items`).catch((reason: unknown) => reason)
    expect(error).toBeInstanceOf(TypeError)
    expect(error).toMatchObject({ message: closedMessage(), cause: lost })
    await expect(fetch('/api/save', { method: 'POST' })).rejects.toThrow('[Pyreon Atlas]')
  })

  it('leaves every other end of a `fetch` as it is', async () => {
    expect(await shaped().fetch(`${OTHER}/mocked`)).toBe('answered')
    const lost = new TypeError('Failed to fetch')
    const { fetch } = shaped({ fetch: () => Promise.reject(lost) })
    // Open, so its server did not answer. And no address at all.
    await expect(fetch(`${ALLOWED}/items`)).rejects.toBe(lost)
    await expect(fetch('http://')).rejects.toBe(lost)
    const aborted = new DOMException('The user aborted a request.', 'AbortError')
    const component = shaped({ fetch: () => Promise.reject(aborted) })
    await expect(component.fetch(`${OTHER}/items`)).rejects.toBe(aborted)
  })

  it('answers `false` for a closed beacon, and for one the browser did not take', () => {
    const { Navigator } = shaped()
    expect(new Navigator().sendBeacon(`${OTHER}/log`, 'secret')).toBe(false)
    expect(new Navigator().sendBeacon(`${ALLOWED}/log`)).toBe(true)
    const full = shaped({ beacon: false })
    expect(new full.Navigator().sendBeacon(`${ALLOWED}/log`)).toBe(false)
  })

  it('lets a closed WebSocket fire `error` once before its `close`, and leaves an open one alone', () => {
    const { WebSocket } = shaped()
    const heard = (url: string): string[] => {
      const names: string[] = []
      const target: EventTarget = new WebSocket(url)
      expect(target).toBeInstanceOf(WebSocket)
      // pyreon-lint-disable-next-line pyreon/no-raw-addeventlistener -- hears one socket of this test, outside any component
      for (const name of ['error', 'close']) target.addEventListener(name, () => names.push(name))
      // As the browser does when the connection is gone.
      target.dispatchEvent(new Event('close'))

      return names
    }
    expect(heard('wss://api.example.com/live')).toEqual(['error', 'close'])
    expect(heard('wss://sandbox.example.com/live')).toEqual(['close'])
  })
})
