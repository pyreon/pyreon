/**
 * Content of a `<Suspense>` that changes while the boundary waits for something
 * else. Such content is mounted off-screen; what the renderer replaced there
 * stayed next to its replacement and was on the page twice afterwards. Run by
 * `suspense-offscreen.test.tsx` (happy-dom) and `suspense-offscreen.browser.test.tsx`
 * (real Chromium: tables, SVG and moved nodes).
 */
import { type ComponentFn, For, h, lazy, onUnmount, Portal, Show, Suspense, type VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { expect } from 'vitest'
import { mount } from '../index'

const SVG_NS = 'http://www.w3.org/2000/svg'
const HTML_NS = 'http://www.w3.org/1999/xhtml'

/** What a case can use: the signal that changes, a component that waits, and where a portal goes. */
interface Parts {
  n: () => number
  Waits: ComponentFn
  target: Element
}

export interface OffscreenCase {
  name: string
  page: (parts: Parts) => VNodeChild
  /** The page while it waits, and with the content for `n`. The portal's target follows after `|`. */
  waits: string
  shows: (n: number) => string
  /** `[selector, namespace]` of what was created while the page waited. */
  namespaces?: [selector: string, ns: string][]
}

const wait = (...children: VNodeChild[]) => h(Suspense, { fallback: 'wait' }, ...children)
const row = (n: number) => h('tr', null, h('td', null, `row ${n}`))
const rowHtml = (n: number) => `<tr><td>row ${n}</td></tr>`

export const OFFSCREEN_CASES: OffscreenCase[] = [
  {
    name: 'a function child',
    page: ({ n, Waits }) => wait(h(Waits, null), () => h('b', null, `run ${n()}`)),
    waits: 'wait',
    shows: (n) => `<p>here</p><b>run ${n}</b>`,
  },
  {
    name: 'the text of a function child',
    page: ({ n, Waits }) => wait(h(Waits, null), () => (n() === 1 ? 'one' : h('b', null, n()))),
    waits: 'wait',
    shows: (n) => `<p>here</p>${n === 1 ? 'one' : `<b>${n}</b>`}`,
  },
  {
    name: '<Show>',
    page: ({ n, Waits }) =>
      wait(h(Waits, null), h(Show, { when: () => n() !== 1, fallback: h('i', null, 'off') }, h('b', null, 'on'))),
    waits: 'wait',
    shows: (n) => `<p>here</p>${n === 1 ? '<i>off</i>' : '<b>on</b>'}`,
  },
  {
    name: '<For>',
    page: ({ n, Waits }) =>
      wait(h(Waits, null), h(For, { each: () => [n(), 9], by: (i: number) => i, children: (i: number) => h('b', null, i) })),
    waits: 'wait',
    shows: (n) => `<p>here</p><b>${n}</b><b>9</b>`,
  },
  {
    name: 'rows of a <For> directly in a <tbody>',
    page: ({ n, Waits }) =>
      h(
        'table',
        null,
        h(
          'tbody',
          null,
          h(
            Suspense,
            { fallback: h('tr', null, h('td', null, 'wait')) },
            h('tr', null, h('td', null, h(Waits, null))),
            h(For, { each: () => [n(), 9], by: (i: number) => i, children: row }),
          ),
        ),
      ),
    waits: '<table><tbody><tr><td>wait</td></tr></tbody></table>',
    shows: (n) => `<table><tbody><tr><td><p>here</p></td></tr>${rowHtml(n)}${rowHtml(9)}</tbody></table>`,
  },
  {
    name: 'a row from a function directly in a <tbody>',
    page: ({ n, Waits }) =>
      h('table', null, h('tbody', null, h(Suspense, { fallback: null }, () => row(n()), h('tr', null, h('td', null, h(Waits, null)))))),
    waits: '<table><tbody></tbody></table>',
    shows: (n) => `<table><tbody>${rowHtml(n)}<tr><td><p>here</p></td></tr></tbody></table>`,
  },
  {
    name: 'shapes in an <svg>',
    page: ({ n, Waits }) =>
      h(
        'svg',
        null,
        h(Suspense, { fallback: h('desc', null, 'wait') }, h('foreignObject', null, h(Waits, null)), () => h('circle', { r: n() })),
      ),
    waits: '<svg><desc>wait</desc></svg>',
    shows: (n) => `<svg><foreignObject><p>here</p></foreignObject><circle r="${n}"></circle></svg>`,
    namespaces: [['circle', SVG_NS]],
  },
  {
    name: 'HTML in a <foreignObject>',
    page: ({ n, Waits }) =>
      h('svg', null, h('foreignObject', null, wait(h(Waits, null), () => h('b', null, n())))),
    waits: '<svg><foreignObject>wait</foreignObject></svg>',
    shows: (n) => `<svg><foreignObject><p>here</p><b>${n}</b></foreignObject></svg>`,
    namespaces: [['b', HTML_NS]],
  },
  {
    name: 'a <Portal>',
    page: ({ n, Waits, target }) =>
      wait(h(Waits, null), () => h('i', null, n(), h(Portal, { target }, h('b', null, n())))),
    waits: 'wait|<b>1</b>',
    shows: (n) => `<p>here</p><i>${n}</i>|<b>${n}</b>`,
  },
  {
    name: 'a nested <Suspense>',
    page: ({ n, Waits }) =>
      wait(h(Waits, null), h('div', null, h(Suspense, { fallback: 'inner' }, () => h('b', null, n())))),
    waits: 'wait',
    shows: (n) => `<p>here</p><div><b>${n}</b></div>`,
  },
]

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 5))

/** Mounts the case, changes `n` while it waits, and lets go of it: after the content was shown, or before. */
export async function runOffscreenCase(c: OffscreenCase, shown: boolean): Promise<void> {
  const box = document.createElement('div')
  const target = document.createElement('div')
  document.body.append(box, target)
  const html = () => `${box.innerHTML}|${target.innerHTML}`.replace(/<!--.*?-->|\|$/g, '')

  let land!: () => void
  let removed = 0
  const Here: ComponentFn = () => {
    onUnmount(() => {
      removed++
    })

    return h('p', null, 'here')
  }
  const Waits = lazy(() => new Promise<{ default: ComponentFn }>((resolve) => (land = () => resolve({ default: Here }))))
  /** Its cleanup must run once, whether or not the page ever showed it. */
  const Neighbour: ComponentFn = () => {
    onUnmount(() => {
      removed++
    })

    return null
  }
  const Both: ComponentFn = () => [h(Neighbour, null), h(Waits, null)]
  const n = signal(0)
  const stop = mount(c.page({ n, Waits: Both, target }), box)
  n.set(1)
  expect(html()).toBe(c.waits)

  if (shown) {
    land()
    await settle()
    expect(html()).toBe(c.shows(1))
    for (const [selector, ns] of c.namespaces ?? []) expect(box.querySelector(selector)?.namespaceURI).toBe(ns)
    n.set(2)
    expect(html()).toBe(c.shows(2))
  }

  stop()
  expect(removed).toBe(shown ? 2 : 1)
  expect(html()).toBe('')
  if (!shown) {
    land()
    await settle()
    n.set(3)
    expect([html(), removed]).toEqual(['', 1])
  }
  box.remove()
  target.remove()
}
