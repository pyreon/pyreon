/** See `_suspense-offscreen-cases.ts`. */
import { h, lazy, Suspense } from '@pyreon/core'
import { mount } from '../index'
import { OFFSCREEN_CASES, runOffscreenCase } from './_suspense-offscreen-cases'

describe.each(OFFSCREEN_CASES)('$name that changes while <Suspense> waits', (offscreen) => {
  it('is there once, in its newest form', () => runOffscreenCase(offscreen, true))
  it('leaves nothing when the page goes before it was shown', () => runOffscreenCase(offscreen, false))
})

/** Takes `other` into itself when it is put on a page, or removed from one. */
class XTakes extends HTMLElement {
  other: { in?: Element; out?: Element } = {}

  connectedCallback() {
    if (this.other.in) this.append(this.other.in)
  }

  disconnectedCallback() {
    if (this.other.out) this.append(this.other.out)
  }
}

describe('a custom element that moves its neighbour while the content is moved', () => {
  it.each([
    ['back on the page', 'in'],
    ['off the page', 'out'],
  ] as const)('%s: the rest follows', async (_name, when) => {
    if (!customElements.get('x-takes')) customElements.define('x-takes', XTakes)
    const page = document.createElement('div')
    document.body.append(page)
    let load = (): void => {}
    const Late = lazy(
      () => new Promise<{ default: () => null }>((resolve) => (load = () => resolve({ default: () => null }))),
    )
    let takes: XTakes | null = null
    const take = (el: Element | null) => {
      if (takes && el) takes.other[when] = el
    }
    const stop = mount(
      h(
        Suspense,
        { fallback: 'wait' },
        h('x-takes', { ref: (el: XTakes | null) => (takes = el) }),
        h('b', { ref: take }),
        h('i', null),
        h('p', null, h(Late, null)),
      ),
      page,
    )
    await Promise.resolve()
    expect(page.textContent).toBe('wait')
    load()
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(page.innerHTML.replace(/<!--.*?-->/g, '')).toBe('<x-takes><b></b></x-takes><i></i><p></p>')
    stop()
    page.remove()
  })
})
