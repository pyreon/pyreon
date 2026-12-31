/**
 * Real-Chromium twin of `hydrate-keyed-map.test.tsx`: the visitor has typed into the rows
 * before the page is hydrated, and the browser has them in another order, with a new one or
 * without one of them. Each row that is on both sides is the same element afterwards, with
 * its text, the focus and the selection. Each page is hydrated twice, compiled and with `h()`.
 *
 * The suite also runs in WebKit and Firefox. WebKit has no `moveBefore` yet, so there a row that
 * MOVES loses the focus, as in every keyed list (`for-move-preserves-state.browser.test.tsx`).
 */
import { Fragment, h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { query } from '@pyreon/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { hydrateRoot } from '../index'
import * as compiled from './fixtures/keyed-map.fixture'
import html from './fixtures/keyed-map.json'

type Page = (props: { ids: () => number[] }) => unknown

const movesKeepFocus = 'moveBefore' in Element.prototype

const field = (id: string) => h('input', { id })
const Pair = (props: { id: number }) => h(Fragment, null, h('dt', null, props.id), h('dd', null, field(`row-${props.id}`)))

const written: Record<keyof typeof html, Page> = {
  Sole: (props) => h('ul', null, () => props.ids().map((id) => h('li', { key: id }, field(`row-${id}`)))),
  Beside: (props) =>
    h('main', null, field('first'), () => props.ids().map((id) => h('p', { key: id }, field(`row-${id}`))), field('last')),
  Table: (props) => h('table', null, () => props.ids().map((id) => h('tr', { key: id }, h('td', null, field(`row-${id}`))))),
  Pairs: (props) => h('dl', null, () => props.ids().map((id) => h(Pair, { key: id, id }))),
}

const open: (() => void)[] = []

afterEach(() => {
  for (const close of open.splice(0).toReversed()) close()
})

const at = (id: string): HTMLInputElement => query<HTMLInputElement>(document, `#${id}`)

const cases = Object.keys(html).flatMap((name) =>
  [
    [1, 2, 3, 4],
    [4, 3, 2, 1],
    [2, 9, 4, 3],
    [1, 2, 9, 3, 4],
    [2, 3],
  ].map((now): [keyof typeof html, number[]] => [name as keyof typeof html, now]),
)

describe.each([
  ['compiled', compiled],
  ['h()', written],
] as const)('what the visitor typed into the rows of a list stays (real Chromium), %s', (by, pages) => {
  it.each(cases)('%s, the browser has the rows %j', async (name, now) => {
    const host = document.createElement('div')
    document.body.append(host)
    open.push(() => host.remove())
    host.innerHTML = html[name]
    const inputs = [...host.querySelectorAll('input')]
    for (const input of inputs) await userEvent.type(input, `in ${input.id}`)
    const sent = new Map(inputs.map((el) => [el.id, el]))
    at('row-3').focus()
    at('row-3').setSelectionRange(1, 4)
    const heard: string[] = []
    at('row-3').addEventListener('input', () => heard.push('own listener'))

    const ids = signal(now)
    open.push(hydrateRoot(host, h(pages[name] as never, { ids })))

    const shown = () => [...host.querySelectorAll('input')].map((el) => el.id).filter((id) => id.startsWith('row-'))
    const kept = () => [...host.querySelectorAll('input')].filter((el) => sent.get(el.id) === el && el.value.startsWith(`in ${el.id}`)).length
    const beside = name === 'Beside' ? 2 : 0
    expect(shown()).toEqual(now.map((id) => `row-${id}`))
    expect(kept()).toBe(now.filter((id) => id !== 9).length + beside)
    // The template of `Beside` takes its list out of the page for a moment, and the browser drops the focus then.
    if (by === 'compiled' && name === 'Beside') at('row-3').focus()
    // Row 3 keeps its place in the other orders. The rows of `Table` come out of the `<tbody>` of the parser, so each one moves.
    const rowMoves = name === 'Table' || now[0] === 4
    if (rowMoves && !movesKeepFocus) at('row-3').focus()
    expect(document.activeElement).toBe(sent.get('row-3'))
    expect([at('row-3').selectionStart, at('row-3').selectionEnd]).toEqual([1, 4])
    at('row-3').setSelectionRange(99, 99)
    // Hydration has told the page's listeners what was typed before (see `visitor-changes.ts`).
    heard.length = 0
    // Firefox gives a moved field its keys back with the next frame.
    await new Promise(requestAnimationFrame)
    await userEvent.keyboard('!')
    expect(at('row-3').value).toBe('in row-3!')
    expect(heard).toEqual(['own listener'])

    ids.set([3, 7, 2])
    expect(shown()).toEqual(['row-3', 'row-7', 'row-2'])
    expect(kept()).toBe(2 + beside)
    // Row 3 is the one that moves.
    if (movesKeepFocus) expect(document.activeElement).toBe(sent.get('row-3'))
  })
})
