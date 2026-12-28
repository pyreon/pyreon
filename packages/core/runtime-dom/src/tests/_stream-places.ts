/**
 * Pages with a `<Suspense>` boundary in every kind of parent the HTML parser has
 * rules for: tables, lists, `<select>`, `<svg>`, `<math>` and the elements that
 * hold only text.
 *
 * `stream-places-fixture.test.ts` (node) renders each page with `renderToStream`
 * and `renderToString` and pins both in `fixtures/stream-places.json`;
 * `hydrate-stream-places.browser.test.ts` (real Chromium) parses the stream (its
 * scripts run), requires the string-mode document, and hydrates it.
 */
import { For, h, Show, Suspense } from '@pyreon/core'
import type { ComponentFn, VNodeChild } from '@pyreon/core'

/** A `<Suspense>` with this content and this fallback. */
export type Boundary = (content: VNodeChild, fallback: VNodeChild) => VNodeChild

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

const suspense = (child: () => unknown, fallback: VNodeChild): VNodeChild =>
  h(Suspense, { fallback }, h(child as unknown as ComponentFn, null))

/** The content comes after the shell, as on the server. */
export const lateBoundary: Boundary = (content, fallback) =>
  suspense(async () => {
    await wait(1)

    return content
  }, fallback)

/** The content is there at once, as in the browser when the page hydrates. */
export const readyBoundary: Boundary = (content, fallback) => suspense(() => content, fallback)

/** The content fails after the shell: the fallback stays. */
export const failedBoundary: Boundary = (_content, fallback) =>
  suspense(async () => {
    await wait(1)
    throw new Error('boom')
  }, fallback)

/** What a failed boundary shows for good. */
export const fallbackBoundary: Boundary = (_content, fallback) => readyBoundary(fallback, null)

const td = (text: string): VNodeChild => h('td', null, text)
const tr = (text: string): VNodeChild => h('tr', null, td(text))
const tbody = (...rows: VNodeChild[]): VNodeChild => h('tbody', null, ...rows)
const table = (...body: VNodeChild[]): VNodeChild => h('table', null, ...body)
const b = (text: string): VNodeChild => h('b', null, text)
const path = (d: string): VNodeChild => h('path', { d })

/** Elements the parser takes elements in. A late boundary in one is put into its place. */
export const OPEN_PLACES: Record<string, (boundary: Boundary) => VNodeChild> = {
  div: (at) => h('div', null, at(b('late'), h('i', null, 'wait'))),
  p: (at) => h('p', null, 'before ', at(b('late'), h('i', null, 'wait')), ' behind'),
  'p, with text': (at) => h('p', null, 'before ', at('late', 'wait'), ' behind'),
  h1: (at) => h('h1', null, at('late', 'wait')),
  span: (at) => h('span', null, at('late', 'wait')),
  button: (at) => h('button', null, at('late', 'wait')),
  a: (at) => h('a', { href: '/' }, at('late', 'wait')),
  ul: (at) => h('ul', null, h('li', null, 'one'), at(h('li', null, 'late'), h('li', null, 'wait')), h('li', null, 'two')),
  dl: (at) => h('dl', null, at(h('dt', null, 'late'), h('dt', null, 'wait')), h('dd', null, 'behind')),
  table: (at) => table(at(tbody(tr('late')), tbody(tr('wait'))), h('tfoot', null, tr('behind'))),
  'table, with rows': (at) => table(at(tr('late'), tr('wait'))),
  'table, a fallback with rows and content with a <tbody>': (at) => table(at(tbody(tr('late')), tr('wait')), tr('behind')),
  'table, a fallback with rows and content with a <tbody>, nothing behind': (at) => table(at(tbody(tr('late')), tr('wait'))),
  'table, a fallback and content with a <tbody>, behind rows': (at) => table(tr('before'), at(tbody(tr('late')), tbody(tr('wait')))),
  'table, behind a caption': (at) => table(h('caption', null, 'caption'), at(tbody(tr('late')), tbody(tr('wait')))),
  tbody: (at) => table(tbody(tr('before'), at(tr('late'), tr('wait')), tr('behind'))),
  tr: (at) => table(tbody(h('tr', null, td('before'), at(td('late'), td('wait')), td('behind')))),
  td: (at) => table(tbody(h('tr', null, h('td', null, at('late', 'wait')), td('behind')))),
  colgroup: (at) => table(h('colgroup', null, at(h('col', { span: 2 }), h('col', null))), tbody(tr('behind'))),
  select: (at) => h('select', null, at(h('option', null, 'late'), h('option', null, 'wait')), h('option', null, 'behind')),
  option: (at) => h('select', null, h('option', null, at('late', 'wait')), h('option', null, 'behind')),
  svg: (at) => h('svg', null, path('M0'), at(path('M1'), h('circle', null)), path('M2')),
  'svg g': (at) => h('svg', null, h('g', null, at(path('M1'), h('circle', null))), h('rect', null)),
  'svg text': (at) => h('svg', null, h('text', null, at('late', 'wait')), h('rect', null)),
  'svg foreignObject': (at) => h('svg', null, h('foreignObject', null, at(h('p', null, 'late'), h('p', null, 'wait'))), path('M2')),
  math: (at) => h('math', null, at(h('mi', null, 'late'), h('mi', null, 'wait')), h('mo', null, '+')),
  'svg desc': (at) => h('svg', null, h('desc', null, at(h('a', { href: '/' }, 'late'), h('i', null, 'wait'))), path('M2')),
  'math mtext, with a link': (at) => h('math', null, h('mtext', null, at(h('a', { href: '/' }, 'late'), h('button', null, 'wait'))), h('mo', null, '+')),
  'math mi, an <svg> in it': (at) => h('math', null, h('mi', null, h('svg', null, at(path('M1'), h('circle', null)))), h('mo', null, '+')),
  'math mtext': (at) => h('math', null, h('mtext', null, at(b('late'), h('i', null, 'wait'))), h('mo', null, '+')),
}

