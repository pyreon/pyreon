/**
 * Real-Chromium lock: a streamed `<Suspense>` ends as the string-mode page,
 * whatever its parent is.
 *
 * A late boundary used to stand in a `<div>`. The parser moves a `<div>` out of a
 * table, ends an `<svg>` with it and closes a `<p>` (some drop it in a `<select>`), so
 * the content came in another place or not at all. Its place is the comment range
 * of the boundary now, with an empty `<template>` in front, which the parser takes
 * everywhere, and an element that is closed to the parser waits for its content.
 *
 * `renderToStream` does not run in the page, so the bytes come from
 * `fixtures/stream-places.json`, which `stream-places-fixture.test.ts` keeps equal
 * to what the renderer writes. The browser's own parser reads them in an iframe,
 * so their scripts run as in a streamed document.
 */
import type { VNodeChild } from '@pyreon/core'
import { hydrateRoot, mount, onHydrationMismatch } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Boundary } from './_stream-places'
import { CLOSED_PLACES, MORE_PLACES, OPEN_PLACES, placePage, readyBoundary } from './_stream-places'
import fixture from './fixtures/stream-places.json'

type Place = (boundary: Boundary) => VNodeChild

const pinned = fixture as Record<string, { stream: string; string: string; failed: string; fallback: string }>
const LATE: Record<string, Place> = { ...OPEN_PLACES, ...MORE_PLACES }
const PLACES: Record<string, Place> = { ...LATE, ...CLOSED_PLACES }

/** Parse `html` as a document of its own, and return its `<body>`. */
async function parsed(html: string): Promise<HTMLElement> {
  const frame = document.createElement('iframe')
  document.body.appendChild(frame)
  const loaded = new Promise<void>((resolve) => frame.addEventListener('load', () => resolve(), { once: true }))
  frame.srcdoc = `<!doctype html><html><head></head><body>${html}</body></html>`
  await loaded
  const body = document.adoptNode(frame.contentDocument!.body)
  frame.remove()

  return body
}

/** The page as a tree: its markup, the namespace of each element, and what its shadow roots hold. */
function tree(body: HTMLElement): { html: string; elements: string[]; shadows: string[] } {
  const elements = [...body.querySelectorAll('*')]

  return {
    html: body.innerHTML,
    elements: elements.map((el) => `${el.localName} ${el.namespaceURI}`),
    shadows: elements.flatMap((el) => (el.shadowRoot ? [el.shadowRoot.innerHTML] : [])),
  }
}

