/**
 * #5185: an `<ErrorBoundary>` whose children failed during the SERVER render is
 * rendered there as its fallback, in a range opened by a marker comment.
 * Hydration starts the boundary in its error state, so it ADOPTS the server's
 * fallback nodes (no mismatch, no re-run of the failing children), and the
 * fallback's `reset()` renders the children again. Real `renderToString` on
 * the server side, h() and the real compiler.
 */
import { transformJSX } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import { ErrorBoundary, Fragment, h } from '@pyreon/core'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { query } from '@pyreon/test-utils'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as dom from '../index'
import { hydrateRoot, onHydrationMismatch } from '../index'

const mismatches: unknown[] = []
let offMismatch: (() => void) | undefined

function hydrate(html: string, view: () => VNodeChild): { host: HTMLElement; dispose: () => void } {
  const host = document.createElement('div')
  host.innerHTML = html
  document.body.appendChild(host)
  offMismatch = onHydrationMismatch((ctx) => mismatches.push(ctx))
  const dispose = hydrateRoot(host, view() as never)

  return {
    host,
    dispose: () => {
      dispose()
      host.remove()
    },
  }
}

afterEach(() => {
  offMismatch?.()
  mismatches.length = 0
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

/** A child that throws on the server and, once `healthy` is set, renders on the client. */
function setup() {
  const healthy = signal(false)
  let childRuns = 0
  const Flaky: ComponentFn = () => {
    childRuns++
    if (!healthy.peek()) throw new Error('boom')
    return h('b', null, 'recovered')
  }
  const view = () =>
    h(
      'main',
      null,
      h('h1', null, 'title'),
      h(
        ErrorBoundary,
        {
          fallback: (err: unknown, reset: () => void) =>
            h('p', { class: 'fb' }, `failed: ${String(err)}`, h('button', { onClick: reset }, 'retry')),
        },
        h(Flaky, null),
      ),
    )

  return { healthy, view, runs: () => childRuns }
}

describe('hydrating a server-rendered <ErrorBoundary> fallback', () => {
  it('adopts the fallback nodes with no mismatch and without re-running the failed child', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { view, runs, healthy } = setup()
    const html = await renderToString(view() as never)
    expect(html).toContain('<!--pyreon-eb:Error:boom-->')
    expect(runs()).toBe(1)

    const { host, dispose } = hydrate(html, view)
    const fb = host.querySelector('p.fb')
    expect(fb?.textContent).toBe('failed: Error: boomretry')
    expect(mismatches).toEqual([])
    expect(runs()).toBe(1)
    expect(host.innerHTML).not.toContain('pyreon-eb')

    // reset() renders the children again.
    healthy.set(true)
    query(host, 'button').click()
    expect(host.querySelector('b')?.textContent).toBe('recovered')
    expect(host.querySelector('p.fb')).toBeNull()
    expect(runs()).toBe(2)
    dispose()
  })

  it('production: the fallback receives the same generic error on both sides', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const { view } = setup()
    const html = await renderToString(view() as never)
    expect(html).not.toContain('boom')
    const { host, dispose } = hydrate(html, view)
    expect(host.querySelector('p.fb')?.textContent).toContain('[Pyreon] This part of the page failed to render on the server.')
    expect(mismatches).toEqual([])
    dispose()
  })

  it('a boundary whose children rendered on the server hydrates them as before', async () => {
    const { view, healthy, runs } = setup()
    healthy.set(true)
    const html = await renderToString(view() as never)
    expect(html).not.toContain('pyreon-eb')
    const { host, dispose } = hydrate(html, view)
    expect(host.querySelector('b')?.textContent).toBe('recovered')
    expect(mismatches).toEqual([])
    expect(runs()).toBe(2)
    dispose()
  })

  it('compiled JSX (real transformJSX, client and SSR) adopts the server fallback', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const DEPS: Record<string, unknown> = {
      ...Object.fromEntries(Object.entries(dom).filter(([k]) => k.startsWith('_'))),
      ...Object.fromEntries(Object.entries(core).filter(([k]) => k.startsWith('_'))),
      h,
      Fragment,
      ErrorBoundary,
    }
    const lower = (code: string) =>
      transformSync(code.replace(/^import[^\n]*\n/gm, '').replace(/^export\s+/gm, ''), {
        loader: 'jsx',
        jsx: 'transform',
        jsxFactory: 'h',
        jsxFragment: 'Fragment',
      }).code
    const src = `
      function Boom() { throw new Error('boom') }
      function App() {
        return <section><h2>head</h2><ErrorBoundary fallback={(e) => <p class="fb">{String(e)}</p>}><Boom /></ErrorBoundary></section>
      }`
    const compile = (ssr: boolean) => {
      const { code } = transformJSX(src, 'case.tsx', ssr ? { ssr: true } : {})
      return new Function(...Object.keys(DEPS), `${lower(code)}\nreturn App`)(...Object.values(DEPS)) as ComponentFn
    }
    const html = await renderToString(h(compile(true), null))
    expect(html).toContain('<!--pyreon-eb:Error:boom--><p class="fb">Error: boom</p>')
    const App = compile(false)
    const { host, dispose } = hydrate(html, () => h(App, null))
    expect(host.querySelector('p.fb')?.textContent).toBe('Error: boom')
    expect(host.querySelector('h2')?.textContent).toBe('head')
    expect(mismatches).toEqual([])
    dispose()
  })
})
