/**
 * A streamed `<Suspense>` whose content never came, in places where a parser
 * has its own rules (tables, svg, select). The HTML is what the server writes:
 * the fallback, in a range that opens with an empty `<template id="pyreon-s-…">`.
 * The other cases are in `hydrate-suspense-unsent.test.tsx`.
 */
import { type ComponentFn, h, Suspense, type VNode } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot, onHydrationMismatch } from '@pyreon/runtime-dom'
import { describe, expect, it } from 'vitest'

const unsent = (fallback: string) =>
  `<!--$--><template id="pyreon-s-0"></template>${fallback}<!--/$-->`

const row = (text: string) => `<tr><td>${text}</td></tr>`
const Row = (text: string | (() => string)) => h('tr', null, h('td', null, text))

interface Place {
  /** One piece of markup, as content and as fallback. */
  html: (text: string) => string
  view: (text: string | (() => string)) => VNode
  /** The markup around the boundary. */
  page: (part: string) => string
  around: (part: VNode) => VNode
}

const places: Record<string, Place> = {
  // The parser adds a <tbody>, and the end of the range lands in it.
  'rows straight in a table': {
    html: row,
    view: Row,
    page: (part) => `<table>${part}</table>`,
    around: (part) => h('table', null, part),
  },
  'rows straight in a table, with a row behind': {
    html: row,
    view: Row,
    page: (part) => `<table>${part}${row('last')}</table>`,
    around: (part) => h('table', null, part, Row('last')),
  },
  'rows in a tbody': {
    html: row,
    view: Row,
    page: (part) => `<table><tbody>${part}${row('last')}</tbody></table>`,
    around: (part) => h('table', null, h('tbody', null, part, Row('last'))),
  },
  'a tbody in a table': {
    html: (text) => `<tbody>${row(text)}</tbody>`,
    view: (text) => h('tbody', null, Row(text)),
    page: (part) => `<table>${part}</table>`,
    around: (part) => h('table', null, part),
  },
  // The <template> is an svg element here.
  'text in an svg': {
    html: (text) => `<text>${text}</text>`,
    view: (text) => h('text', null, text),
    page: (part) => `<svg>${part}<g></g></svg>`,
    around: (part) => h('svg', null, part, h('g', null)),
  },
  'an option in a select': {
    html: (text) => `<option>${text}</option>`,
    view: (text) => h('option', null, text),
    page: (part) => `<select>${part}</select>`,
    around: (part) => h('select', null, part),
  },
  'a span in a paragraph': {
    html: (text) => `<span>${text}</span>`,
    view: (text) => h('span', null, text),
    page: (part) => `<p>a${part}b</p>`,
    around: (part) => h('p', null, 'a', part, 'b'),
  },
}

describe('a streamed <Suspense> whose content did not come (real Chromium)', () => {
  it.each(Object.entries(places))('works with %s', async (_where, place) => {
    const host = document.createElement('div')
    host.innerHTML = place.page(unsent(place.html('wait')))
    document.body.append(host)
    const reported: string[] = []
    const stopReports = onHydrationMismatch((m) =>
      reported.push(`${m.type}: ${String(m.expected)}, ${String(m.actual)}`),
    )
    const plain = () => host.innerHTML.replace(/<!--.*?-->/g, '')
    const name = signal('Ann')
    let arrive = () => {}
    const arrived = new Promise<void>((resolve) => (arrive = resolve))
    const Later = async () => {
      await arrived

      return place.view(() => name())
    }
    const content = h(Later as unknown as ComponentFn, null)
    const stop = hydrateRoot(
      host,
      place.around(h(Suspense, { fallback: place.view('wait') }, content)),
    )
    expect(plain()).toBe(place.page(place.html('wait')))
    arrive()
    await expect.poll(plain).toBe(place.page(place.html('Ann')))
    name.set('Bob')
    expect(plain()).toBe(place.page(place.html('Bob')))
    expect(reported).toEqual([])
    stop()
    expect(plain()).toBe('')
    stopReports()
    host.remove()
  })
})
