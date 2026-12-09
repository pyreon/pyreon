/**
 * Compiled conditional children (`_cond`) in real Chromium, compiled through the
 * REAL transform (`fixtures/cond-branch.fixture.tsx`):
 *  - a same-truthiness change keeps the branch (a focused input keeps its
 *    identity, value and focus), a flip swaps it; also after HYDRATION over
 *    server markup, sole and mid slot;
 *  - the arrow form keeps a component branch;
 *  - arms the template path refuses (`<style>`, `<textarea defaultValue>`,
 *    `<noscript>`, `<script>`) render as the same elements do unconditionally;
 *  - a guarded read in a branch (`user().name`) never runs with the value that
 *    removes the branch, on a client mount and after hydration (final review);
 *  - user code in an arm being adopted (ref, setup, onMount) writes the test:
 *    one arm, the written one, then flips (delta review 3).
 */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { describe, expect, it } from 'vitest'
import { hydrateRoot, mount } from '../index'
import {
  ArrowCond,
  GuardCond,
  GuardMidAnd,
  InputCond,
  MidCond,
  ReLastRef,
  ReMidAndOnMount,
  ReMidRef,
  ReMidTernaryOnMount,
  ReSoleArrowSetup,
  ReSoleRef,
  RefusedArms,
  RefusedArmsReference,
  setFire,
} from './fixtures/cond-branch.fixture'

function host(html = ''): HTMLElement {
  const el = document.createElement('div')
  el.innerHTML = html
  document.body.appendChild(el)

  return el
}

