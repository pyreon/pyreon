/** A field name of data that the browser refuses as the name of an attribute: the element is rendered without it. */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hydrateRoot, mount } from '../index'
import { backends, evalApp } from './_compiled-app'

// What every browser refuses, and what only the ones refuse that keep to the names of XML (Baseline 2024).
const ALWAYS = ['first name', '']
const BY_XML = ['2024', '1st', 'price(EUR)', '50%', 'a,b', 'co2+']

const visible = (html: string) => html.replace(/<!--.*?-->/g, '')

let warn: ReturnType<typeof vi.spyOn>
let error: ReturnType<typeof vi.spyOn>

/** `setAttribute` that throws `failure(name)` when there is one. */
function refuse(failure: (name: string) => Error | undefined) {
  const real = Element.prototype.setAttribute
  vi.spyOn(Element.prototype, 'setAttribute').mockImplementation(function (this: Element, name: string, value: string) {
    const thrown = failure(name)
    if (thrown) throw thrown
    real.call(this, name, value)
  })
}

const refuseByXml = () =>
  refuse((name) => (/^[A-Za-z_:][\w:.-]*$/.test(name) ? undefined : new DOMException(`'${name}' is not a valid attribute name.`, 'InvalidCharacterError')))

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

const list = (name: string) => h('ul', null, h('li', { id: 'a', [name]: 'Ada', title: 't' }, 'one'), h('li', null, 'two'))
const LIST_HTML = '<ul><li id="a" title="t">one</li><li>two</li></ul>'

describe('an attribute name that the browser refuses', () => {
  it.each(ALWAYS)('%j is left out, on the client as on the server', async (name) => {
    const { root, stop } = shown(list(name))
    expect(root.innerHTML).toBe(LIST_HTML)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(`Left out the attribute "${name}"`))
    expect(visible(await renderToString(list(name)))).toBe(LIST_HTML)
    stop()
  })

  it.each(BY_XML)('%j is left out where the names of XML count, and written where not', (name) => {
    const now = shown(list(name))
    expect(now.root.querySelector('li')?.getAttribute(name)).toBe('Ada')
    expect(warn).not.toHaveBeenCalled()
    now.stop()
    refuseByXml()
    const { root, stop } = shown(list(name))
    expect(root.innerHTML).toBe(LIST_HTML)
    expect(warn).toHaveBeenCalledTimes(1)
    stop()
  })

  it.each([true, () => true, () => 'text', { toString: () => 'text' }])('whatever the value is (%s), also on an SVG element', (value) => {
    refuseByXml()
    const { root, stop } = shown(h('p', { '2024': value }, h('svg', { '2024': value, id: 'a' })))
    expect(root.innerHTML).toBe('<p><svg id="a"></svg></p>')
    stop()
  })

  it('the attributes beside it follow their signals', () => {
    const title = signal('one')
    const { root, stop } = shown(h('p', { 'first name': () => title(), title: () => title() }))
    title.set('two')
    expect(root.innerHTML).toBe('<p title="two"></p>')
    stop()
  })

  it.each(['first name', '2024'])('hydration keeps the element of the server (%s)', async (name) => {
    const row = () => h('p', { [name]: 'Ada', title: () => 't' }, 'text')
    const root = document.createElement('div')
    root.innerHTML = await renderToString(row())
    const p = root.firstElementChild
    refuseByXml()
    const stop = hydrateRoot(root, row())
    expect(root.firstElementChild).toBe(p)
    expect(p?.getAttribute('title')).toBe('t')
    expect(p?.textContent).toBe('text')
    stop()
  })

  describe.each(backends)('compiled, %s', (_name, compile) => {
    const LIST = 'const App = () => <ul>{rows.map((row) => <li {...row}>{row.id}</li>)}</ul>'
    const rows = [{ id: 'a', '2024': 'Ada', 'first name': 'Ada' }, { id: 'b', '2024': 'Bob', 'first name': 'Bob' }]
    const HTML = '<ul><li id="a">a</li><li id="b">b</li></ul>'

    it('a spread in a list', () => {
      refuseByXml()
      const { root, stop } = shown(h(evalApp(compile(LIST, 'client'), { rows }) as never, null))
      expect(visible(root.innerHTML)).toBe(HTML)
      stop()
    })

    it.each(['server', 'templates'] as const)('the same from the server (%s), hydrated', async (target) => {
      const root = document.createElement('div')
      root.innerHTML = await renderToString(h(evalApp(compile(LIST, target), { rows }) as never, null))
      const items = [...root.querySelectorAll('li')]
      expect(items.map((li) => li.id)).toEqual(['a', 'b'])
      refuseByXml()
      const stop = hydrateRoot(root, h(evalApp(compile(LIST, 'client'), { rows }) as never, null))
      expect([...root.querySelectorAll('li')].every((li, i) => li === items[i])).toBe(true)
      expect(items.map((li) => li.textContent)).toEqual(['a', 'b'])
      stop()
    })

    it('a spread that changes: such a name can come and go', () => {
      refuseByXml()
      const data = signal<Record<string, string>>({ title: 'one' })
      const { root, stop } = shown(h(evalApp(compile('const App = () => <p {...data()}>x</p>', 'client', ['data']), { data }) as never, null))
      data.set({ title: 'two', '2024': 'Ada' })
      expect(visible(root.innerHTML)).toBe('<p title="two">x</p>')
      data.set({ title: 'three' })
      expect(visible(root.innerHTML)).toBe('<p title="three">x</p>')
      stop()
    })
  })
})

describe('every other error comes through', () => {
  it('a TypeError of `setAttribute`', () => {
    refuse((name) => (name === 'data-x' ? new TypeError('This document requires a trusted value.') : undefined))
    expect(() => shown(h('p', { 'data-x': 'text' }))).toThrow('requires a trusted value')
  })

  it.each([new RangeError('no text'), undefined])('what a value throws when it is asked for its text (%s)', (thrown) => {
    const value = {
      toString() {
        throw thrown
      },
    }
    const caught = vi.fn()
    try {
      shown(h('p', { 'data-x': value }))
    } catch (reason) {
      caught(reason)
    }
    expect(caught).toHaveBeenCalledWith(thrown)
  })
})
