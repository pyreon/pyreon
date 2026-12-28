/**
 * An app or a portal directly in a shadow root. A shadow root is a
 * `DocumentFragment` by its node type, and the renderer took it for one that
 * holds discarded nodes: content that was switched off stayed on the page.
 * Run by `shadow-root.test.tsx` (happy-dom) and `shadow-root.browser.test.tsx`
 * (real Chromium).
 */
import { For, h, Portal, Show, type VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { expect } from 'vitest'
import { hydrateRoot, mount } from '../index'

export interface ShadowCase {
  name: string
  page: (on: () => boolean) => VNodeChild
  /** The page while it is on, as `renderToString` writes it, and while it is off. */
  on: string
  off: string
}

export const SHADOW_CASES: ShadowCase[] = [
  {
    name: '<Show>',
    page: (on) => h(Show, { when: on }, h('p', null, 'here')),
    on: '<!--$--><p>here</p><!--/$-->',
    off: '',
  },
  {
    name: 'a function child with an element',
    page: (on) => () => (on() ? h('p', null, 'here') : h('i', null, 'gone')),
    on: '<p>here</p>',
    off: '<i>gone</i>',
  },
  {
    name: 'a function child with text',
    page: (on) => () => (on() ? 'here' : null),
    on: 'here',
    off: '',
  },
  {
    name: 'a function child with several nodes',
    page: (on) => () => (on() ? ['he', h('b', null, 're')] : 'gone'),
    on: 'he<b>re</b>',
    off: 'gone',
  },
  {
    name: 'rows of a list',
    page: (on) =>
      h(For, {
        each: () => (on() ? [1, 2] : [2]),
        by: (n: number) => n,
        children: (n: number) => h('p', null, n),
      }),
    on: '<!--pyreon-for--><p>1</p><p>2</p><!--/pyreon-for:1 2-->',
    off: '<p>2</p>',
  },
]

const shown = (root: ShadowRoot) => root.innerHTML.replace(/<!--.*?-->/g, '')

function shadowRoot(): ShadowRoot {
  const host = document.createElement('div')
  document.body.appendChild(host)

  return host.attachShadow({ mode: 'open' })
}

const WAYS: Record<string, (page: VNodeChild, root: ShadowRoot, html: string) => () => void> = {
  mounted: (page, root) => mount(page, root),
  hydrated: (page, root, html) => {
    root.innerHTML = html

    return hydrateRoot(root, page)
  },
  'in a portal': (page, root) =>
    mount(h(Portal, { target: root }, page), document.createElement('div')),
}

export const WAY_NAMES = Object.keys(WAYS)

export function runShadowCase({ page, on, off }: ShadowCase, way: string): void {
  const isOn = signal(true)
  const root = shadowRoot()
  const end = WAYS[way]!(page(isOn), root, on)
  const html = on.replace(/<!--.*?-->/g, '')
  expect(shown(root)).toBe(html)
  isOn.set(false)
  expect(shown(root)).toBe(off)
  isOn.set(true)
  expect(shown(root)).toBe(html)
  end()
  expect(shown(root)).toBe('')
}

/** A click on `<button>` in the root. */
export function runShadowClick(way: string): void {
  let clicks = 0
  const root = shadowRoot()
  const end = WAYS[way]!(h('button', { onClick: () => clicks++ }, 'go'), root, '<button>go</button>')
  root.querySelector('button')!.click()
  expect(clicks).toBe(1)
  end()
}
