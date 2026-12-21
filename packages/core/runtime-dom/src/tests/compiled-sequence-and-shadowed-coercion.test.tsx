/**
 * Two compiled-template bugs, each checked through the REAL compiler
 * (`transformJSX`; vitest's JSX transform never emits `_tpl`) against the h()
 * path or plain JS:
 *
 * - #5215: a parenthesised sequence expression lost its parentheses, so
 *   `data-s={(a, b)}` became `_setAttr(el, "data-s", a, b)`: the attribute got
 *   `a` and `b` was dropped. JS evaluates `(a, b)` to `b`.
 * - #5217: `String(…)` / `Number(…)` / `Boolean(…)` counted as a pure
 *   coercion even when the file binds its own `String`. A local one that
 *   returns an accessor was set once and never updated; h() binds it live.
 */
import { transformJSX } from '@pyreon/compiler'
import { h } from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import { signal } from '@pyreon/reactivity'
import { query } from '@pyreon/test-utils'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it } from 'vitest'
import * as dom from '../index'

const helpers = (mod: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(mod).filter(([k]) => k.startsWith('_') || k === 'renderEffect'))

function compile(source: string, scope: Record<string, unknown>): () => unknown {
  const { code } = transformJSX(source, 'case.tsx')
  const js = transformSync(code.replace(/^import[^\n]*\n/gm, '').replace(/^export\s+/gm, ''), {
    loader: 'jsx',
    jsx: 'transform',
    jsxFactory: 'h',
  }).code
  const deps = { h, ...helpers(reactivity), ...helpers(dom), ...scope }

  return new Function(...Object.keys(deps), `${js}\nreturn App`)(...Object.values(deps)) as () => unknown
}

const cleanups: Array<() => void> = []

afterEach(() => {
  for (const c of cleanups.splice(0)) c()
})

function mountIn(vnode: unknown): HTMLElement {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const dispose = dom.mount(vnode as never, host)
  cleanups.push(() => {
    dispose()
    host.remove()
  })

  return host
}

describe('a sequence expression keeps its value (#5215)', () => {
  it('attribute, class and text child each get the last operand', () => {
    const App = compile(`function App() { return <div><i data-s={(a, b)} class={(a, b)}>{(a, b)}</i></div> }`, {
      a: 'first',
      b: 'last',
    })
    const i = query(mountIn(h(App as never, null)), 'i')
    expect(i.getAttribute('data-s')).toBe('last')
    expect(i.className).toBe('last')
    expect(i.textContent).toBe('last')
  })

  it('a reactive sequence re-runs and keeps the last operand', () => {
    const s = signal('one')
    const log: string[] = []
    const App = compile(`function App() { return <div><i title={(note(), s())} /></div> }`, {
      s,
      note: () => log.push('read'),
    })
    const i = query(mountIn(h(App as never, null)), 'i')
    expect(i.getAttribute('title')).toBe('one')
    s.set('two')
    expect(i.getAttribute('title')).toBe('two')
    expect(log.length).toBe(2)
  })
})

describe('a file-local String is not the pure coercion (#5217)', () => {
  it('an accessor it returns is bound live, as through h()', () => {
    const y = signal('a')
    const App = compile(
      `const String = (x) => () => x()\nfunction App() { return <div><i title={String(y)} /></div> }`,
      { y },
    )
    const compiled = query(mountIn(h(App as never, null)), 'i')
    const localString = (x: () => string) => () => x()
    const reference = query(mountIn(h('div', null, h('i', { title: localString(y) }))), 'i')
    expect(compiled.getAttribute('title')).toBe('a')
    expect(reference.getAttribute('title')).toBe('a')
    y.set('b')
    expect(reference.getAttribute('title')).toBe('b')
    expect(compiled.getAttribute('title')).toBe('b')
  })

  it('the global String still takes the coercion path', () => {
    const App = compile(`function App() { return <div><i title={String(n)} /></div> }`, { n: 5 })
    expect(query(mountIn(h(App as never, null)), 'i').getAttribute('title')).toBe('5')
  })
})
