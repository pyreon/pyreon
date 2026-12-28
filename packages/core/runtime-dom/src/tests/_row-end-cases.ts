/**
 * Lists whose rows show nothing when they are mounted and something later, for
 * `row-end.test.tsx` (happy-dom) and `row-end.browser.test.tsx` (Chromium).
 *
 * Until a slot has a value it is held by a comment, which goes when the value
 * is there. The list kept that comment as the end of the row, and the next move
 * looked for it forever. A test's timeout cannot end a loop that never pauses,
 * so `limitMoves` does.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { For, Fragment, h, lazy, Match, Show, Switch } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { expect, vi } from 'vitest'
import { mount } from '../index'

export interface RowsProps {
  list: () => number[]
  open: () => boolean
  /** A `lazy()` whose chunk comes when the test opens the rows. */
  Late: ComponentFn<{ n: number }>
}

type Pages = Record<string, ComponentFn<RowsProps>>

const Content = (props: { n: number }) => h('p', null, props.n)

const page = (rows: VNodeChild) => h('main', null, rows, h('u', null, 'z'))

const forRows = (list: () => number[], children: (n: number) => VNodeChild) =>
  h(For, { each: list, by: (n: number) => n, children } as never)

/** The pages of `fixtures/row-end.fixture.tsx`, built with `h()`. */
export const H_PAGES: Pages = {
  ShowRows: (props) => page(forRows(props.list, (n) => h(Show, { when: () => props.open() }, h('p', null, n)))),
  FunctionRows: (props) =>
    page(forRows(props.list, (n) => h(() => () => (props.open() ? h('p', null, n) : null), null))),
  LazyRows: (props) => page(forRows(props.list, (n) => h(props.Late, { n }))),
  LastPartRows: (props) =>
    page(
      forRows(props.list, (n) =>
        h(Fragment, null, h('i', null, n), h(Switch, null, h(Match, { when: () => props.open() }, h('p', null, n)))),
      ),
    ),
  MappedRows: (props) =>
    page(() => props.list().map((n) => h(Show, { key: n, when: () => props.open() }, h('p', null, n)))),
  NestedRows: (props) =>
    page(
      forRows(props.list, (n) =>
        forRows(props.list, (m) => h(Show, { when: () => props.open() }, h('p', null, `${n}-${m}`))),
      ),
    ),
}

export const ROW_KINDS = [
  ['ShowRows', '<Show> as the row'],
  ['FunctionRows', 'a component that returns a function'],
  ['LazyRows', 'a lazy() component whose chunk comes later'],
  ['LastPartRows', 'an element, then a <Switch>'],
  ['MappedRows', '<Show> in a .map() with keys'],
  ['NestedRows', 'a list in a list'],
] as const

type Kind = (typeof ROW_KINDS)[number][0]

/** What the row `n` shows. */
function row(kind: Kind, n: number, list: number[], open: boolean): string {
  const before = kind === 'LastPartRows' ? `<i>${n}</i>` : ''
  if (!open) return before
  if (kind === 'NestedRows') return list.map((m) => `<p>${n}-${m}</p>`).join('')

  return `${before}<p>${n}</p>`
}

const ORDERS = [
  [1, 2, 3],
  [1, 3, 2],
  [2, 1, 3],
  [2, 3, 1],
  [3, 1, 2],
  [3, 2, 1],
]

/** Makes a move that never ends an error. Restored by `vi.restoreAllMocks()`. */
export function limitMoves(): void {
  let left = 20_000
  const count = () => {
    if (left-- <= 0) throw new Error('A move that does not end')
  }
  const insert = Node.prototype.insertBefore
  vi.spyOn(Node.prototype, 'insertBefore').mockImplementation(function (this: Node, node, before) {
    count()

    return insert.call(this, node, before)
  } as typeof insert)
  const proto = Element.prototype as { moveBefore?: (node: Node, before: Node | null) => void }
  const move = proto.moveBefore
  if (move === undefined) return
  vi.spyOn(proto as Required<typeof proto>, 'moveBefore').mockImplementation(function (this: Element, node, before) {
    count()
    move.call(this, node, before)
  })
}

function start(pages: Pages, kind: Kind) {
  // An error in a list's effect goes to the console, not to the caller.
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  const host = document.createElement('div')
  document.body.appendChild(host)
  const list = signal([1, 2, 3])
  const open = signal(false)
  let arrive = (_chunk: { default: typeof Content }) => {}
  const chunk = new Promise<{ default: typeof Content }>((done) => (arrive = done))
  const Late = lazy<{ n: number }>(() => chunk)
  const stop = mount(h(pages[kind]!, { list, open, Late }), host)
  const check = () => {
    const rows = list().map((n) => row(kind, n, list(), open()))
    expect(errors.mock.calls.join('\n')).toBe('')
    expect(host.innerHTML.replace(/<!--.*?-->/g, '')).toBe(`<main>${rows.join('')}<u>z</u></main>`)
  }

  return {
    content: () => new Map([...host.querySelectorAll('p')].map((p) => [p.textContent, p])),
    change(next: number[]) {
      list.set(next)
      check()
    },
    async show(value: boolean) {
      open.set(value)
      arrive({ default: Content })
      await Late.preload()
      check()
    },
    stop() {
      stop()
      expect(host.innerHTML).toBe('')
      host.remove()
    },
  }
}

/** Every order of three rows before they have content, then every order after. */
export async function everyOrder(pages: Pages, kind: Kind): Promise<void> {
  for (const before of ORDERS) {
    for (const after of ORDERS) {
      const app = start(pages, kind)
      app.change(before)
      await app.show(true)
      const content = app.content()
      app.change(after)
      for (const [text, p] of app.content()) expect(p === content.get(text)).toBe(true)
      app.stop()
    }
  }
}

/** One list through every kind of change. */
export async function everyChange(pages: Pages, kind: Kind): Promise<void> {
  const app = start(pages, kind)
  await app.show(true)
  app.change([1, 4, 2, 3])
  app.change([5, 1, 4, 2, 3, 6])
  app.change([5, 1, 2, 3, 6])
  app.change([6, 1, 2, 3, 5])
  if (kind !== 'LazyRows') await app.show(false)
  app.change([3, 6, 7, 1, 5, 2])
  await app.show(true)
  app.change([1, 5, 7, 3, 2, 6])
  app.change([])
  app.change([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
  app.change([12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1])
  app.change([20, 1, 21])
  app.stop()
}
