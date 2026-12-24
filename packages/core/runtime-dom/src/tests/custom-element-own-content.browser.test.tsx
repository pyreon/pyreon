/**
 * Real-Chromium twin of `custom-element-own-content.test.tsx`: a custom element that
 * answers an attribute by adding a child of its own keeps it, mounted and hydrated.
 * `renderToString` does not run in the page, so the server HTML is what it emits.
 */
import { h } from '@pyreon/core'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it } from 'vitest'
import * as forms from './fixtures/custom-element-own-content.fixture'

customElements.define(
  'x-own-content',
  class extends HTMLElement {
    static observedAttributes = ['state']

    attributeChangedCallback(_name: string, _before: string | null, now: string | null) {
      if (now === 'open') this.append(document.createElement('hr'))
    }
  },
)

const open: (() => void)[] = []

afterEach(() => {
  for (const close of open.splice(0)) close()
})

function hostWith(html: string): HTMLElement {
  const host = document.createElement('div')
  document.body.append(host)
  host.innerHTML = html
  open.push(() => host.remove())

  return host
}

const inside = (host: Element): string => (host.querySelector('x-own-content') as Element).innerHTML.replace(/<!--.*?-->/g, '')

describe.each(Object.entries(forms))('a custom element that adds a child of its own (real Chromium): %s', (_name, App) => {
  it.each([
    ['a text', () => 'v', 'v'],
    ['an element', () => h('b', null, 'v'), '<b>v</b>'],
  ])('%s', (_value, make, given) => {
    // Its content is the component's.
    const own = App.name.endsWith('AndComponent') ? '<b>v</b>' : given
    const props = () => ({ v: make(), a: { b: 'open' }, rest: { state: 'open' } })
    const host = hostWith(`<main><x-own-content state="closed">${own}</x-own-content></main>`)
    const el = host.querySelector('x-own-content') as Element
    const sent = el.firstChild
    open.push(hydrateRoot(host, h(App, props())))
    expect(host.querySelector('x-own-content')).toBe(el)
    expect(inside(host)).toBe(`${own}<hr>`)
    expect(el.firstChild).toBe(sent)

    const fresh = hostWith('')
    open.push(mount(h(App, props()), fresh))
    expect(inside(fresh).split('<hr>').toSorted()).toEqual(['', own])
  })
})