/** Elements whose content is text to the parser, or no part of the document. A boundary in one is waited for. */
export const CLOSED_PLACES: Record<string, (boundary: Boundary) => VNodeChild> = {
  title: (at) => h('title', null, at('late', 'wait')),
  'title, between texts': (at) => h('title', null, 'before ', at('late', 'wait'), ' behind'),
  'svg title': (at) => h('svg', null, h('title', null, at('late', 'wait')), h('rect', null)),
  textarea: (at) => h('textarea', null, at('late', 'wait')),
  noscript: (at) => h('noscript', null, at(b('late'), h('i', null, 'wait'))),
  iframe: (at) => h('iframe', null, at('late', 'wait')),
  template: (at) => h('template', null, at(b('late'), h('i', null, 'wait'))),
}

const raw = (html: string): VNodeChild => h('div', { dangerouslySetInnerHTML: { __html: html } })

/** More than one boundary, or content with rules of its own. */
export const MORE_PLACES: Record<string, (boundary: Boundary) => VNodeChild> = {
  'two in one table': (at) =>
    table(at(h('thead', null, tr('late head')), h('thead', null, tr('wait head'))), tbody(tr('before'), at(tr('late'), tr('wait')))),
  'two side by side in a row': (at) => table(tbody(h('tr', null, at(td('late 1'), td('wait 1')), at(td('late 2'), td('wait 2'))))),
  'one in each row of a <For>': (at) =>
    table(
      tbody(
        h(For<number>, {
          each: [1, 2],
          by: (id) => id,
          children: (id) => h('tr', null, td(`${id}`), at(td(`late ${id}`), td(`wait ${id}`))),
        }),
      ),
    ),
  'one inside another, first in it, with rows in a <table>': (at) =>
    table(at([at(tr('late inside'), tr('wait inside')), tr('late end')], tr('wait')), tr('behind')),
  'one inside another, in a table': (at) =>
    table(tbody(at([tr('late'), at(tr('late inside'), tr('wait inside')), tr('late end')], tr('wait')), tr('behind'))),
  'one inside another, in an <svg>': (at) =>
    h('svg', null, at(h('g', null, at(path('M1'), h('circle', null)), path('M2')), h('rect', null)), path('M3')),
  'an <svg> inside a <Show>': (at) =>
    h('div', null, h(Show, { when: () => true }, h('svg', null, at(path('M1'), h('circle', null)), path('M2')))),
  'a fallback with ranges of its own': (at) =>
    h('div', null, at(b('late'), h('i', null, () => 'wait ', h(Show, { when: () => true }, b('x')))), h('p', null, 'behind')),
  'a shadow root in the late content': (at) =>
    h('div', null, at(raw('<template shadowrootmode="open"><slot></slot><b>shadow</b></template>light'), 'wait'), 'behind'),
  'raw HTML that closes a <template> it did not open': (at) => h('div', null, at(raw('<b>late</b></template><i>end</i>'), 'wait'), 'behind'),
}

/** The app around the place, with text behind it that has to stay behind. */
export const placePage = (place: (boundary: Boundary) => VNodeChild, boundary: Boundary): VNodeChild =>
  h('main', null, h('h2', null, 'top'), place(boundary), h('footer', null, 'end'))
