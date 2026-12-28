/**
 * Real-Chromium proof that `atlas verify-browser` keeps a component's requests
 * from every server but the one it may read, and that the component learns of it.
 *
 * First the guard on a bare page, one row per way a page can send something,
 * against servers that count what reaches them; then the whole command on a
 * project. Both runs with the origin allowed are what make the closed ones mean
 * anything: the same components do reach the server then.
 *
 * Needs Chromium, like `side-effects.test.ts`: skipped loudly where it is absent,
 * a failure where the job provisions it.
 */
import { createSocket } from 'node:dgram'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { join, resolve } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { runScan } from '../../cli/run'
import {
  type RequestAnswer,
  type RequestRule,
  requestRule,
  type SeenRequest,
} from '../../verify/requests'
import { type CountingServer, countingServer } from '../../verify/tests/counting-server'
import { type ContextLike, guardRequests } from '../request-guard'
import { type RequestProxy, startRequestProxy } from '../request-proxy'
import { runBrowserVerify } from '../runner'
import { provisionedChromium } from './chromium'

interface Page {
  goto(url: string): Promise<unknown>
  evaluate(script: string): Promise<unknown>
  close(): Promise<void>
}

interface Browser {
  newContext(): Promise<ContextLike & { newPage(): Promise<Page>; close(): Promise<void> }>
  close(): Promise<void>
}

interface Chromium {
  launch(options: object): Promise<Browser>
}

const chromium = (await provisionedChromium('requests.test.ts')) as Chromium | undefined

const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

describe('has Chromium wherever the job says it provisions one', () => {
  it('or fails', () => {
    if (process.env.PYREON_REQUIRE_CHROMIUM) {
      expect(chromium, 'Chromium must be installed in this job').toBeDefined()
    }
  })
})

