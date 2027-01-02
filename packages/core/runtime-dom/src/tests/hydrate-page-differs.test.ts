/**
 * Pages where the browser renders something else than the server sent, built by
 * `h()` and by compiled templates: what is reported, which nodes of the server
 * stay, and what the page is afterwards. An app without a template does not
 * carry what only a template asks for, and a list finds its rows in another way
 * when they are not those of the server: none of these answers depends on it.
 */
import { For, h, type VNodeChild } from '@pyreon/core'
import { type Signal, signal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { _bindText, _mountSlot, _tpl, hydrateRoot } from '../index'

let told: string[]
let box: HTMLElement

beforeEach(() => {
  told = []
  const tell = (text: unknown): number => told.push(String(text).split('\n')[0]?.replace('[Pyreon] ', '') ?? '')
  vi.spyOn(console, 'warn').mockImplementation(tell)
  vi.spyOn(console, 'error').mockImplementation(tell)
  box = document.body.appendChild(document.createElement('div'))
})

afterEach(() => {
  vi.restoreAllMocks()
  box.remove()
})

interface Row {
  id: number | string
  name: Signal<string>
}

const rowsOf = (ids: Row['id'][]): Row[] => ids.map((id) => ({ id, name: signal(`n${id}`) }))

/** As the compiler writes it: a component may return it, and the types of a child do not say so. */
const template = (html: string, bind: (el: HTMLElement) => (() => void) | null): VNodeChild => _tpl(html, bind) as never

const byHand = (row: Row): VNodeChild => h('li', null, h('b', null, () => row.name()))

const byTemplate = (row: Row): VNodeChild =>
  template('<li><b> </b></li>', (li) => _bindText(row.name, li.firstChild?.firstChild as Text))

const list = (each: () => Row[], row: (row: Row) => VNodeChild): VNodeChild =>
  h('ul', null, h(For, { each, by: (item: Row) => item.id, children: row }))

const words = (): (string | null)[] => [...box.querySelectorAll('li')].map((li) => li.textContent)

const at = 'at root > ul > For'

interface ListPage {
  name: string
  server: Row['id'][]
  browser: Row['id'][]
  /** Which row of the server each row is afterwards, -1 for a new one. */
  kept: number[]
  reports: string[]
}

const LISTS: ListPage[] = [
  { name: 'the same rows', server: [1, 2, 3], browser: [1, 2, 3], kept: [0, 1, 2], reports: [] },
  { name: 'keys that the marker writes in another way', server: ['a%b', 'c d'], browser: ['a%b', 'c d'], kept: [0, 1], reports: [] },
  { name: 'another order', server: [1, 2, 3], browser: [3, 1, 2], kept: [2, 0, 1], reports: [`Hydration mismatch (tag): expected row 3, got row 1 ${at}`] },
  { name: 'one row more', server: [1, 2], browser: [1, 2, 3], kept: [0, 1, -1], reports: [`Hydration mismatch (tag): expected 3 rows, got 2 rows ${at}`] },
  { name: 'one row less', server: [1, 2, 3], browser: [1, 3], kept: [0, 2], reports: [`Hydration mismatch (tag): expected 2 rows, got 3 rows ${at}`] },
  { name: 'no row of the server', server: [1, 2], browser: [8, 9], kept: [-1, -1], reports: [`Hydration mismatch (tag): expected row 8, got row 1 ${at}`] },
  {
    name: 'a key that is there twice',
    server: [1, 2],
    browser: [1, 1, 2],
    kept: [0, 1],
    reports: [`Hydration mismatch (tag): expected 3 rows, got 2 rows ${at}`, 'Duplicate key "1" in <For> list. Keys must be unique.'],
  },
]

describe.each([
  ['h()', byHand],
  ['a template', byTemplate],
])('a list with rows from %s', (_, row) => {
  it.each(LISTS)('$name', async ({ server, browser, kept, reports }) => {
    box.innerHTML = await renderToString(list(() => rowsOf(server), byHand) as never)
    const sent = [...box.querySelectorAll('li')]
    const rows = signal(rowsOf(browser))
    const end = hydrateRoot(box, list(rows, row))
    const shown = [...new Set(browser)].map((id) => `n${id}`)
    expect(told).toEqual(reports)
    expect(words()).toEqual(shown)
    expect([...box.querySelectorAll('li')].map((li) => sent.indexOf(li))).toEqual(kept)

    // It is the list of the browser from here: a name and the order.
    rows().at(-1)?.name.set('changed')
    rows.set([...rows()].reverse())
    expect(words()).toEqual(['changed', ...shown.slice(0, -1).reverse()])

    end()
    expect(box.innerHTML).toBe('')
  })
})

interface SinglePage {
  name: string
  html: string
  app: () => VNodeChild
  /** Is the first element of the server still there afterwards? */
  stays: boolean
  page: string
  report: string
}

const PAGES: SinglePage[] = [
  { name: 'another text', html: '<p>server</p>', app: () => h('p', null, 'browser'), stays: true, page: '<p>browser</p>', report: '(text): expected browser, got server at root > p > text' },
  { name: 'another element', html: '<p>x</p>', app: () => h('section', null, 'x'), stays: false, page: '<section>x</section>', report: '(tag): expected section, got p at root > section' },
  { name: 'more than the browser has', html: '<p>x</p><i>more</i>', app: () => h('p', null, 'x'), stays: true, page: '<p>x</p>', report: '(tag): expected nothing, got i at root' },
  { name: 'nothing at all', html: '', app: () => h('p', null, 'x'), stays: false, page: '<p>x</p>', report: '(tag): expected p, got null at root > p' },
  {
    name: 'another element than that of a template',
    html: '<p>x</p>',
    app: () => h(() => template('<div><b>x</b></div>', () => null), null),
    stays: false,
    page: '<div><b>x</b></div>',
    report: '(tag): expected div, got p at root > div',
  },
  {
    name: 'another text in a template',
    html: '<p><b>server</b></p>',
    app: () => h(() => template('<p><b> </b></p>', (p) => _bindText(signal('browser'), p.firstChild?.firstChild as Text)), null),
    stays: true,
    page: '<p><b>browser</b></p>',
    report: '(text): expected browser, got server at root > p > b > reactive',
  },
  {
    name: 'another text in the slot of a template',
    html: '<div><!--$--><i>1</i><u>2</u><!--/$--></div>',
    app: () => h(() => template('<div><!></div>', (div) => _mountSlot([h('i', null, '1'), h('u', null, '3')], div, div.firstChild as Node, false)), null),
    stays: true,
    page: '<div><i>1</i><u>3</u></div>',
    report: '(text): expected 3, got 2 at root > div > u > text',
  },
]

it.each(PAGES)('the server sent $name', ({ html, app, stays, page, report }) => {
  box.innerHTML = html
  const first = box.firstElementChild
  const end = hydrateRoot(box, app() as never)
  expect(told).toEqual([`Hydration mismatch ${report}`])
  expect(box.innerHTML).toBe(page)
  expect(first !== null && box.contains(first)).toBe(stays)

  end()
  expect(box.innerHTML).toBe('')
})
