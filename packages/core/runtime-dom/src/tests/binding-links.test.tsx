/**
 * DOM→signal links for NON-text bindings and multi-signal text (#4446 item 3).
 *
 * `nodesForElement` used to see only `_bindText`'s direct tier. Attribute,
 * class, style and property bindings, and text that reads more than one
 * signal, are linked through the binding-label frame: the DOM setters report
 * the node they write during the binding's first run, and the binding's
 * sources are its upstream edges in the reactive graph.
 *
 * The source goes through the REAL compiler, once per backend (the native
 * binary when it loads, and the JS backend), because the shapes under test
 * (`_bindDirect`, combined `_bind`, `renderEffect`, `bindPolymorphicText`,
 * `_fuse`) only exist in compiled output.
 */
import { transformJSX, transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import { jsx, jsxs } from '@pyreon/core/jsx-runtime'
import * as reactivity from '@pyreon/reactivity'
import { __resetReactiveDevtoolsForTesting } from '@pyreon/reactivity/internal'
import { transformSync } from 'esbuild'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as runtimeDom from '../index'
import { _bindDirect, _bindText, _setChild, _setChildAt, _tpl } from '../template'

const DEPS: Record<string, unknown> = {
  ...core,
  ...reactivity,
  ...runtimeDom,
  _tpl,
  _bindText,
  _bindDirect,
  _setChild,
  _setChildAt,
  jsx,
  jsxs,
}
const NAMES = Object.keys(DEPS).filter((k) => /^[A-Za-z_$][\w$]*$/.test(k))

type Backend = (code: string, file: string) => { code: string }

/** Compile `source` and return the named bindings of the module. */
function compile(backend: Backend, source: string, names = 'App, active, title, color, busy, first, last, price'): Record<string, unknown> {
  // Lower whatever JSX the compiler leaves raw (a `<For>` render callback)
  // with the automatic runtime, as the Vite pipeline does.
  const { code } = transformSync(backend(source, 'links.tsx').code, {
    loader: 'tsx',
    jsx: 'automatic',
    jsxImportSource: '@pyreon/core',
    format: 'esm',
  })
  const body = code.replace(/^import\s+.*$/gm, '').replace(/^export\s+/gm, '')
  const fn = new Function(...NAMES, `${body}\nreturn { ${names} }`)
  return fn(...NAMES.map((n) => DEPS[n])) as Record<string, unknown>
}

const SOURCE = `
const active = signal(false, { name: 'active' })
const title = signal('hello', { name: 'title' })
const color = signal('red', { name: 'color' })
const busy = signal(false, { name: 'busy' })
const first = signal('Ada', { name: 'first' })
const last = signal('Lovelace', { name: 'last' })
const price = signal(1.5, { name: 'price' })
function App() {
  return (
    <section>
      <p class={() => (active() ? 'on' : 'off')} title={title}>x</p>
      <span style={() => ({ color: color() })}>s</span>
      <button disabled={busy}>b</button>
      <em>{first()} {last()}</em>
      <i>{first() + '-' + last()}</i>
      <b>static</b>
      <a data-state={() => (active() ? 'on' : title())}>a</a>
      <u>{price().toFixed(2)}</u>
    </section>
  )
}
`

const BACKENDS: [string, Backend][] = [
  ['transformJSX (native when installed)', transformJSX],
  ['transformJSX_JS', transformJSX_JS],
]

describe.each(BACKENDS)('nodesForElement links non-text bindings — %s', (_name, backend) => {
  let container: HTMLElement
  let dispose: () => void
  beforeEach(() => {
    __resetReactiveDevtoolsForTesting()
    container = document.createElement('div')
    document.body.appendChild(container)
  })
  afterEach(() => {
    dispose?.()
    container.remove()
    __resetReactiveDevtoolsForTesting()
  })

  function mountApp() {
    const mod = compile(backend, SOURCE)
    dispose = runtimeDom.mount(core.h(mod.App as core.ComponentFn, null), container)
    return mod
  }
  const links = (sel: string) =>
    runtimeDom
      .nodesForElement(container.querySelector(sel) as Element)
      .map((b) => [b.name, b.binding, b.key ?? null])

  it('class (tracked) and attribute (direct) bindings', () => {
    mountApp()
    // Within one node, in binding creation order: the direct `title` binding
    // is emitted before the combined `_bind` that writes the class.
    expect(links('p')).toEqual([
      ['title', 'attr', 'title'],
      ['active', 'class', null],
    ])
  })

  it('style binding', () => {
    mountApp()
    expect(links('span')).toEqual([['color', 'style', null]])
  })

  it('DOM property on the direct tier (`disabled={busy}`)', () => {
    mountApp()
    const [b] = runtimeDom.nodesForElement(container.querySelector('button') as Element)
    expect(b).toMatchObject({ name: 'busy', kind: 'signal', binding: 'prop', key: 'disabled' })
    expect(b!.node).toBe(container.querySelector('button'))
  })

  it('text that reads more than one signal (fused and concatenated)', () => {
    mountApp()
    expect(links('em')).toEqual([
      ['first', 'text', null],
      ['last', 'text', null],
    ])
    expect(links('i')).toEqual([
      ['first', 'text', null],
      ['last', 'text', null],
    ])
    const [t] = runtimeDom.nodesForElement(container.querySelector('i') as Element)
    expect(t!.node.nodeType).toBe(3)
  })

  it('the section aggregates every source once, in document order; static elements have none', () => {
    mountApp()
    expect(runtimeDom.nodesForElement(container.querySelector('section') as Element).map((b) => b.name)).toEqual([
      'title',
      'active',
      'color',
      'busy',
      'first',
      'last',
      'price',
    ])
    expect(links('b')).toEqual([])
  })

  it('formatted single-signal text (`{price().toFixed(2)}`, written through `_setText`)', () => {
    const mod = mountApp()
    expect(links('u')).toEqual([['price', 'text', null]])
    ;(mod.price as reactivity.Signal<number>).set(2)
    expect(container.querySelector('u')!.textContent).toBe('2.00')
  })

  it('a tracked binding with branching reads follows its live dependencies', () => {
    // `renderEffect` (deps not fixed): the sources are the binding's current
    // upstream edges, so a branch flip drops `title`.
    const mod = mountApp()
    expect(links('a')).toEqual([
      ['active', 'attr', 'data-state'],
      ['title', 'attr', 'data-state'],
    ])
    ;(mod.active as reactivity.Signal<boolean>).set(true)
    expect(container.querySelector('a')!.getAttribute('data-state')).toBe('on')
    expect(links('a')).toEqual([['active', 'attr', 'data-state']])
  })

  it('links survive updates and the bindings still update the DOM', () => {
    const mod = mountApp()
    ;(mod.busy as reactivity.Signal<boolean>).set(true)
    ;(mod.active as reactivity.Signal<boolean>).set(true)
    expect((container.querySelector('button') as HTMLButtonElement).disabled).toBe(true)
    expect(container.querySelector('p')!.className).toBe('on')
    expect(links('button')).toEqual([['busy', 'prop', 'disabled']])
    expect(links('p')).toEqual([
      ['title', 'attr', 'title'],
      ['active', 'class', null],
    ])
  })

  it('a selector subscription (`<For>` row class) links each row to the selected signal', () => {
    const source = `
const selected = signal(2, { name: 'selected' })
const isSel = createSelector(selected)
const rows = [{ id: 1 }, { id: 2 }]
function List() {
  return (
    <ul>
      <For each={rows} by={(r) => r.id}>
        {(row) => <li class={isSel(row.id) ? 'sel' : ''}><span>{() => (isSel(row.id) ? 'Y' : 'N')}</span></li>}
      </For>
    </ul>
  )
}
`
    // The row class lowers to the selector's per-key subscription, whose
    // upstream is the selector's own effect, not the signal itself.
    const out = backend(source, 'links.tsx').code
    expect(out).toContain('_setClass(__root, (m ?')
    expect(out).toContain('_setText(__t1, (m ?')
    const mod = compile(backend, source, 'List')
    dispose = runtimeDom.mount(core.h(mod.List as core.ComponentFn, null), container)
    const items = [...container.querySelectorAll('li')]
    expect(items.map((li) => li.className)).toEqual(['', 'sel'])
    expect(items.map((li) => li.textContent)).toEqual(['N', 'Y'])
    for (const li of items) {
      expect(runtimeDom.nodesForElement(li).map((b) => [b.name, b.binding])).toEqual([['selected', 'class']])
      const span = li.querySelector('span') as Element
      expect(runtimeDom.nodesForElement(span).map((b) => [b.name, b.binding])).toEqual([['selected', 'text']])
    }
  })
})
