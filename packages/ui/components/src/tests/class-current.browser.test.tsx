/**
 * Real engine: the class and the style a component shows after its
 * theme mode and the class of the caller have changed, mounted and hydrated.
 * The file also runs in the happy-dom suite, which computes no styles; there it
 * is skipped.
 */
import { _rp, h, type VNodeChild } from '@pyreon/core'
import { batch, signal } from '@pyreon/reactivity'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { PyreonUI } from '@pyreon/ui-core'
import { theme } from '@pyreon/ui-theme'
import { afterEach, expect, it } from 'vitest'
import { Card } from '../index'

const IS_BROWSER_RUNNER = (globalThis as Record<string, unknown>).__vitest_browser__ === true

let cleanups: (() => void)[] = []

afterEach(() => {
  for (const c of cleanups) c()
  cleanups = []
})

const page = (mode: unknown, cls: unknown): VNodeChild =>
  h(PyreonUI as never, { theme, mode } as never, h(Card as never, { class: cls, 'data-t': '' } as never, 'x'))

const start = (vnode: VNodeChild, html?: string): HTMLElement => {
  const root = document.createElement('div')
  if (html) root.innerHTML = html
  document.body.appendChild(root)
  const dispose = html ? hydrateRoot(root, vnode) : mount(vnode, root)
  cleanups.push(() => {
    dispose()
    root.remove()
  })

  return root
}

/** The class, and two computed colours that differ between the modes. */
const look = (root: HTMLElement): string[] => {
  const el = root.querySelector('[data-t]')!
  const { backgroundColor, color } = getComputedStyle(el)

  return [el.getAttribute('class')!, backgroundColor, color]
}

it.skipIf(!IS_BROWSER_RUNNER).each(['mounted', 'hydrated'])('a component keeps its current look when the class changes: %s', (how) => {
  const mode = signal('light')
  const cls = signal('u1')
  const live = page(_rp(() => mode()), _rp(() => cls()))
  const root = start(live, how === 'hydrated' ? start(page('light', 'u1')).innerHTML : undefined)
  const steps: (() => void)[] = [
    () => mode.set('dark'),
    () => cls.set('u2'),
    () => mode.set('light'),
    () => cls.set('u3'),
    () =>
      batch(() => {
        mode.set('dark')
        cls.set('u4')
      }),
  ]
  const seen = [look(root)]
  const fresh = [look(start(page('light', 'u1')))]
  for (const step of steps) {
    step()
    seen.push(look(root))
    fresh.push(look(start(page(mode.peek(), cls.peek()))))
  }
  expect(seen).toEqual(fresh)
  expect(new Set(seen.map(([, background]) => background)).size).toEqual(2)
})
