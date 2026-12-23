/**
 * `isEventHandlerAttr` is the ONE predicate every attribute sink consults, and
 * it is consumed from other packages — so core itself never executed it. Its
 * branches are the whole contract: the charCode probe must be cheap enough to
 * run per attribute per element, which is why each early exit deserves a case.
 *
 * It is a rule about the form of a name: `on` + letters is a handler, except the
 * ordinary words (`once`, `online`).
 */
import { describe, expect, it } from 'vitest'
import {
  EVENT_HANDLER_ATTRS,
  isElementEventHandlerAttr,
  isElementReplacingProp,
  isEventHandlerAttr,
  isRefusedName,
  isUrlAttr,
  lowerAttrName,
} from '../url-guard'

describe('isEventHandlerAttr', () => {
  it('refuses both spellings of a real handler', () => {
    expect(isEventHandlerAttr('onclick')).toBe(true)
    expect(isEventHandlerAttr('onClick')).toBe(true)
    expect(isEventHandlerAttr('onpointerrawupdate')).toBe(true)
  })

  it('reads a name in any case, as HTML does', () => {
    for (const name of ['ONCLICK', 'Onclick', 'oNcLiCk', 'OnClick', 'ONLOAD', 'ONERROR']) {
      expect(isEventHandlerAttr(name), name).toBe(true)
    }
    for (const name of ['ONCE', 'Once', 'ONYX', 'Only', 'ON', 'ON-CLICK']) {
      expect(isEventHandlerAttr(name), name).toBe(false)
    }
  })

  it('covers the public list of names', () => {
    expect([...EVENT_HANDLER_ATTRS].filter((name) => !isEventHandlerAttr(name))).toEqual([])
  })

  it('goes by the form of the name, not by a list of names', () => {
    for (const name of ['onsomethingnew', 'ONSOMETHINGNEW', 'onx']) expect(isEventHandlerAttr(name), name).toBe(true)
  })

  it('passes ordinary words that start with "on", in any case', () => {
    const words = 'boarding ce demand going line ly screen set site stage to tology top ward yx'.split(' ')
    for (const word of words) {
      expect(isEventHandlerAttr(`on${word}`), word).toBe(false)
      expect(isEventHandlerAttr(`ON${word.toUpperCase()}`), word).toBe(false)
    }
    // Only the whole word is one: these are names of the form like any other.
    for (const name of ['oncely', 'onlyx', 'onsetup']) expect(isEventHandlerAttr(name), name).toBe(true)
  })

  it('refuses the camelCase prop spelling whatever follows it, also of a word', () => {
    for (const name of ['onScreen', 'onLine', 'onItem-selected', 'onA1']) expect(isEventHandlerAttr(name), name).toBe(true)
  })

  it('counts ASCII letters only', () => {
    for (const name of ['on\u212Aeydown', 'oncl\u0131ck', 'on\u017Fubmit', '\u00F6nclick']) {
      expect(isEventHandlerAttr(name), name).toBe(false)
    }
  })

  it('passes a short name, and one that is not "on"-prefixed', () => {
    for (const name of ['', 'o', 'on', 'id', 'class', 'href']) {
      expect(isEventHandlerAttr(name)).toBe(false)
    }
  })

  it('passes a name whose third character is neither a letter nor uppercase', () => {
    // `on-` / `on_` / `on1` are not handler spellings in any vocabulary.
    for (const name of ['on-click', 'on_click', 'on1click', 'on:click', 'onclick2', 'onclick-x', 'onclick\n']) {
      expect(isEventHandlerAttr(name)).toBe(false)
    }
  })
})

/**
 * The same rule for a sink that has the element. The element is only asked for
 * a custom element's own property, so plain objects stand in for elements here;
 * `event-handler-names.browser.test.tsx` in runtime-dom has the real ones.
 */
describe('isElementEventHandlerAttr', () => {
  const element = (localName: string, props: object = {}): Element => ({ localName, ...props }) as unknown as Element

  it('gives the answer of isEventHandlerAttr, whatever the element has', () => {
    const names = ['onclick', 'ONCLICK', 'onClick', 'onfocusin', 'onsomethingnew', 'once', 'online', 'ONCE', 'on', 'on-click', 'href', '']
    const elements = [
      element('div'),
      element('div', { onclick: null, online: true, onsomethingnew: 'x' }),
      element('my-el'),
      element('font-face'),
    ]
    for (const el of elements) {
      for (const name of names) expect(isElementEventHandlerAttr(el, name), `${el.localName} ${name}`).toBe(isEventHandlerAttr(name))
    }
  })

  it('lets an ordinary property of a custom element through', () => {
    const el = element('my-el', { onsale: false, onsteps: 'one', onlater: undefined, onclick: null, onready: () => {} })
    for (const name of ['onsale', 'onsteps', 'onlater']) expect(isElementEventHandlerAttr(el, name), name).toBe(false)
    // `null` until set and a function after: the shape of an event-handler property.
    for (const name of ['onclick', 'onready']) expect(isElementEventHandlerAttr(el, name), name).toBe(true)
    // The property has another name than these, so they would become attributes.
    for (const name of ['ONSALE', 'onSale']) expect(isElementEventHandlerAttr(el, name), name).toBe(true)
  })
})

describe('lowerAttrName', () => {
  it('lowercases ASCII letters and nothing else, as the HTML parser does', () => {
    expect(lowerAttrName('XLink:HREF')).toBe('xlink:href')
    expect(lowerAttrName('on\u212AeyDown')).toBe('on\u212Aeydown')
    expect(lowerAttrName('\u0130\u00C5')).toBe('\u0130\u00C5')
  })

  it('is the form isUrlAttr reads', () => {
    for (const name of ['HREF', 'formAction', 'xlink:HREF', 'href']) expect(isUrlAttr(name), name).toBe(true)
    for (const name of ['xlin\u212A:href', 'Xlin\u212A:href']) expect(isUrlAttr(name), name).toBe(false)
  })
})

describe('isElementReplacingProp', () => {
  it.each(['outerHTML', 'outerText'])('%s replaces the element', (key) => {
    expect(isElementReplacingProp(key)).toBe(true)
  })

  it.each(['innerHTML', 'dangerouslySetInnerHTML', 'textContent', 'outerhtml', 'title'])('%s does not', (key) => {
    expect(isElementReplacingProp(key)).toBe(false)
  })
})

describe('isRefusedName', () => {
  const el = { localName: 'div', onclick: null, title: '' } as unknown as Element

  it.each(['outerHTML', 'outerText', 'onclick', 'onClick', 'onzoom'])('refuses %s on an element', (key) => {
    expect(isRefusedName(el, key)).toBe(true)
  })

  it.each(['title', 'innerHTML', 'once', 'on-zoom'])('lets %s through', (key) => {
    expect(isRefusedName(el, key)).toBe(false)
  })
})
