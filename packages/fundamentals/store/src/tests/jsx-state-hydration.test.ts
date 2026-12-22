// @vitest-environment happy-dom
/**
 * JSX in store state, from the server render to the hydrated page. JSON cannot
 * carry JSX, so inside a field it arrives as `null` and the rest of the field
 * arrives; a field that is JSX itself keeps the value of the store's setup.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { _ssr } from '@pyreon/runtime-server'
import { afterEach, describe, expect, it, vi } from 'vitest'

const TEMPLATE = '<!DOCTYPE html><html><body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>'
const g = globalThis as Record<string, unknown>
const strip = (html: string): string => html.replace(/<!--[^>]*-->/g, '')

interface Row {
  name: string
  icon: VNodeChild
}

/** The page over a fresh copy of the framework, as the server and the browser each load their own. */
async function loadPage(fill?: (h: typeof import('@pyreon/core').h) => { rows: Row[]; badge: VNodeChild }) {
  vi.resetModules()
  const { h } = await import('@pyreon/core')
  const { signal } = await import('@pyreon/reactivity')
  const { defineStore } = await import('../index')
  const useUi = defineStore('ui', () => ({ rows: signal<Row[]>([]), badge: signal<VNodeChild>('setup') }))
  const Page: ComponentFn = () => {
    const ui = useUi()
    if (fill) ui.patch(fill(h))
    const { rows, badge } = ui.store

    return h('main', null, h('p', null, () => badge()), h('ul', null, () => rows().map((r) => h('li', null, r.name, r.icon))))
  }

  return { h, Page, useUi }
}

afterEach(() => {
  document.body.innerHTML = ''
  delete g.__PYREON_TRANSFER__
  vi.restoreAllMocks()
})

describe('JSX in store state after hydration', () => {
  it.each([
    ['from h()', (h: typeof import('@pyreon/core').h) => h('b', null, '1')],
    ['compiled for the server', () => _ssr(['<b>1</b>']) as unknown as VNodeChild],
  ])('%s: the list keeps its rows, and the field that is JSX keeps its setup value', async (_name, icon) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const server = await loadPage((h) => ({ rows: [{ name: 'a', icon: icon(h) }, { name: 'z', icon: null }], badge: icon(h) }))
    const { RouterView } = await import('@pyreon/router')
    const { createHandler } = await import('@pyreon/server')
    const handler = createHandler({
      App: () => server.h(RouterView, null),
      routes: [{ path: '/', component: server.Page }],
      template: TEMPLATE,
      clientEntry: false,
    })
    const page = new DOMParser().parseFromString(await (await handler(new Request('http://x/'))).text(), 'text/html')
    const markup = page.querySelector('main')!.outerHTML
    expect(strip(markup)).toBe('<main><p><b>1</b></p><ul><li>a<b>1</b></li><li>z</li></ul></main>')

    // The browser: the page's script runs, then the entry loads and hydrates.
    document.body.innerHTML = `<div id="app">${markup}</div>`
    for (const script of Array.from(page.querySelectorAll('script'))) new Function('self', script.textContent!)(globalThis)
    const { h, Page, useUi } = await loadPage()
    const { hydrateRoot } = await import('@pyreon/runtime-dom')
    const app = document.getElementById('app')!
    const dispose = hydrateRoot(app, h(Page, null))
    expect(useUi().state).toEqual({ rows: [{ name: 'a', icon: null }, { name: 'z', icon: null }], badge: 'setup' })
    expect(strip(app.innerHTML)).toBe('<main><p>setup</p><ul><li>a</li><li>z</li></ul></main>')
    dispose()
  })
})
