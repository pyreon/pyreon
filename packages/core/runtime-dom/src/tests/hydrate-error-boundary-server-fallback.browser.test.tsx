/**
 * Real-Chromium lock for #5185 (the happy-dom specs with the real
 * `renderToString` and compiler are in
 * `hydrate-error-boundary-server-fallback.test.tsx`). `renderToString` does not
 * run in the page, so the server HTML below is exactly what it emits for the
 * same `h()` tree (regenerate it if the SSR shape changes): the boundary's
 * children threw on the server, which rendered the fallback in a range opened
 * by the `pyreon-eb` marker.
 */
import { ErrorBoundary, h } from '@pyreon/core'
import type { ComponentFn } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot, onHydrationMismatch } from '@pyreon/runtime-dom'
import { describe, expect, it } from 'vitest'

const SERVER_HTML =
  '<main><h1>title</h1><!--$--><!--pyreon-eb:Error:boom--><p class="fb">failed: Error: boom<button>retry</button></p><!--/$--></main>'

describe('hydrating a server-rendered <ErrorBoundary> fallback (real Chromium)', () => {
  it('adopts the server fallback nodes, reports no mismatch, and reset() renders the children', () => {
    const healthy = signal(false)
    let childRuns = 0
    const Flaky: ComponentFn = () => {
      childRuns++
      if (!healthy.peek()) throw new Error('boom')
      return h('b', null, 'recovered')
    }
    const view = h(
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

    const host = document.createElement('div')
    host.innerHTML = SERVER_HTML
    document.body.appendChild(host)
    const serverP = host.querySelector('p.fb')
    const serverButton = host.querySelector('button')
    const mismatches: unknown[] = []
    const off = onHydrationMismatch((ctx) => mismatches.push(ctx))
    const dispose = hydrateRoot(host, view)

    expect(mismatches).toEqual([])
    expect(childRuns).toBe(0)
    // The very nodes the server sent, now live.
    expect(host.querySelector('p.fb')).toBe(serverP)
    expect(host.querySelector('button')).toBe(serverButton)
    expect(host.innerHTML).not.toContain('pyreon-eb')

    healthy.set(true)
    serverButton?.click()
    expect(host.querySelector('b')?.textContent).toBe('recovered')
    expect(host.querySelector('p.fb')).toBeNull()
    expect(childRuns).toBe(1)

    off()
    dispose()
    host.remove()
  })
})