describe('_cond in a real browser (compiled)', () => {
  it('client mount: keeps a focused input on a same-truthiness change, swaps on a flip', () => {
    const n = signal(6)
    const root = host()
    const dispose = mount(h(InputCond, { n }), root)
    const input = root.querySelector('input')!
    input.focus()
    input.value = 'typed'
    n.set(7)
    expect(root.querySelector('input')).toBe(input)
    expect(input.value).toBe('typed')
    expect(document.activeElement).toBe(input)
    n.set(1)
    expect(root.querySelector('input')).toBeNull()
    expect(root.querySelector('span')!.textContent).toBe('small')
    dispose()
    root.remove()
  })

  for (const [label, Comp, server] of [
    ['sole slot', InputCond, '<div class="card"><label><input class="big"></label></div>'],
    ['mid slot', MidCond, '<div class="mid"><b>x</b><!--$--><label><input class="big"></label><!--/$--><i>y</i></div>'],
  ] as const) {
    it(`hydration (${label}): adopts the server input, keeps it, then flips`, () => {
      const n = signal(6)
      const root = host(server)
      const serverInput = root.querySelector('input')!
      const dispose = hydrateRoot(root, h(Comp, { n }))
      expect(root.querySelector('input')).toBe(serverInput)
      serverInput.value = 'typed'
      n.set(7)
      expect(root.querySelector('input')).toBe(serverInput)
      expect(serverInput.value).toBe('typed')
      n.set(1)
      expect(root.querySelector('input')).toBeNull()
      expect(root.querySelector('span')!.textContent).toBe('small')
      n.set(9)
      expect(root.querySelectorAll('input').length).toBe(1)
      dispose()
      root.remove()
    })
  }

  it('the arrow form keeps a component branch (one setup across same-truthiness changes)', () => {
    let setups = 0
    const Panel = () => {
      setups++
      return h('p', null, 'panel')
    }
    const n = signal(6)
    const root = host()
    const dispose = mount(h(ArrowCond, { n, Panel }), root)
    n.set(7)
    n.set(8)
    expect(setups).toBe(1)
    dispose()
    root.remove()
  })

  for (const [label, Comp, server] of [
    ['sole ternary', GuardCond, '<div class="guard"><b>a</b></div>'],
    ['mid &&', GuardMidAnd, '<div class="guardmid"><u>x</u><!--$--><b>a</b><!--/$--><u>y</u></div>'],
  ] as const) {
    for (const mode of ['mount', 'hydrate'] as const) {
      it(`${label}, ${mode}: a guarded read never sees the value that removes its branch`, () => {
        const user = signal<{ name: string } | null>({ name: 'a' })
        const root = host(mode === 'hydrate' ? server : '')
        const dispose = mode === 'hydrate' ? hydrateRoot(root, h(Comp, { user })) : mount(h(Comp, { user }), root)
        expect(root.querySelector('b')!.textContent).toBe('a')
        const errors: unknown[] = []
        const prev = console.error
        console.error = (...a: unknown[]) => errors.push(a)
        try {
          user.set(null)
          user.set({ name: 'b' })
          user.set(null)
        } finally {
          console.error = prev
        }
        expect(errors).toEqual([])
        expect(root.querySelector('b')).toBeNull()
        dispose()
        root.remove()
      })
    }
  }

  // Delta review 3: user code in the arm being adopted writes the test. Each
  // must settle on the other arm, with one arm in the DOM, and keep flipping.
  for (const [label, Comp, server, settled, back] of [
    ['mid, ref', ReMidRef, '<div class="rm"><u>x</u><!--$--><b>A</b><!--/$--><u>y</u></div>', '<u>x</u><i>B</i><u>y</u>', '<u>x</u><b>A</b><u>y</u>'],
    ['last, ref', ReLastRef, '<div class="rl"><u>x</u><!--$--><b>A</b><!--/$--></div>', '<u>x</u><i>B</i>', '<u>x</u><b>A</b>'],
    ['sole, ref', ReSoleRef, '<div class="rs"><b>A</b></div>', '<i>B</i>', '<b>A</b>'],
    ['sole arrow, component setup', ReSoleArrowSetup, '<div class="rsa"><em>W</em></div>', '<i>B</i>', '<em>W</em>'],
    ['mid &&, onMount', ReMidAndOnMount, '<div class="rma"><u>x</u><!--$--><em>W</em><!--/$--><u>y</u></div>', '<u>x</u><u>y</u>', '<u>x</u><em>W</em><u>y</u>'],
    ['mid ternary, onMount', ReMidTernaryOnMount, '<div class="rmt"><u>x</u><!--$--><em>W</em><!--/$--><u>y</u></div>', '<u>x</u><i>B</i><u>y</u>', '<u>x</u><em>W</em><u>y</u>'],
  ] as const) {
    it(`hydration, ${label} writes the test during adoption: one arm, the written one, then flips`, () => {
      const on = signal(true)
      let fired = false
      setFire(() => {
        if (fired) return
        fired = true
        on.set(false)
      })
      const root = host(server)
      const errors: unknown[] = []
      const prev = console.error
      console.error = (...a: unknown[]) => errors.push(a)
      let dispose = () => {}
      try {
        dispose = hydrateRoot(root, h(Comp, { on }))
        const inner = () => root.firstElementChild!.innerHTML.replace(/<!--[^>]*-->/g, '')
        expect(inner()).toBe(settled)
        on.set(true)
        expect(inner()).toBe(back)
        on.set(false)
        expect(inner()).toBe(settled)
      } finally {
        console.error = prev
        setFire(() => {})
      }
      expect(errors).toEqual([])
      dispose()
      root.remove()
    })
  }

  it('refused arms (style, textarea defaultValue, noscript, script) render like the same elements unconditionally', () => {
    const g = globalThis as { __condScriptRan?: number; __condRefScriptRan?: number }
    const on = signal(false)
    const root = host()
    const dispose = mount(h(RefusedArms, { on }), root)
    on.set(true)
    const ref = host()
    const disposeRef = mount(h(RefusedArmsReference, null), ref)
    // CSS text is decoded and applies
    expect(getComputedStyle(root.querySelector('.refused-probe')!).color).toBe('rgb(1, 2, 3)')
    expect(root.querySelector('style')!.textContent).toBe(ref.querySelector('style')!.textContent!.replace('refused-ref-probe', 'refused-probe'))
    // the property, not a dead attribute
    expect(root.querySelector('textarea')!.value).toBe(ref.querySelector('textarea')!.value)
    expect(root.querySelector('noscript')!.innerHTML).toBe(ref.querySelector('noscript')!.innerHTML)
    // a script built through the h() path runs, as the unconditional one does
    expect(g.__condScriptRan ?? 0).toBe(g.__condRefScriptRan ?? 0)
    dispose()
    disposeRef()
    root.remove()
    ref.remove()
  })
})
