/**
 * A `<Match>` that comes out of a list, a fragment or an expression (#5489). The compiler turns `{tabs.map(…)}` into an
 * accessor, which `h()` in a test does not, so every shape goes through the real `transformJSX`, for the browser and for
 * the server.
 */
import { transformJSX } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as dom from '../index'
import { hydrateRoot, mount, onHydrationMismatch } from '../index'

const active = signal('b')
const tabs = signal(['a', 'b', 'c'])
const RUNTIME = { ...core, ...dom, active, tabs }

function compile(children: string, ssr: boolean): () => core.VNodeChild {
  const source = `const App = () => <main><Switch fallback={<p>none</p>}>${children}</Switch><i>after</i></main>`
  const { code } = transformJSX(source, 'switch.tsx', ssr ? { ssr: true } : {})
  const names = Object.keys(RUNTIME)
  // A name of the runtime that the compiler uses and nobody exports would be `undefined` here.
  for (const [, list] of code.matchAll(/^import\s*\{([^}]*)\}/gm))
    {for (const name of list!.split(',').map((one) => one.trim())) if (name && !names.includes(name)) throw new Error(`No ${name}`)}
  const body = transformSync(code.replace(/^import[^\n]*\n/gm, ''), {
    loader: 'jsx',
    jsx: 'transform',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
  }).code

  return new Function(...names, `${body}\nreturn App`)(...Object.values(RUNTIME)) as () => core.VNodeChild
}

const tab = (id: string) => `<Match when={() => active() === '${id}'}><b>${id}</b></Match>`
const mapped = '{tabs().map((id) => <Match when={() => active() === id}><b>{id}</b></Match>)}'

const shapes: Record<string, string> = {
  'direct children': tab('a') + tab('b') + tab('c'),
  'a list': mapped,
  'a list that never changes': "{['a', 'b', 'c'].map((id) => <Match when={active() === id}><b>{id}</b></Match>)}",
  'a list in a list': "{[['a'], ['b', 'c']].map((ids) => ids.map((id) => <Match when={active() === id}><b>{id}</b></Match>))}",
  'a fragment': `<>${tab('a')}${tab('b')}${tab('c')}</>`,
  'a list in a fragment': `<>${mapped}</>`,
  'a direct one, then a list': `${tab('a')}${mapped}`,
  'a list, then a direct one': `{['a', 'b'].map((id) => <Match when={active() === id}><b>{id}</b></Match>)}${tab('c')}`,
  'a condition': `{tabs().length > 0 && ${tab('a')}}${tab('b')}${tab('c')}`,
}

const cleanups: (() => void)[] = []

const root = () => {
  const el = document.body.appendChild(document.createElement('div'))
  cleanups.push(() => el.remove())

  return el
}

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  active.set('b')
  tabs.set(['a', 'b', 'c'])
})

describe.each(Object.entries(shapes))('<Match> in %s', (_, children) => {
  /** Changes the tab, and compares what is on the page. */
  function follows(el: HTMLElement): void {
    for (const id of ['b', 'c', 'a', 'x', 'b']) {
      active.set(id)
      expect(el.textContent).toBe(`${id === 'x' ? 'none' : id}after`)
    }
  }

  it('is shown in the browser and follows its condition', () => {
    const el = root()
    cleanups.push(mount(h(compile(children, false), null), el))
    follows(el)
  })

  it('is what the server sends, and hydration takes it over', async () => {
    const el = root()
    el.innerHTML = await renderToString(h(compile(children, true), null))
    expect(el.textContent).toBe('bafter')
    const [sent, after] = [el.querySelector('b'), el.querySelector('i')]
    const mismatch = vi.fn()
    cleanups.push(onHydrationMismatch(mismatch))
    cleanups.push(hydrateRoot(el, h(compile(children, false), null)))
    expect(mismatch).not.toHaveBeenCalled()
    expect(el.querySelector('b')).toBe(sent)
    expect(el.querySelector('i')).toBe(after)
    follows(el)
  })
})

describe('a list of <Match> that changes', () => {
  it('shows one that is added, and the fallback when it goes', () => {
    const el = root()
    active.set('d')
    cleanups.push(mount(h(compile(mapped, false), null), el))
    expect(el.textContent).toBe('noneafter')
    tabs.set(['a', 'd'])
    expect(el.textContent).toBe('dafter')
    tabs.set([])
    expect(el.textContent).toBe('noneafter')
  })

  it('the first one that applies wins, in the order of the page', () => {
    const el = root()
    const both = (text: string) => `<Match when={active() === 'b'}><b>${text}</b></Match>`
    cleanups.push(mount(h(compile(`{tabs().map((id) => <Match when={active() === 'b'}><b>{id}</b></Match>)}${both('last')}`, false), null), el))
    expect(el.textContent).toBe('aafter')
    tabs.set([])
    expect(el.textContent).toBe('lastafter')
    tabs.set(['c'])
    expect(el.textContent).toBe('cafter')
  })
})
