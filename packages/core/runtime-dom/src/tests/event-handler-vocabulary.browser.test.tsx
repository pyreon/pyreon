/**
 * The rule for event-handler names holds for this browser's own vocabulary.
 *
 * `isEventHandlerAttr` goes by the form of a name (`on` + letters, except a few
 * ordinary words). This enumerates every `on*` handler property a real browser
 * exposes on the HTML, SVG and Window prototype chains and requires the rule to
 * cover it: a future handler that is spelled in another way, or that is one of
 * the ordinary words, fails here. Names without a property are run in
 * `event-handler-names.browser.test.tsx`.
 */
import { describe, expect, it } from 'vitest'
import { isEventHandlerAttr } from '@pyreon/core'

const SVG_NS = 'http://www.w3.org/2000/svg'

function collectHandlerNames(o: object | null, into: Set<string>): void {
  let cur: object | null = o
  while (cur) {
    for (const n of Object.getOwnPropertyNames(cur)) {
      // Whatever follows `on`: the rule has to know it.
      if (n.length > 2 && n.startsWith('on')) into.add(n)
    }
    cur = Object.getPrototypeOf(cur)
  }
}

describe('isEventHandlerAttr covers the browser vocabulary', () => {
  it('every `on*` property this browser exposes is an event-handler name', () => {
    const names = new Set<string>()
    // One element per prototype family that adds handlers of its own: HTML
    // globals, <body> (Window-reflecting), media, <canvas>, form controls, <dialog>,
    // plus SVG's root / animation / graphics elements, plus Window itself.
    for (const tag of ['div', 'body', 'video', 'canvas', 'input', 'dialog']) {
      collectHandlerNames(document.createElement(tag), names)
    }
    for (const tag of ['svg', 'animate', 'rect']) {
      collectHandlerNames(document.createElementNS(SVG_NS, tag), names)
    }
    collectHandlerNames(window as unknown as object, names)

    expect(names.size, 'the enumeration itself must not silently collapse').toBeGreaterThan(100)

    expect([...names].filter((n) => !isEventHandlerAttr(n)).sort()).toEqual([])
  })
})
