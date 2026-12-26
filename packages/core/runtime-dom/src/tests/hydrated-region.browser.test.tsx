/**
 * Real-Chromium twin of `hydrated-region.test.tsx`: the visitor has typed before the page
 * is hydrated, and one place of it is another one in the browser. What stands beside that
 * place, and an element that both sides have in it, is the same element afterwards: its
 * text, its selection, the focus and the document of an `<iframe>` are still there.
 * Each page is hydrated twice, compiled and with `h()`.
 */
import { For, Fragment, h } from '@pyreon/core'
import { query } from '@pyreon/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { hydrateRoot, onHydrationMismatch } from '../index'
import * as compiled from './fixtures/hydrated-region.fixture'
import html from './fixtures/hydrated-region.json'

type Page = (props: compiled.Side) => unknown

const field = (id: string) => h('input', { id })
const Notice = (props: compiled.Side) => (props.client ? null : h('p', null, 'of the server'))

const Later = async (props: compiled.Side) => {
  await props.ready

  return h(Fragment, null, h('button', null, 'new'), field('same'))
}

const written: Record<keyof typeof html, Page> = {
  Between: (props) =>
    h(
      'main',
      null,
      h('nav', null, field('first'), h('iframe', { id: 'frame', title: 't' })),
      h('section', null, () => (props.client ? h(Fragment, null, h('button', null, 'new'), field('same')) : field('same'))),
      h('aside', null, field('last')),
    ),
  Tail: (props) => h('main', null, field('first'), h(Notice, { client: props.client }), h(() => field('last'), null)),
  Rows: (props) =>
    h(
      'ul',
      null,
      h(For<number>, {
        each: [1, 2, 3, 4],
        by: (n) => n,
        children: (n) => h('li', null, n === 2 && props.client ? h('button', null, 'new') : field(`row-${n}`)),
      }),
    ),
  Arrives: (props) => h('main', null, field('first'), h('section', null, () => (props.client ? h(Later as never, props as never) : field('same'))), field('last')),
}

const open: (() => void)[] = []

afterEach(() => {
  for (const close of open.splice(0).toReversed()) close()
})

const at = (id: string): HTMLInputElement => query<HTMLInputElement>(document, `#${id}`)

/** Type into each control, leave the focus in `focused` with a part of its text selected, hydrate. */
async function visit(name: keyof typeof html, App: Page, focused: string, ready?: Promise<void> | undefined) {
  const host = document.createElement('div')
  document.body.append(host)
  open.push(() => host.remove())
  host.innerHTML = html[name]
  for (const input of host.querySelectorAll('input')) await userEvent.type(input, `in ${input.id}`)
  for (const frame of host.querySelectorAll('iframe')) (frame.contentDocument as Document).title = 'in frame'
  at(focused).focus()
  at(focused).setSelectionRange(1, 4)
  const sent = new Map([...host.querySelectorAll('[id]')].map((el) => [el.id, el]))
  const reports: string[] = []
  open.push(onHydrationMismatch((m) => reports.push(m.type)), hydrateRoot(host, h(App as never, { client: true, ready })))

  return {
    host,
    reports,
    /** The controls that are the server's elements and hold what was typed. */
    kept: () => [...host.querySelectorAll('input')].filter((el) => sent.get(el.id) === el && el.value === `in ${el.id}`).map((el) => el.id),
    selected: () => {
      const el = document.activeElement as HTMLInputElement

      return el.localName === 'input' ? [el.id, el.selectionStart, el.selectionEnd] : [el.localName]
    },
  }
}

describe.each([
  ['compiled', compiled],
  ['h()', written],
] as const)('what the visitor typed and selected stays (real Chromium), %s', (_by, pages) => {
  it.each(['first', 'same', 'last'])('one place of the page has more in the browser, focus in %s', async (focused) => {
    const r = await visit('Between', pages.Between, focused)
    expect(r.host.querySelector('iframe')?.contentDocument?.title).toBe('in frame')
    expect(r.kept()).toEqual(['first', 'same', 'last'])
    expect(r.selected()).toEqual([focused, 1, 4])
    expect([...(r.host.querySelector('section')?.children ?? [])]).toEqual([r.host.querySelector('button'), at('same')])
    expect(r.reports.length).toBeGreaterThan(0)
  })

  it.each(['first', 'last'])('a component before the last one shows nothing in the browser, focus in %s', async (focused) => {
    const r = await visit('Tail', pages.Tail, focused)
    expect(r.kept()).toEqual(['first', 'last'])
    expect(r.selected()).toEqual([focused, 1, 4])
    expect(r.host.querySelector('p')).toBeNull()
    expect(r.reports.length).toBeGreaterThan(0)
  })

  it.each(['first', 'same', 'last'])('an async component is there later than the page, focus in %s', async (focused) => {
    const { promise, resolve } = Promise.withResolvers<void>()
    const r = await visit('Arrives', pages.Arrives, focused, promise)
    expect(r.host.querySelector('button')).toBeNull()
    expect(r.kept()).toEqual(['first', 'same', 'last'])
    expect(r.selected()).toEqual([focused, 1, 4])
    // The visitor goes on typing while it is loading.
    at('last').focus()
    at('last').setSelectionRange(99, 99)
    await userEvent.keyboard(', more')
    at(focused).focus()
    at(focused).setSelectionRange(1, 4)
    resolve()
    await expect.poll(() => r.host.querySelector('button')).not.toBeNull()
    expect([...(r.host.querySelector('section')?.children ?? [])]).toEqual([r.host.querySelector('button'), at('same')])
    expect(at('last').value).toBe('in last, more')
    expect(r.kept()).toEqual(['first', 'same'])
    expect(r.selected()).toEqual([focused, 1, 4])
    expect(r.reports.length).toBeGreaterThan(0)
  })

  it.each(['row-1', 'row-3', 'row-4'])('one row of a list is another one, focus in %s', async (focused) => {
    const r = await visit('Rows', pages.Rows, focused)
    expect(r.kept()).toEqual(['row-1', 'row-3', 'row-4'])
    expect(r.selected()).toEqual([focused, 1, 4])
    expect([...r.host.querySelectorAll('li')].map((li) => li.firstElementChild?.localName)).toEqual(['input', 'button', 'input', 'input'])
    expect(r.reports.length).toBeGreaterThan(0)
  })
})
