/** A name that no attribute can have, as a column of a table export gives it: both renderers leave it out and render the rest. */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hydrateRoot, mount } from '../index'
import { backends, evalApp } from './_compiled-app'

const NAMES = ['first name', 'km/h', 'a=b', '"quoted"', '']

const visible = (html: string) => html.replace(/<!--.*?-->/g, '')

let warn: ReturnType<typeof vi.spyOn>
let error: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  error = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  const reported = error.mock.calls
  vi.restoreAllMocks()
  if (reported.length > 0) throw new Error(`console.error was called: ${JSON.stringify(reported)}`)
})

/** `node` in a new container, and how to end it. */
function shown(node: Parameters<typeof mount>[0]) {
  const root = document.createElement('div')

  return { root, stop: mount(node, root) }
}

describe('an attribute name that no attribute can have', () => {
  it.each(NAMES)('%j is left out, on the client as on the server', async (name) => {
    const row = () => h('ul', null, h('li', { id: 'a', [name]: 'Ada', title: 't' }, 'one'), h('li', null, 'two'))
    const { root, stop } = shown(row())
    expect(root.innerHTML).toBe('<ul><li id="a" title="t">one</li><li>two</li></ul>')
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(`Left out the attribute "${name}"`))
    expect(visible(await renderToString(row()))).toBe(root.innerHTML)
    stop()
  })

  it('an accessor under such a name is not called, and the others follow their signals', () => {
    const title = signal('one')
    const read = vi.fn(() => title())
    const { root, stop } = shown(h('p', { 'first name': read, title: () => title() }))
    title.set('two')
    expect(root.innerHTML).toBe('<p title="two"></p>')
    expect(read).not.toHaveBeenCalled()
    stop()
  })

  it('hydration keeps the element of the server', async () => {
    const row = () => h('p', { 'first name': 'Ada', title: () => 't' }, 'text')
    const root = document.createElement('div')
    root.innerHTML = await renderToString(row())
    const p = root.firstElementChild
    const stop = hydrateRoot(root, row())
    expect(root.firstElementChild).toBe(p)
    expect(visible(root.innerHTML)).toBe('<p title="t">text</p>')
    stop()
  })

  describe.each(backends)('compiled, %s', (_name, compile) => {
    const LIST = 'const App = () => <ul>{rows.map((row) => <li {...row}>{row.id}</li>)}</ul>'
    const rows = [{ id: 'a', 'first name': 'Ada' }, { id: 'b', 'first name': 'Bob' }]
    const HTML = '<ul><li id="a">a</li><li id="b">b</li></ul>'

    it('a spread in a list', () => {
      const { root, stop } = shown(h(evalApp(compile(LIST, 'client'), { rows }) as never, null))
      expect(visible(root.innerHTML)).toBe(HTML)
      stop()
    })

    it.each(['server', 'templates'] as const)('the same from the server (%s), hydrated', async (target) => {
      const root = document.createElement('div')
      root.innerHTML = await renderToString(h(evalApp(compile(LIST, target), { rows }) as never, null))
      expect(visible(root.innerHTML)).toBe(HTML)
      const items = [...root.querySelectorAll('li')]
      const stop = hydrateRoot(root, h(evalApp(compile(LIST, 'client'), { rows }) as never, null))
      expect([...root.querySelectorAll('li')].every((li, i) => li === items[i])).toBe(true)
      expect(visible(root.innerHTML)).toBe(HTML)
      stop()
    })

    it('a spread that changes: such a name can come and go', () => {
      const data = signal<Record<string, string>>({ title: 'one' })
      const { root, stop } = shown(h(evalApp(compile('const App = () => <p {...data()}>x</p>', 'client', ['data']), { data }) as never, null))
      data.set({ title: 'two', 'first name': 'Ada' })
      expect(visible(root.innerHTML)).toBe('<p title="two">x</p>')
      data.set({ title: 'three' })
      expect(visible(root.innerHTML)).toBe('<p title="three">x</p>')
      stop()
    })
  })
})