/** Hydrate `html` onto the page: what did not match, and whether each element is still the one the server sent. */
async function hydrated(html: string, place: Place): Promise<{ mismatches: unknown[]; kept: boolean; text: string }> {
  const host = document.createElement('div')
  host.append(...(await parsed(html)).childNodes)
  document.body.appendChild(host)
  const server = [...host.querySelectorAll('*')]
  const mismatches: unknown[] = []
  const stop = onHydrationMismatch(({ timestamp: _timestamp, ...rest }) => void mismatches.push(rest))
  const dispose = hydrateRoot(host, placePage(place, readyBoundary) as never)
  stop()
  const now = [...host.querySelectorAll('*')]
  const text = host.textContent
  dispose()
  host.remove()

  return { mismatches, kept: now.length === server.length && now.every((el, i) => el === server[i]), text }
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

it('every page is pinned', () => {
  expect(Object.keys(pinned).toSorted()).toEqual(Object.keys(PLACES).toSorted())
})

describe('the content is where string mode has it', () => {
  for (const name of Object.keys(PLACES)) {
    it(name, async () => {
      const { stream, string } = pinned[name]!
      expect(tree(await parsed(stream))).toEqual(tree(await parsed(string)))
    })
  }

  it('a shadow root of the late content is one', async () => {
    const { shadows } = tree(await parsed(pinned['a shadow root in the late content']!.stream))
    expect(shadows).toEqual(['<slot></slot><b>shadow</b>'])
  })
})

describe('the fallback of a boundary that failed is where the content would be', () => {
  for (const name of Object.keys(PLACES)) {
    it(name, async () => {
      const { failed, fallback } = pinned[name]!
      const body = await parsed(failed)
      for (const place of body.querySelectorAll('[id^="pyreon-s-"]')) place.remove()
      expect(tree(body)).toEqual(tree(await parsed(fallback)))
    })
  }
})

/**
 * What the parser itself does not give back as it was written, in string mode too: it
 * puts a `<tbody>` around rows that stand in the `<table>`, and what these three hold
 * is text, or not in the document.
 */
const REBUILT = [
  'table, with rows',
  'table, a fallback with rows and content with a <tbody>',
  'table, a fallback and content with a <tbody>, behind rows',
  'one inside another, first in it, with rows in a <table>',
  'noscript',
  'iframe',
  'template',
]

describe('hydration takes the page as it takes the one of string mode', () => {
  for (const [name, place] of Object.entries(PLACES)) {
    it(name, async () => {
      const { stream, string } = pinned[name]!
      const result = await hydrated(stream, place)
      expect(result).toEqual(await hydrated(string, place))
      expect(result.kept && result.mismatches.length === 0).toBe(!REBUILT.includes(name))
    })
  }
})

const names = (els: Iterable<Element>): string[] => [...els].map((el) => `${el.localName} ${el.namespaceURI}`)

/** The page as the browser renders it without a server. */
function mounted(place: Place): { elements: string[]; text: string } {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const dispose = mount(placePage(place, readyBoundary) as never, host)
  const page = { elements: names(host.querySelectorAll('*')), text: host.textContent }
  dispose()
  host.remove()

  return page
}

/** What stands in the page for content that has not come: the `<template>` of each boundary, and its fallback. */
function waiting(host: HTMLElement): Set<Element> {
  const all = [...host.querySelectorAll('*')]
  const boundaries = all.filter((el) => el.id.startsWith('pyreon-s-'))

  return new Set(boundaries.flatMap((boundary) => all.filter((el) => el === boundary || isFallback(el, boundary))))
}

function isFallback(el: Element, boundary: Element): boolean {
  const range = document.createRange()
  range.setStartAfter(boundary)
  range.setEndBefore(endOf(boundary))

  return !el.contains(boundary) && range.intersectsNode(el)
}

/** The `<!--/$-->` of the range that a boundary opens. */
function endOf(boundary: Element): Node {
  const comments = document.createTreeWalker(document, NodeFilter.SHOW_COMMENT)
  comments.currentNode = boundary
  let open = 1
  while (open > 0) {
    const { data } = comments.nextNode() as Comment
    if (data === '$') open++
    else if (data === '/$') open--
  }

  return comments.currentNode
}

/**
 * Hydrate the page while its late parts are still on their way, then let them
 * come. The scripts of the page run in this document, as they would in a page
 * that hydrates itself.
 */
async function hydratedEarly(
  stream: string,
  place: Place,
): Promise<{ mismatches: unknown[]; elements: string[]; text: string; left: number; lost: string[] }> {
  const late = stream.indexOf('<template id="pyreon-t-')
  const helper = /<script>(function __NS[^]*?)<\/script>/.exec(stream)![1]!
  // oxlint-disable-next-line no-eval
  ;(0, eval)(helper)
  const host = document.createElement('div')
  host.append(...(await parsed(late < 0 ? stream : stream.slice(0, late))).childNodes)
  document.body.appendChild(host)
  const replaced = waiting(host)
  const server = [...host.querySelectorAll(':not(script)')].filter((el) => !replaced.has(el))
  const mismatches: unknown[] = []
  const stop = onHydrationMismatch(({ timestamp: _timestamp, ...rest }) => void mismatches.push(rest))
  const dispose = hydrateRoot(host, placePage(place, readyBoundary) as never)
  if (late >= 0) host.append(document.createRange().createContextualFragment(stream.slice(late)))
  stop()
  const result = {
    mismatches,
    elements: names(host.querySelectorAll('*')),
    text: host.textContent,
    left: host.querySelectorAll('[id^="pyreon-"], script').length,
    lost: names(server.filter((el) => !host.contains(el))),
  }
  dispose()
  host.remove()

  return result
}

describe('a page that hydrates before its late content comes', () => {
  for (const [name, place] of Object.entries(LATE)) {
    const rebuilt = REBUILT.includes(name)
    // The content is mounted, everything around the boundary is the server's.
    const taken = { mismatches: rebuilt ? expect.any(Array) : [], left: 0, lost: rebuilt ? expect.any(Array) : [] }

    it(`${name}: shows it once`, async () => {
      expect(await hydratedEarly(pinned[name]!.stream, place)).toEqual({ ...mounted(place), ...taken })
    })

    it(`${name}: a boundary that failed on the server loads in the browser`, async () => {
      expect(await hydratedEarly(pinned[name]!.failed, place)).toEqual({ ...mounted(place), ...taken })
    })
  }
})
