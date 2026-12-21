/**
 * #5244: the compiler treats `parseInt(…)`, `Math.max(…)` and the other
 * `PURE_CALLS` names with literal arguments as static calls, set once. A file
 * that binds its own `parseInt` or `Math` gets whatever that binding returns;
 * when it returns an accessor, the compiled template must bind it live, as
 * the h() path does. Checked through the REAL compiler (`transformJSX`;
 * vitest's JSX transform never emits `_tpl`).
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

describe('a rebound PURE_CALLS root is bound live (#5244)', () => {
  it('a file-local parseInt that returns an accessor updates, as through h()', () => {
    const s = signal('a')
    const App = compile(
      `const parseInt = (k) => () => s() + k\nfunction App() { return <div><i title={parseInt('!')} /></div> }`,
      { s },
    )
    const compiled = query(mountIn(h(App as never, null)), 'i')
    const localParseInt = (k: string) => () => s() + k
    const reference = query(mountIn(h('div', null, h('i', { title: localParseInt('!') }))), 'i')
    expect(compiled.getAttribute('title')).toBe('a!')
    s.set('b')
    expect(reference.getAttribute('title')).toBe('b!')
    expect(compiled.getAttribute('title')).toBe('b!')
  })

  it('a file-local Math whose method returns an accessor updates', () => {
    const s = signal(1)
    const App = compile(
      `const Math = { max: (a, b) => () => s() + a + b }\nfunction App() { return <div><i title={Math.max(1, 2)} /></div> }`,
      { s },
    )
    const i = query(mountIn(h(App as never, null)), 'i')
    expect(i.getAttribute('title')).toBe('4')
    s.set(10)
    expect(i.getAttribute('title')).toBe('13')
  })

  it('the global parseInt and Math still render their value', () => {
    const App = compile(
      `function App() { return <div><i title={parseInt('42')} data-m={Math.max(1, 2)} /></div> }`,
      {},
    )
    const i = query(mountIn(h(App as never, null)), 'i')
    expect(i.getAttribute('title')).toBe('42')
    expect(i.getAttribute('data-m')).toBe('2')
  })
})
