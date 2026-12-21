/**
 * Real-Chromium locks for hydrating a fallback the SERVER rendered (#5185):
 * a `NotFoundBoundary` (alone, inside an `<ErrorBoundary>`, around one) and a
 * route's error page. Hydration adopts the server's nodes: the same elements
 * stay, what the visitor typed and the focus survive, the children that failed
 * on the server do not run again, and nothing is logged as an error (a
 * `notFound()` is not one).
 *
 * `renderToString` does not run in the page, so each server HTML below is
 * exactly what it emits for the same `h()` tree in development (regenerate it
 * if the SSR shape changes).
 */
import { ErrorBoundary, h } from '@pyreon/core'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { hydrateRoot, onHydrationMismatch } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRouter, NotFoundBoundary, notFound, RouterProvider, RouterView } from '../index'
import { setActiveRouter } from '../router'

const NF_FALLBACK = '<div class="nf"><input id="q" /><p>gone</p></div>'

let errorSpy: ReturnType<typeof vi.spyOn>
let host: HTMLElement

beforeEach(() => {
  errorSpy = vi.spyOn(console, 'error')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  errorSpy.mockRestore()
  host.remove()
  setActiveRouter(null)
})

/**
 * Put the server HTML in, type into the fallback's input and focus it, then
 * hydrate `view`: the input must be the very same node, keep its value and
 * the focus, with no mismatch and no console.error.
 */
function hydrateTyped(serverHtml: string, inputId: string, view: () => VNodeChild): () => void {
  host.innerHTML = serverHtml
  const input = host.querySelector<HTMLInputElement>(`#${inputId}`)!
  input.value = 'typed'
  input.focus()
  const mismatches: unknown[] = []
  const off = onHydrationMismatch((ctx) => mismatches.push(ctx))
  const dispose = hydrateRoot(host, view())
  off()

  expect(mismatches).toEqual([])
  expect(host.querySelector(`#${inputId}`)).toBe(input)
  expect(input.value).toBe('typed')
  expect(document.activeElement).toBe(input)
  expect(host.innerHTML).not.toContain('pyreon-eb')
  expect(errorSpy).not.toHaveBeenCalled()

  return dispose
}

describe('hydrating a server-rendered NotFoundBoundary fallback (real Chromium)', () => {
  let goneRuns = 0
  const Gone: ComponentFn = () => {
    goneRuns++
    return notFound()
  }
  const fallback = () => h('div', { class: 'nf' }, h('input', { id: 'q' }), h('p', null, 'gone'))
  const ebFallback = (err: unknown) => h('p', { class: 'eb' }, String(err))

  beforeEach(() => {
    goneRuns = 0
  })

  it('alone: adopts the fallback, the throwing child does not run again', () => {
    const dispose = hydrateTyped(
      `<main><!--$--><!--pyreon-eb:Error:Not%20Found-->${NF_FALLBACK}<!--/$--></main>`,
      'q',
      () => h('main', null, h(NotFoundBoundary, { fallback }, h(Gone, null))),
    )
    expect(goneRuns).toBe(0)
    dispose()
  })

  it('inside an <ErrorBoundary>: adopts the fallback, the throwing child does not run again', () => {
    const dispose = hydrateTyped(
      `<main><!--$--><!--$--><!--pyreon-eb:Error:Not%20Found-->${NF_FALLBACK}<!--/$--><!--/$--></main>`,
      'q',
      () => h('main', null, h(ErrorBoundary, { fallback: ebFallback }, h(NotFoundBoundary, { fallback }, h(Gone, null)))),
    )
    expect(goneRuns).toBe(0)
    expect(host.querySelector('p.eb')).toBeNull()
    dispose()
  })

  it('around an <ErrorBoundary>: adopts the fallback, the throwing child does not run again', () => {
    const dispose = hydrateTyped(
      `<main><!--$--><!--pyreon-eb:Error:Not%20Found-->${NF_FALLBACK}<!--/$--></main>`,
      'q',
      () => h('main', null, h(NotFoundBoundary, { fallback }, h(ErrorBoundary, { fallback: ebFallback }, h(Gone, null)))),
    )
    expect(goneRuns).toBe(0)
    expect(host.querySelector('p.eb')).toBeNull()
    dispose()
  })
})

describe("hydrating a server-rendered route error page (real Chromium)", () => {
  it('adopts the error page, the failed page does not run again', async () => {
    let pageRuns = 0
    const Boom: ComponentFn = () => {
      pageRuns++
      throw new Error('page failed')
    }
    const ErrorPage: ComponentFn = (props) =>
      h('div', { class: 'route-error' }, h('input', { id: 'r' }), h('p', null, (props as { error: Error }).error.message))
    const router = createRouter({ routes: [{ path: '/', component: Boom, errorComponent: ErrorPage }], mode: 'memory' })
    await router.isReady()
    const dispose = hydrateTyped(
      '<main><div data-pyreon-router-view><!--$--><!--pyreon-eb:Error:page%20failed--><div class="route-error"><input id="r" /><p>page failed</p></div><!--/$--></div></main>',
      'r',
      () => h(RouterProvider, { router }, h('main', null, h(RouterView, null))),
    )
    expect(pageRuns).toBe(0)
    expect(host.querySelector('.route-error p')?.textContent).toBe('page failed')
    dispose()
    router.destroy()
  })
})
