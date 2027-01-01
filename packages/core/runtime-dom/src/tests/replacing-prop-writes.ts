/**
 * Every way a prop reaches an element in the browser, for a name no renderer
 * writes (`isElementReplacingProp`). `url-guard.test.ts` runs them in
 * happy-dom, `url-guard.browser.test.tsx` in Chromium. Each one leaves
 * `<p id="own">text</p>`, the element it rendered, in `container`.
 */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { _setAttr, hydrateRoot, mount } from '../index'
import { bindSpread } from '../props'

const MARKUP = '<i>other</i>'

/** A live `<p id="own">text</p>`, as a compiled template would hold it. */
function ownElement(container: HTMLElement): Element {
  container.innerHTML = '<p id="own">text</p>'

  return container.firstElementChild as Element
}

export const ELEMENT_REPLACING_PROPS = ['outerHTML', 'outerText'] as const

export const REPLACING_PROP_WRITES: Record<string, (container: HTMLElement, name: string) => void> = {
  'a mount': (container, name) => {
    mount(h('p', { id: 'own', [name]: MARKUP } as never, 'text'), container)
  },
  'a reactive write': (container, name) => {
    const value = signal<string | undefined>(undefined)
    mount(h('p', { id: 'own', [name]: () => value() } as never, 'text'), container)
    value.set(MARKUP)
  },
  'a getter prop': (container, name) => {
    const value = signal<string | undefined>(undefined)
    const props = Object.defineProperty({ id: 'own' }, name, { get: () => value(), enumerable: true, configurable: true })
    mount(h('p', props as never, 'text'), container)
    value.set(MARKUP)
  },
  'a spread that runs again': (container, name) => {
    const value = signal<string | undefined>(undefined)
    bindSpread(ownElement(container), () => ({ [name]: value() }) as never)
    value.set(MARKUP)
  },
  hydration: (container, name) => {
    ownElement(container)
    hydrateRoot(container, h('p', { id: 'own', [name]: MARKUP } as never, 'text'))
  },
  _setAttr: (container, name) => _setAttr(ownElement(container), name, MARKUP),
}