describe.skipIf(!chromium)('the guard on a page (real Chromium)', () => {
  let own: CountingServer
  let other: CountingServer
  let allowed: CountingServer
  let rule: RequestRule
  let browser: Browser
  let proxy: RequestProxy

  beforeAll(async () => {
    ;[own, other, allowed] = await Promise.all([
      countingServer(),
      countingServer(),
      countingServer(),
    ])
    rule = requestRule([allowed.origin], own.origin)
    proxy = await startRequestProxy(rule, {})
    browser = await chromium!.launch(proxy.launch)
  }, 60_000)
  afterAll(async () => {
    await browser?.close()
    await proxy?.close()
    await Promise.all([own, other, allowed].map((server) => server?.close()))
  })

  /** Open a guarded page on `own`, run `script` in it, and say what came of it and what reached whom. */
  async function onPage(
    script: string,
    choose?: () => Exclude<RequestAnswer, 'open'> | undefined,
  ): Promise<{
    result: unknown
    seen: SeenRequest[]
    hits: Record<'own' | 'other' | 'allowed', string[]>
  }> {
    const context = await browser.newContext()
    try {
      let chosen: typeof choose
      const take = await guardRequests(context, { ...rule, choose: () => chosen?.() }, proxy)
      const page = await context.newPage()
      await page.goto(`${own.origin}/`)
      take()
      for (const { hits } of [own, other, allowed]) hits.length = 0
      chosen = choose
      const result = await page.evaluate(
        `(() => { const heard = (target, names) => new Promise((done) => {
            const list = []
            for (const name of names) target.addEventListener(name, (e) => { list.push(name + (e.code ? ' ' + e.code : '')) })
            setTimeout(() => done(list.join(', ')), 400)
          })
          const outcome = (sent) => Promise.race([
            sent.then((r) => 'answered ' + r.status, (e) => e.name + ': ' + e.message.slice(0, 14)),
            new Promise((done) => setTimeout(() => done('pending'), 400)),
          ])
          return (${script}) })()`,
      )
      // What the page started without waiting for it: a beacon, a worker, an image.
      await pause(300)
      const without = (server: CountingServer): string[] =>
        server.hits.filter((hit) => !hit.includes('favicon'))

      return {
        result,
        seen: take(),
        hits: { own: without(own), other: without(other), allowed: without(allowed) },
      }
    } finally {
      await context.close()
    }
  }

  const LOST = 'TypeError: [Pyreon Atlas]'
  const ws = (origin: string): string => origin.replace('http', 'ws')
  type Case = [name: string, script: (to: string) => string, result: unknown, request: string]

  const CASES: Case[] = [
    [
      'fetch',
      (to) => `outcome(fetch('${to}/pay?token=secret', { method: 'POST', body: 'secret' }))`,
      LOST,
      'POST /pay',
    ],
    [
      'a fetch that outlives the page',
      (to) => `outcome(fetch('${to}/log', { method: 'POST', keepalive: true }))`,
      LOST,
      'POST /log',
    ],
    [
      'a Request',
      (to) => `outcome(fetch(new Request('${to}/item', { method: 'put' })))`,
      LOST,
      'PUT /item',
    ],
    [
      'sendBeacon',
      (to) => `navigator.sendBeacon('${to}/beacon?token=secret', 'secret')`,
      false,
      'POST /beacon',
    ],
    [
      'XMLHttpRequest',
      (to) =>
        `(() => { const x = new XMLHttpRequest(); x.open('PUT', '${to}/upload?token=secret'); const l = heard(x, ['load', 'error', 'loadend']); x.send('secret'); return l })()`,
      'error, loadend',
      'PUT /upload',
    ],
    [
      'WebSocket',
      (to) =>
        `heard(new WebSocket('${ws(to)}/live?token=secret'), ['open', 'message', 'error', 'close'])`,
      'error, close 1006',
      'WebSocket /live',
    ],
    [
      'EventSource',
      (to) => `heard(new EventSource('${to}/events?token=secret'), ['open', 'error'])`,
      'error',
      'GET /events',
    ],
    [
      'an image',
      (to) =>
        `(() => { const i = new Image(); const l = heard(i, ['load', 'error']); i.src = '${to}/pixel'; return l })()`,
      'error',
      'GET /pixel',
    ],
    [
      'an iframe',
      (to) =>
        `(() => { const f = document.createElement('iframe'); f.src = '${to}/frame'; document.body.append(f); return 'added' })()`,
      'added',
      'GET /frame',
    ],
    [
      'leaving the page',
      (to) =>
        `(() => { location.assign('${to}/checkout?token=secret'); return new Promise((r) => setTimeout(() => r('still here'), 300)) })()`,
      'still here',
      'GET /checkout',
    ],
    [
      'a worker',
      (to) =>
        `(() => { new Worker(URL.createObjectURL(new Blob(["fetch('${to}/worker', { method: 'POST' })"]))); return 'started' })()`,
      'started',
      'POST /worker',
    ],
  ]

  it.each(CASES)('%s: closed for another origin', async (_name, script, result, request) => {
    const { hits, ...page } = await onPage(script(other.origin))
    expect(page.result).toBe(result)
    expect(hits.other).toEqual([])
    const [method, path] = request.split(' ') as [string, string]
    const address = `${method === 'WebSocket' ? ws(other.origin) : other.origin}${path}`
    expect(page.seen).toEqual([{ method, address, answer: 'closed' }])
  })

  it.each(CASES.filter(([name]) => name !== 'leaving the page'))(
    '%s: reaches an allowed origin',
    async (_name, script, _result, request) => {
      const { hits, seen } = await onPage(script(allowed.origin))
      expect(hits.allowed.map((hit) => hit.split('?')[0])).toEqual([request])
      expect(seen.filter(({ answer }) => answer !== 'open')).toEqual([])
    },
  )

  it('hears the messages of an allowed WebSocket', async () => {
    const { result } = await onPage(
      `heard(new WebSocket('${ws(allowed.origin)}/live'), ['open', 'message', 'error'])`,
    )
    expect(result).toBe('open, message')
  })

  it('reads its own origin, and writes nothing there', async () => {
    const read = await onPage(`outcome(fetch('/items?token=secret'))`)
    expect(read.result).toBe('answered 200')
    expect(read.hits.own).toEqual(['GET /items?token=secret'])
    expect(read.seen).toEqual([{ method: 'GET', address: '/items', answer: 'open' }])

    const written = await onPage(`outcome(fetch('/api/save', { method: 'POST', body: 'secret' }))`)
    expect(written.result).toBe(LOST)
    expect(written.hits.own).toEqual([])
    expect(written.seen).toEqual([{ method: 'POST', address: '/api/save', answer: 'closed' }])
  })

  /** A worker made of `source`, and what it told the page. */
  const inWorker = (source: string): string =>
    `(() => { const w = new Worker(URL.createObjectURL(new Blob([${JSON.stringify(source)}]))); return Promise.race([new Promise((done) => { w.onmessage = (e) => done(e.data) }), new Promise((done) => setTimeout(() => done('silent'), 600))]) })()`
  const socketIn = (address: string): string =>
    inWorker(
      `const s = new WebSocket('${address}'); s.onopen = () => postMessage('open'); s.onclose = (e) => postMessage('close ' + e.code)`,
    )

  it('judges a WebSocket inside a worker, which Playwright is never asked about', async () => {
    for (const { origin } of [other, own]) {
      const { result, seen, hits } = await onPage(socketIn(`${ws(origin)}/live?token=secret`))
      expect(result).toBe('close 1006')
      expect([...hits.other, ...hits.own]).toEqual([])
      const address = origin === own.origin ? '/live' : `${ws(origin)}/live`
      expect(seen).toEqual([{ method: 'WebSocket', address, answer: 'closed' }])
    }
    const reached = await onPage(socketIn(`${ws(allowed.origin)}/live`))
    expect(reached.result).toBe('open')
    expect(reached.hits.allowed).toEqual(['WebSocket /live'])
  })

  it('judges every address of a redirect', async () => {
    const send = (address: string, method: string): string =>
      `outcome(fetch('${address}', { method: '${method}' }))`
    // Of its own origin, and of an allowed one, to a closed one.
    for (const [from, method] of [
      [`/moved?to=${other.origin}/pay`, 'GET'],
      [`${allowed.origin}/moved-307?to=${other.origin}/pay`, 'POST'],
      // To the workbench, where a component may only read.
      [`${allowed.origin}/moved-307?to=${own.origin}/pay`, 'POST'],
    ] as const) {
      const { result, seen, hits } = await onPage(send(from, method))
      expect(result).toMatch(/^TypeError/)
      expect([...hits.own, ...hits.other].filter((hit) => hit.includes(' /pay'))).toEqual([])
      const address = from.includes(`${own.origin}/pay`) ? '/pay' : `${other.origin}/pay`
      expect(seen).toContainEqual({ method, address, answer: 'closed' })
    }
    const read = await onPage(send(`${allowed.origin}/moved?to=${own.origin}/items`, 'GET'))
    expect(read.result).toBe('answered 200')
  })

  it('closes the beacon of a page that is going away', async () => {
    const { seen, hits } = await onPage(
      `(() => { addEventListener('pagehide', () => navigator.sendBeacon('${other.origin}/bye', 'secret')); setTimeout(() => location.assign('/next'), 20); return 'leaving' })()`,
    )
    expect(hits.own).toEqual(['GET /next'])
    expect(hits.other).toEqual([])
    expect(seen).toContainEqual({ method: 'POST', address: `${other.origin}/bye`, answer: 'closed' })
  })

  it('sends no WebRTC packet', async () => {
    const socket = createSocket('udp4')
    let packets = 0
    socket.on('message', () => (packets += 1))
    await new Promise<void>((ready) => socket.bind(0, '127.0.0.1', ready))
    const ask = `(async () => { const p = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${socket.address().port}' }] }); p.createDataChannel('x'); await p.setLocalDescription(await p.createOffer()); await new Promise((r) => setTimeout(r, 600)); return p.iceGatheringState })()`
    const { result } = await onPage(ask)
    socket.close()
    expect(result).toMatch(/^(gathering|complete)$/)
    expect(packets).toBe(0)
  })

  // No other request of the context has shown the password yet, so each of these is asked for it.
  it.each([
    ['fetch', (at: string) => `fetch('${at}/first')`, 'GET /first'],
    ['a fetch in a worker', (at: string) => inWorker(`fetch('${at}/first')`), 'GET /first'],
  ])('knows the password of the proxy when %s comes first', async (_name, script, request) => {
    const context = await browser.newContext()
    try {
      await guardRequests(context, rule, proxy)
      const page = await context.newPage()
      allowed.hits.length = 0
      await page.evaluate(`void (${script(allowed.origin)})`)
      await pause(500)
      expect(allowed.hits).toEqual([request])
    } finally {
      await context.close()
    }
  })

  it('knows it for an encrypted connection', async () => {
    const judged: string[] = []
    const spied = await startRequestProxy(rule, {})
    spied.judge = (method, url) => {
      judged.push(`${method} ${url.href}`)
      return 'refused'
    }
    const second = await chromium!.launch(spied.launch)
    try {
      const page = await (await second.newContext()).newPage()
      await page.evaluate(`fetch('https://api.example.invalid/pay').catch(() => {})`)
    } finally {
      await second.close()
      await spied.close()
    }
    expect(judged).toContain('CONNECT https://api.example.invalid/')
  })

  it('leaves an aborted request to the component that aborted it', async () => {
    const { result } = await onPage(
      `(() => { const c = new AbortController(); const sent = outcome(fetch('${other.origin}/slow', { signal: c.signal })); c.abort(); return sent })()`,
    )
    expect(result).toMatch(/^AbortError/)
  })

  it('answers from the page, before the guard, stay with the component', async () => {
    const { result, seen } = await onPage(
      `(() => { const real = window.fetch; window.fetch = async () => new Response('mock', { status: 201 }); return outcome(fetch('${other.origin}/items')) })()`,
    )
    expect(result).toBe('answered 201')
    expect(seen).toEqual([])
  })

  it.each([
    ['held', 'pending', ''],
    ['failed', 'TypeError', 'error, close 1006'],
  ] as const)('a check can have a request %s', async (answer, sent, socket) => {
    const page = await onPage(
      `Promise.all([outcome(fetch('/items')), outcome(fetch('${other.origin}/items')), heard(new WebSocket('${ws(other.origin)}/live'), ['open', 'error', 'close'])])`,
      () => answer,
    )
    const [mine, theirs, live] = page.result as [string, string, string]
    expect(mine).toContain(sent)
    expect(theirs).toContain(sent)
    expect(live).toBe(socket)
    expect([...page.hits.own, ...page.hits.other]).toEqual([])
    expect(page.seen.map((one) => one.answer)).toEqual([answer, answer, answer])
  })
})

