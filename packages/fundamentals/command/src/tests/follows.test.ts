/**
 * Every prop of the parts of the palette follows a value that changes after mount: the page then looks like a page
 * mounted with the new value, written as JSX (through the real compiler) and with `h()` (`@pyreon/test-utils/follows`).
 * `<CommandPalette>` has a file of its own, `palette-follows.test.ts`.
 */
import { h } from '@pyreon/core'
import type { ComponentFn } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { queryAll } from '@pyreon/test-utils'
import { type Act, follows, followsActs, type Samples, summary } from '@pyreon/test-utils/follows'
import { expect, it } from 'vitest'
import { createCommands } from '../commands'
import {
  CommandEmpty,
  CommandError,
  type CommandErrorProps,
  CommandGroup,
  type CommandGroupProps,
  CommandInput,
  CommandItem,
  type CommandItemProps,
  CommandList,
  type CommandListProps,
  CommandLoading,
  CommandPalette,
  CommandShortcut,
  Highlight,
  type HighlightProps,
} from '../components'
import { createPalette } from '../palette'
import type { Palette, ResultItem } from '../palette-types'

const commands = createCommands()
const subtitle = signal('')
const reason = signal('')

commands.register([
  { id: 'copy', title: 'Copy', group: 'edit' },
  { id: 'paste', title: 'Paste', group: 'edit' },
  { id: 'slow', title: 'Slow', children: () => new Promise(() => {}) },
  { id: 'broken', title: 'Broken', children: () => Promise.reject(new Error('offline')) },
  { id: 'locked', title: 'Locked', subtitle, enabled: false, disabledReason: reason },
])

/** The part inside a palette that is open, on `page` if there is one, with `query` typed. */
const inPalette =
  (part: unknown, page?: string, query = ''): ComponentFn =>
  (props) => {
    const palette = createPalette({ commands, hotkey: false, debounceMs: 0 })
    palette.open(page)
    palette.setQuery(query)

    return h(CommandPalette, { palette }, h(part as ComponentFn, props))
  }

/** The palette counts its own ids. */
const plain = (page: string): string => page.replace(/pcmd-[a-z]+-\d+/g, 'id')

const sweep = async <P>(component: unknown, samples: Samples<P>, props: Record<string, unknown> = {}): Promise<string[]> =>
  summary((await follows<P>(component, samples, { props })).filter(({ page, fresh }) => plain(page) !== plain(fresh)))

const item = (title: string): ResultItem => ({
  id: title,
  command: { id: title, title },
  title,
  subtitle: undefined,
  ranges: [],
  subtitleRanges: [],
  group: undefined,
  enabled: true,
  disabledReason: undefined,
  recent: false,
  hasPage: false,
  shortcuts: [],
  index: 0,
})

const word = { class: ['one', 'two'], children: ['one', 'two'] } as const

it('<Highlight> and <CommandShortcut>', async () => {
  const highlight: Samples<HighlightProps> = {
    text: { values: ['copy', 'paste'], with: { ranges: [[0, 2]] }, optional: false },
    ranges: { values: [[[0, 1]], [[1, 3]]], with: { text: 'copy' }, optional: false },
    markClass: { values: ['one', 'two'], with: { text: 'copy', ranges: [[0, 2]] } },
  }
  expect(await sweep(Highlight, highlight)).toEqual([])
  const shortcut: Samples<{ shortcut?: string; class?: string; children?: unknown }> = { ...word, shortcut: ['⌘K', '⌘P'] }
  expect(await sweep(CommandShortcut, shortcut)).toEqual([])
})

it('<CommandInput>, <CommandEmpty>, <CommandLoading> and <CommandError>', async () => {
  expect(await sweep<{ class?: string }>(inPalette(CommandInput), { class: word.class })).toEqual([])
  expect(await sweep<{ class?: string; children?: unknown }>(inPalette(CommandEmpty, undefined, 'nothing'), word)).toEqual([])
  expect(await sweep<{ class?: string; children?: unknown }>(inPalette(CommandLoading, 'slow'), word)).toEqual([])
  const error: Samples<CommandErrorProps> = { ...word, retry: [true, false], retryClass: { values: ['one', 'two'], with: { retry: true } } }
  expect(await sweep(inPalette(CommandError, 'broken'), error)).toEqual([])
})

it('<CommandItem> and <CommandGroup>', async () => {
  const row: Samples<CommandItemProps> = { ...word, item: { once: [item('copy'), item('paste')] }, style: ['color: red', 'color: blue'] }
  expect(await sweep(inPalette(CommandItem), row, { item: item('copy') })).toEqual([])
  const list: Samples<CommandGroupProps> = {
    ...word,
    group: { once: [{ id: 'edit', title: 'Edit', items: [item('copy')] }, { id: 'more', title: 'More', items: [item('paste')] }] },
    headingClass: ['one', 'two'],
  }
  expect(await sweep(inPalette(CommandGroup), list, { group: { id: 'edit', title: 'Edit', items: [item('copy')] } })).toEqual([])
})

it('<CommandList>', async () => {
  const list: Samples<CommandListProps> = {
    ...word,
    virtualizeAfter: [0, 300],
    rowHeight: { values: [40, 60], with: { virtualizeAfter: 0 } },
  }
  expect(await sweep(inPalette(CommandList), list)).toEqual([])
})

it('an open palette shows what happens to it, also in a list of which only the rows in view are drawn', async () => {
  const palette = (virtualizeAfter: number, act: (palette: Palette, root: HTMLElement) => unknown): Act => {
    const shown = createPalette({ commands, hotkey: false, debounceMs: 0, showDisabled: true })
    const page = () => {
      // One palette is open at a time: opening the next one closes this one.
      if (!shown.isOpen()) shown.open()

      return h(CommandPalette, { palette: shown, virtualizeAfter })
    }

    return { page, act: (root) => act(shown, root) }
  }
  let unregister = () => {}
  for (const after of [0, 300]) {
    const acts = {
      'the next row': palette(after, (shown) => shown.move(1)),
      'a pointer on a row': palette(after, () => queryAll(document, '[role=option]')[2]!.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }))),
      'a query': palette(after, (shown) => shown.setQuery('past')),
      'a query without a result': palette(after, (shown) => shown.setQuery('zzz')),
      'a page that loads': palette(after, (shown) => shown.open('slow')),
      'another subtitle': palette(after, () => subtitle.set(`since ${after}`)),
      'another reason': palette(after, () => reason.set(`since ${after}`)),
      'a new command': palette(after, () => {
        unregister = commands.register({ id: 'new', title: 'New', group: 'edit' })
      }),
    }
    expect(await followsActs(acts)).toEqual([])
    unregister()
  }
})
