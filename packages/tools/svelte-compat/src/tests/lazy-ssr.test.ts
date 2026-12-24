/**
 * A `@pyreon/core` `lazy()` rendered through svelte-compat's `jsx()` is WRAPPED
 * like any other component. The wrapper forwarded `__loading` (so `<Suspense>`
 * could pick its fallback) but not `__load`, so `@pyreon/runtime-server` could
 * not see a still-loading chunk to wait for — the server rendered the
 * fallback forever instead of the content.
 */
import type { ComponentFn } from '@pyreon/core'
import { h, lazy } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { Suspense } from '../index'
import { jsx } from '../jsx-runtime'

/** `jsx()` takes an untyped-props `ComponentFn`; the typed test components are narrower. */
const asType = (c: unknown): ComponentFn => c as ComponentFn

const tick = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms))

const suspended = (L: ComponentFn<{ who: string }>, who: string) =>
  jsx(asType(Suspense), { fallback: jsx('i', { class: 'fb', children: 'loading' }), children: jsx(asType(L), { who }) })

describe('svelte-compat jsx() — a lazy() reaching the compat wrapper', () => {
  it('forwards __load as well as __loading, so the server waits for the chunk', async () => {
    const L = lazy<{ who: string }>(
      () =>
        new Promise((r) =>
          setTimeout(() => r({ default: (p) => h('p', { class: 'q' }, `core:${p.who}`) }), 20),
        ),
    )
    const html = await renderToString(suspended(L, 'k'))
    expect(html).toContain('<p class="q">core:k</p>')
    expect(html).not.toContain('loading')
  })
})

// #5458: the second <Suspense> used to load again because the first had shown
// the failure, without end.
describe('svelte-compat jsx(): a lazy() that fails to load', () => {
  it.each([2, 3])('%i <Suspense> on one page load it once', async (places) => {
    let calls = 0
    const Broken = lazy<{ who: string }>(() => (++calls > 50 ? new Promise(() => {}) : Promise.reject(new Error('offline'))))
    const err = spyOnErrors()
    const c = document.createElement('div')
    document.body.appendChild(c)
    const dispose = mount(jsx('div', { children: Array.from({ length: places }, () => suspended(Broken, 'k')) }), c)
    await tick(20)
    expect(calls).toBe(1)
    expect(c.querySelector('.fb')).toBeNull()
    dispose()
    c.remove()
    err.mockRestore()
  })
})
