// @vitest-environment node
//
// Routes generated from a real folder (zero's fs-router, server graph). A
// page that exports a `guard` or a `loader` is imported by that guard /
// loader, which runs BEFORE its lazy component, i.e. by the first request
// that reaches it. On Node a module first imported during a request
// evaluates inside that request's async context, so the page's top-level
// `registerErrorHandler` / `setSSRColorModeDefault` was request 1's only. The
// generated server routes load route modules outside the request
// (`__pyreonLoadOutside`), while the guard / loader CALL stays in it.
import { writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { reportError } from '@pyreon/core'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { generateRouteModuleFromRoutes, scanRouteFilesWithExports } from '../fs-router'
import { createServer } from '../server'
import { setSSRColorModeDefault } from '../color-mode'

const dir = join(__dirname, 'fixture-lazy-guard', 'routes')
const generated = join(__dirname, 'fixture-lazy-guard', 'generated-routes.ts')

afterAll(() => {
  rmSync(generated, { force: true })
  setSSRColorModeDefault('light')
})

describe('generated server routes load route modules outside the request', () => {
  it('a guarded page with a loader, a server-loader page, a search page and a data-endpoint-only page: three requests each', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const scanned = await scanRouteFilesWithExports(dir)
    const code = generateRouteModuleFromRoutes(scanned, dir, { serverLoaders: true })
    expect(code).toContain('__pyreonLoadOutside(() => import(')
    // The client graph emits plain imports (no helper, no bytes).
    expect(generateRouteModuleFromRoutes(scanned, dir, { serverLoaders: false })).not.toContain('__pyreonLoadOutside')
    writeFileSync(generated, code)
    const { routes } = (await import(generated)) as { routes: never[] }
    const handler = createServer({ routes, config: { mode: 'ssr', ssr: { mode: 'string' } } })
    const hits = ((globalThis as { __lazyGuardHits__?: string[] }).__lazyGuardHits__ ??= [])

    const bodies: string[] = []
    for (let i = 0; i < 3; i++) {
      const res = await handler(new Request('http://x/'))
      const html = await res.text()
      bodies.push((html.match(/<p>[^<]*<\/p>/) ?? [''])[0]!)
    }
    for (let i = 0; i < 3; i++) await (await handler(new Request('http://x/srv'))).text()
    // search (loaded by the router's prepare step, before the guard)
    for (let i = 0; i < 3; i++) await (await handler(new Request('http://x/vs?q=1'))).text()
    // The data endpoint is the first (and only) thing that loads this page.
    const data: (string | null)[] = []
    for (let i = 0; i < 3; i++) {
      const res = await handler(new Request('http://x/_pyreon/data?path=%2Fvsdata%3Fq%3D1'))
      data.push(`${res.status} ${res.headers.get('cache-control')}`)
      await res.text()
    }
    expect(data).toEqual(Array(3).fill('200 private, no-store'))
    expect(bodies).toEqual(['<p>theme=dark</p>', '<p>theme=dark</p>', '<p>theme=dark</p>'])

    hits.length = 0
    reportError({ component: 'after', phase: 'render', error: new Error('after'), timestamp: 0 })
    expect(hits.sort()).toEqual(['layout:after', 'page:after', 'srv:after', 'vs:after', 'vsdata:after'])
  })
})
