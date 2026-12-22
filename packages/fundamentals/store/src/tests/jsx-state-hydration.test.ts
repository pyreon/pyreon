// @vitest-environment happy-dom
/**
 * JSX in store state, from the server render to the hydrated page. JSON cannot
 * carry JSX. A field with JSX that nobody wrote is not sent: the store's setup
 * creates the same JSX in the browser. A field that was written during the
 * render is sent, with `null` for its JSX.
 */
import type { ComponentFn, VNodeChildAtom } from '@pyreon/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const TEMPLATE = '<!DOCTYPE html><html><body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>'
const g = globalThis as Record<string, unknown>
const strip = (html: string): string => html.replace(/<!--[^>]*-->/g, '')

interface Ui {
  rows: { name: string; icon: VNodeChildAtom }[]
  badge: VNodeChildAtom
}

/** `<b>text</b>` as one side creates it: a VNode, or the server's compiled HTML. */
type Icon = (text: string) => VNodeChildAtom

/** What the store's setup creates, and what the page's render writes to it. */
interface Case {
  setup: (icon: Icon) => Ui
  write?: (icon: Icon) => Partial<Ui>
}

/** One side's own copy of the framework, the store and the page: the server and the browser each load theirs. */
async function load({ setup, write }: Case, compiled = false) {
  vi.resetModules()
  const { h } = await import('@pyreon/core')
  const { signal } = await import('@pyreon/reactivity')
  const { _ssr } = await import('@pyreon/runtime-server')
  const { defineStore } = await import('../index')
  const icon: Icon = (text) => (compiled ? (_ssr([`<b>${text}</b>`]) as unknown as VNodeChildAtom) : h('b', null, text))
  const useUi = defineStore('ui', () => {
    const { rows, badge } = setup(icon)

    return { rows: signal(rows), badge: signal(badge) }
  })
  const Page: ComponentFn = () => {
    const ui = useUi()
    if (write) ui.patch(write(icon))
    const { rows, badge } = ui.store

    return h('main', null, h('p', null, () => badge()), h('ul', null, () => rows().map((r) => h('li', null, r.name, r.icon))))
  }

  return { h, Page }
}

/** Render the page on the server, then load it in the browser: the app's markup before and after hydration. */
async function visit(server: Case, compiled: boolean): Promise<{ painted: string; hydrated: string }> {
  const { h, Page } = await load(server, compiled)
  const { RouterView } = await import('@pyreon/router')
  const { createHandler } = await import('@pyreon/server')
  const handler = createHandler({
    App: () => h(RouterView, null),
    routes: [{ path: '/', component: Page }],
    template: TEMPLATE,
    clientEntry: false,
  })
  const page = new DOMParser().parseFromString(await (await handler(new Request('http://x/'))).text(), 'text/html')
  const markup = page.querySelector('main')!.outerHTML

  // The server's copy of the framework read the queue of this one global
  // object too. A browser starts without it: the page's scripts run first.
  delete g.__PYREON_TRANSFER__
  document.body.innerHTML = `<div id="app">${markup}</div>`
  for (const script of Array.from(page.querySelectorAll('script'))) new Function('self', script.textContent!)(globalThis)
  const client = await load({ setup: server.setup })
  const { hydrateRoot } = await import('@pyreon/runtime-dom')
  const app = document.getElementById('app')!
  const dispose = hydrateRoot(app, client.h(client.Page, null))
  const hydrated = strip(app.innerHTML)
  dispose()

  return { painted: strip(markup), hydrated }
}

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}))

afterEach(() => {
  document.body.innerHTML = ''
  delete g.__PYREON_TRANSFER__
  vi.restoreAllMocks()
})

describe.each([
  ['from h()', false],
  ['compiled for the server', true],
])('JSX in store state after hydration: %s', (_name, compiled) => {
  it('created by the setup and never written: the browser keeps its own', async () => {
    const setup: Case['setup'] = (icon) => ({ rows: [{ name: 'a', icon: icon('1') }, { name: 'z', icon: null }], badge: icon('2') })
    const html = '<main><p><b>2</b></p><ul><li>a<b>1</b></li><li>z</li></ul></main>'
    expect(await visit({ setup }, compiled)).toEqual({ painted: html, hydrated: html })
  })

  it('written during render: the data arrives, with nothing in the place of the JSX', async () => {
    const setup: Case['setup'] = () => ({ rows: [], badge: 'setup' })
    const write: Case['write'] = (icon) => ({ rows: [{ name: 'a', icon: icon('1') }, { name: 'z', icon: null }], badge: icon('2') })
    expect(await visit({ setup, write }, compiled)).toEqual({
      painted: '<main><p><b>2</b></p><ul><li>a<b>1</b></li><li>z</li></ul></main>',
      hydrated: '<main><p></p><ul><li>a</li><li>z</li></ul></main>',
    })
  })
})
