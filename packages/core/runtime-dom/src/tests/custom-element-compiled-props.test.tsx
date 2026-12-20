/**
 * #5216: a custom element's attribute in a compiled template follows the h()
 * path's rule. `h()` sets a rich value on a hyphenated tag as a PROPERTY
 * (`setStaticProp`, so the element's constructor picks it up even before
 * upgrade); the compiled `_setAttr` wrote `String(value)` as an attribute, so
 * the same `<my-el renderer={r} />` handed the web component the object
 * through `h()` and `"[object Object]"` once templated. Both compiler backends
 * emit `_setAttr`, so the rule lives in `applyAttrProp`.
 *
 * Each case compiles REAL JSX through `transformJSX` (vitest's JSX transform
 * never emits `_tpl`) and mounts the same element through `h()` as the
 * reference.
 */
import { transformJSX } from '@pyreon/compiler'
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import * as reactivity from '@pyreon/reactivity'
import { transformSync } from 'esbuild'
import { query } from '@pyreon/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import * as dom from '../index'

const helpers = (mod: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(mod).filter(([k]) => k.startsWith('_')))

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

type MyEl = HTMLElement & { renderer?: unknown; count?: unknown }

describe('a custom element gets the same value compiled as through h()', () => {
  it('a static object is set as a property, data-* and aria-* stay attributes', () => {
    const renderer = { draw: () => 'x' }
    const App = compile(
      `function App() { return <div><my-el renderer={renderer} data-kind={kind} aria-label={label} /></div> }`,
      { renderer, kind: 'chart', label: 'Chart' },
    )
    const compiled = query<MyEl>(mountIn(h(App as never, null)), 'my-el')
    const reference = query<MyEl>(
      mountIn(h('div', null, h('my-el', { renderer, 'data-kind': 'chart', 'aria-label': 'Chart' }))),
      'my-el',
    )

    expect(reference.renderer).toBe(renderer)
    expect(compiled.renderer).toBe(renderer)
    expect(compiled.hasAttribute('renderer')).toBe(reference.hasAttribute('renderer'))
    expect(compiled.getAttribute('data-kind')).toBe('chart')
    expect(compiled.getAttribute('aria-label')).toBe('Chart')
  })

  it('a reactive value is set as a property on every change', () => {
    const n = signal(1)
    const App = compile(`function App() { return <div><my-el count={n()} /></div> }`, { n })
    const el = query<MyEl>(mountIn(h(App as never, null)), 'my-el')
    expect(el.count).toBe(1)
    n.set(2)
    expect(el.count).toBe(2)
    expect(el.hasAttribute('count')).toBe(false)
  })

  it('an ordinary element keeps the attribute', () => {
    const App = compile(`function App() { return <div><span title={t} /></div> }`, { t: 'hi' })
    const span = query(mountIn(h(App as never, null)), 'span')
    expect(span.getAttribute('title')).toBe('hi')
  })
})