/** A port the OS says is free: see `side-effects.test.ts`. */
async function freePort(): Promise<number> {
  const server = await countingServer()
  await server.close()
  return Number(new URL(server.origin).port)
}

const FIXTURE = resolve(import.meta.dirname, '../../verify/tests/fixtures/requests')

describe.skipIf(!chromium)('atlas verify-browser (real Chromium)', () => {
  let api: CountingServer
  const work: string[] = []
  beforeAll(async () => {
    api = await countingServer()
  })
  afterEach(() => {
    api.hits.length = 0
  })
  afterAll(async () => {
    await api.close()
    for (const dir of work) rmSync(dir, { recursive: true, force: true })
  })

  async function verify(config = ''): Promise<{
    summary: Awaited<ReturnType<typeof runBrowserVerify>>
    catalog: string
    workbench: string
    findingOf: (component: string) => string | undefined
  }> {
    const dir = mkdtempSync(join(import.meta.dirname, 'fixtures/run-'))
    work.push(dir)
    cpSync(FIXTURE, dir, { recursive: true })
    writeFileSync(join(dir, 'src/api.ts'), `export const API = '${api.origin}'\n`)
    writeFileSync(
      join(dir, 'atlas.config.ts'),
      `export default { projects: [{ name: 'Requests', dir: 'src' }], ${config} }\n`,
    )
    await runScan({ cwd: dir, mount: false })
    const port = await freePort()
    const summary = await runBrowserVerify({ cwd: dir, port, axe: false })
    const catalog = readFileSync(join(dir, 'atlas-catalog.json'), 'utf8')
    const { components } = JSON.parse(catalog) as {
      components: {
        name: string
        scenarios: {
          verify: { reactivityCoverage: { findings?: { code: string; message: string }[] } }
        }[]
      }[]
    }

    return {
      summary,
      catalog,
      workbench: `http://localhost:${port}/`,
      findingOf: (name) =>
        components
          .find((component) => component.name === name)
          ?.scenarios[0]?.verify.reactivityCoverage.findings?.find(
            ({ code }) => code === 'requests-suppressed',
          )?.message,
    }
  }

  it('sends nothing, reports what was closed, and leaves no component waiting', async () => {
    const { summary, catalog, findingOf } = await verify()
    expect(api.hits).toEqual([])
    expect(findingOf('LoadsOnMount')).toContain(`GET ${api.origin}/items`)
    expect(findingOf('PostsOnClick')).toContain(`POST ${api.origin}/pay`)
    expect(findingOf('CarelessPost')).toContain(`DELETE ${api.origin}/careless`)
    expect(findingOf('BeaconOnClick')).toContain(`POST ${api.origin}/beacon`)
    expect(findingOf('XhrOnClick')).toContain(`PUT ${api.origin}/upload`)
    expect(findingOf('SocketOnMount')).toContain(`WebSocket ${ws(api.origin)}/live`)
    expect(findingOf('CachedOnMount')).toContain(`GET ${api.origin}/session`)
    // Its own origin was read; only the write was closed.
    expect(findingOf('OwnOrigin')).toMatch(/: POST \/api\/save$/)
    expect(catalog).not.toContain('secret')
    expect(JSON.stringify(summary)).not.toContain('secret')
    expect(
      summary.suppressedRequests?.find(({ request }) => request === `POST ${api.origin}/pay`)
        ?.scenarios,
    ).toHaveLength(1)
    // Each reached its failure state: one still waiting for an answer keeps changing.
    expect(summary.unsettled).toEqual([])
    expect(summary.snapshotsFailed).toBe(0)
    expect(summary.coverageMeasured).toBe(summary.scenarios)
  }, 300_000)

  it('sends what the config allows', async () => {
    const { summary, findingOf } = await verify(`allowRequests: ['${api.origin}']`)
    const reached = new Set(api.hits.map((hit) => hit.split('?')[0]))
    expect([...reached].sort()).toEqual([
      'DELETE /careless',
      'GET /items',
      'GET /session',
      'POST /beacon',
      'POST /pay',
      'PUT /upload',
      'WebSocket /live',
    ])
    expect(summary.suppressedRequests?.map(({ request }) => request)).toEqual(['POST /api/save'])
    expect(findingOf('PostsOnClick')).toBeUndefined()
    expect(summary.unsettled).toEqual([])
  }, 300_000)

  it('asks the proxy for the workbench before anything else, which is where Chromium learns the password', async () => {
    const asked: string[] = []
    const { emit } = http.Server.prototype
    const spy = vi.spyOn(http.Server.prototype, 'emit').mockImplementation(function (this: http.Server, event, ...args) {
      const [request] = args as [http.IncomingMessage]
      // Only a proxy is asked to CONNECT, or for a whole address. Also what it then answers with a 407.
      if (event === 'connect' || (event === 'request' && request.url?.startsWith('http:'))) {
        asked.push(`${request.method} ${request.url}`)
      }

      return Reflect.apply(emit, this, [event, ...args])
    })
    try {
      const { workbench } = await verify()
      expect(asked[0]).toBe(`GET ${workbench}`)
    } finally {
      spy.mockRestore()
    }
  }, 300_000)

  const ws = (origin: string): string => origin.replace('http', 'ws')
})
