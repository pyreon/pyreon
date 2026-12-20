/**
 * Known failure, tracked in #5239: a COMPILED child with a reactive class
 * (`<Transition show={…} leaveTo="k-gone"><li class={c()}>…</li></Transition>`
 * through `transformJSX`) is a `_tpl` whose class binding writes `className`
 * whole (`_bindDirect` → `_setClass`). The write wipes the hidden class kinetic
 * added, so the item shows while hidden. The `h()` children in
 * `live-class-style.test.tsx` go through kinetic's own diff and cannot see it.
 * The fix belongs in runtime-dom (#5239); when it lands, `it.fails` turns red
 * and must become `it`.
 */
import { transformJSX } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import * as dom from '@pyreon/runtime-dom'
import { query } from '@pyreon/test-utils'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it } from 'vitest'
import Stagger from '../Stagger'
import Transition from '../Transition'

const pick = (mod: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(mod).filter(([k]) => k.startsWith('_')))

/** Compile `src` (which defines `App`) the way an app build does, client side. */
function compile(src: string, scope: Record<string, unknown>): () => unknown {
  const { code } = transformJSX(src, 'case.tsx')
  const js = transformSync(code.replace(/^import[^\n]*\n/gm, '').replace(/^export\s+/gm, ''), {
    loader: 'jsx',
    jsx: 'transform',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
  }).code
  const deps = { h: core.h, Fragment: core.Fragment, ...pick(core), ...pick(dom), ...scope }

  return new Function(...Object.keys(deps), `${js}\nreturn App`)(...Object.values(deps)) as () => unknown
}

const cleanups: Array<() => void> = []

afterEach(() => {
  for (const c of cleanups.splice(0)) c()
})

function mountApp(App: () => unknown): HTMLElement {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const dispose = dom.mount(core.h(App as never, null), el)
  cleanups.push(() => {
    dispose()
    el.remove()
  })

  return el
}

const classesOf = (el: Element): string[] => [...el.classList].sort()

describe('a compiled child with a reactive class keeps kinetic’s hidden class (#5239)', () => {
  it.fails('<Transition> mounted hidden', () => {
    const c = signal('a')
    const App = compile(
      `function App() { return <Transition show={() => false} leaveTo="k-gone"><li data-id="t" class={c()}>1</li></Transition> }`,
      { Transition, c },
    )
    const root = mountApp(App)
    const li = query(root, '[data-id="t"]')
    expect(classesOf(li)).toEqual(['a', 'k-gone'])
    c.set('b')
    expect(classesOf(li)).toEqual(['b', 'k-gone'])
  })

  it.fails('<Stagger> mounted hidden', () => {
    const c = signal('a')
    const App = compile(
      `function App() { return <Stagger show={() => false} leaveTo="k-gone"><li data-id="s" class={c()}>1</li></Stagger> }`,
      { Stagger, c },
    )
    const root = mountApp(App)
    const li = query(root, '[data-id="s"]')
    expect(classesOf(li)).toEqual(['a', 'k-gone'])
    c.set('b')
    expect(classesOf(li)).toEqual(['b', 'k-gone'])
  })
})
