/**
 * A condition inside an arm of another condition, in real Chromium, compiled
 * through the REAL transform (`fixtures/cond-nested.fixture.tsx`). The outer
 * condition re-runs with the same answer and keeps its arm; the inner one must
 * still follow its signal, also after the outer one flipped away and back.
 */
import { h } from '@pyreon/core'
import { effect, onCleanup, signal } from '@pyreon/reactivity'
import { describe, expect, it } from 'vitest'
import { hydrateRoot, mount } from '../index'
import {
  AndInAnd,
  AndInTernary,
  InAttribute,
  InComponentChildren,
  RefInArm,
  TernaryInAnd,
  TernaryInTernary,
  ThreeLevels,
  UserCard,
  setWatch,
} from './fixtures/cond-nested.fixture'

const page = (root: HTMLElement) => root.innerHTML.replace(/<!--[^>]*-->/g, '')

function host(html = ''): HTMLElement {
  const el = document.createElement('div')
  el.innerHTML = html
  document.body.appendChild(el)

  return el
}

const b = (inner: string) => `<div>${inner}</div>`

// [component, the page while x is odd, while x is even, while the outer one is off]
const PAGES = [
  [TernaryInTernary, b('<p><b>odd</b></p>'), b('<p><s>even</s></p>'), b('<u>off</u>')],
  [AndInTernary, b('<p><b>odd</b></p>'), b('<p></p>'), b('<u>off</u>')],
  [TernaryInAnd, b('<p><b>odd</b></p>'), b('<p><s>even</s></p>'), b('')],
  [AndInAnd, b('<p><b>odd</b></p>'), b('<p></p>'), b('')],
  [ThreeLevels, b('<p><em><i><b>odd</b></i></em></p>'), b('<p><em><i><s>even</s></i></em></p>'), b('<u>off</u>')],
  [InAttribute, b('<p title="odd">t</p>'), b('<p title="even">t</p>'), b('<u>off</u>')],
  [
    InComponentChildren,
    b('<p><span class="box"><i><b>odd</b></i></span></p>'),
    b('<p><span class="box"><i><s>even</s></i></span></p>'),
    b('<u>off</u>'),
  ],
] as const

describe('a condition inside a condition (compiled, Chromium)', () => {
  for (const [Page, odd, even, off] of PAGES) {
    for (const mode of ['client mount', 'hydration'] as const) {
      it(`${Page.name}, ${mode}`, () => {
        const n = signal(1)
        const x = signal(0)
        const vnode = h(Page as never, { n, x })
        const root = host(mode === 'hydration' ? even : '')
        const dispose = mode === 'hydration' ? hydrateRoot(root, vnode) : mount(vnode, root)
        expect(page(root)).toBe(even)
        const kept = root.querySelector('p')
        n.set(2)
        x.set(1)
        expect(page(root), 'the outer answer stayed, the inner one changed').toBe(odd)
        n.set(3)
        x.set(2)
        expect(page(root), 'and changed back').toBe(even)
        expect(root.querySelector('p')).toBe(kept)
        n.set(0)
        x.set(3)
        expect(page(root), 'away').toBe(off)
        n.set(4)
        expect(page(root), 'and back').toBe(odd)
        n.set(5)
        x.set(4)
        expect(page(root), 'the new arm follows too').toBe(even)
        dispose()
        root.remove()
      })
    }
  }

  it('a replaced user object: the badge inside follows its field', () => {
    const user = signal<{ name: string; admin: boolean } | null>({ name: 'Ann', admin: false })
    const root = host()
    const dispose = mount(h(UserCard as never, { user }), root)
    user.set({ name: 'Ann', admin: true })
    expect(page(root)).toBe(b('<p><b>admin</b></p>'))
    user.set({ name: 'Ben', admin: false })
    expect(page(root)).toBe(b('<p><s>member</s></p>'))
    user.set({ name: 'Ben', admin: true })
    expect(page(root)).toBe(b('<p><b>admin</b></p>'))
    user.set(null)
    expect(page(root)).toBe(b('<u>signed out</u>'))
    dispose()
    root.remove()
  })

  it('an observer opened in a ref stays open while the element is on the page', () => {
    const n = signal(1)
    const x = signal(0)
    const log: string[] = []
    setWatch((el) => {
      if (!el) return
      const observer = new ResizeObserver(() => {})
      observer.observe(el)
      effect(() => {
        log.push(`saw ${x()}`)
      })
      onCleanup(() => {
        observer.disconnect()
        log.push('closed')
      })
    })
    const root = host()
    const dispose = mount(h(RefInArm as never, { n, x }), root)
    n.set(2)
    x.set(1)
    expect(log).toEqual(['saw 0', 'saw 1'])
    n.set(0)
    x.set(2)
    expect(log).toEqual(['saw 0', 'saw 1', 'closed'])
    dispose()
    root.remove()
  })
})
