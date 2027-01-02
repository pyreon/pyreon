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
const twice = 'Duplicate key "1" in <For> list. Keys must be unique.'

/** What the server had, what the browser has, which row of the server each row is then (-1: a new one), and what is reported. */
const LISTS: [name: string, server: Row['id'][], browser: Row['id'][], kept: number[], told: string[]][] = [
  ['the same rows', [1, 2, 3], [1, 2, 3], [0, 1, 2], []],
  ['keys that the marker writes in another way', ['a%b', 'c d'], ['a%b', 'c d'], [0, 1], []],
  ['another order', [1, 2, 3], [3, 1, 2], [2, 0, 1], [`Hydration mismatch (tag): expected row 3, got row 1 ${at}`]],
  ['one row more', [1, 2], [1, 2, 3], [0, 1, -1], [`Hydration mismatch (tag): expected 3 rows, got 2 rows ${at}`]],
  ['one row less', [1, 2, 3], [1, 3], [0, 2], [`Hydration mismatch (tag): expected 2 rows, got 3 rows ${at}`]],
  ['no row of the server', [1, 2], [8, 9], [-1, -1], [`Hydration mismatch (tag): expected row 8, got row 1 ${at}`]],
  ['a key that is there twice', [1, 2], [1, 1, 2], [0, 1], [`Hydration mismatch (tag): expected 3 rows, got 2 rows ${at}`, twice]],
]

describe.each([
  ['h()', byHand],
  ['a template', byTemplate],
])('a list with rows from %s', (_, row) => {
  it.each(LISTS)('%s', async (_name, server, browser, kept, reports) => {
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

/** What the server sent, the tree of the browser, whether the first element stays, the page then, and what is reported. */
const PAGES: [name: string, html: string, app: () => VNodeChild, stays: boolean, page: string, told: string[]][] = [
  ['another text', '<p>server</p>', () => h('p', null, 'browser'), true, '<p>browser</p>', ['(text): expected browser, got server at root > p > text']],
  ['another element', '<p>x</p>', () => h('section', null, 'x'), false, '<section>x</section>', ['(tag): expected section, got p at root > section']],
  ['more than the browser has', '<p>x</p><i>more</i>', () => h('p', null, 'x'), true, '<p>x</p>', ['(tag): expected nothing, got i at root']],
  ['nothing at all', '', () => h('p', null, 'x'), false, '<p>x</p>', ['(tag): expected p, got null at root > p']],
  ['another element than that of a template', '<p>x</p>', () => h(() => template('<div><b>x</b></div>', () => null), null), false, '<div><b>x</b></div>', ['(tag): expected div, got p at root > div']],
  [
    'another text in a template',
    '<p><b>server</b></p>',
    () => h(() => template('<p><b> </b></p>', (p) => _bindText(signal('browser'), p.firstChild?.firstChild as Text)), null),
    true,
    '<p><b>browser</b></p>',
    ['(text): expected browser, got server at root > p > b > reactive'],
  ],
  [
    'another text in the slot of a template',
    '<div><!--$--><i>1</i><u>2</u><!--/$--></div>',
    () => h(() => template('<div><!></div>', (div) => _mountSlot([h('i', null, '1'), h('u', null, '3')], div, div.firstChild as Node, false)), null),
    true,
    '<div><i>1</i><u>3</u></div>',
    ['(text): expected 3, got 2 at root > div > u > text'],
  ],
]

it.each(PAGES)('the server sent %s', (_name, html, app, stays, page, reports) => {
  box.innerHTML = html
  const first = box.firstElementChild
  const end = hydrateRoot(box, app() as never)
  expect(told).toEqual(reports.map((text) => `Hydration mismatch ${text}`))
  expect(box.innerHTML).toBe(page)
  expect(first !== null && box.contains(first)).toBe(stays)

  end()
  expect(box.innerHTML).toBe('')
})
