/**
 * Every prop of the parts of the palette follows a value that changes after mount: the page then looks like a page
 * mounted with the new value, written as JSX (through the real compiler) and with `h()` (`@pyreon/test-utils/follows`).
 */
import { h } from '@pyreon/core'
import type { ComponentFn, Props } from '@pyreon/core'
import { follows, type Samples, summary } from '@pyreon/test-utils/follows'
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
  type CommandPaletteProps,
  CommandShortcut,
  Highlight,
  type HighlightProps,
} from '../components'
import { createPalette } from '../palette'
import type { PaletteOptions, ResultItem } from '../palette-types'

const commands = createCommands()

commands.register([
  { id: 'copy', title: 'Copy', group: 'edit' },
  { id: 'paste', title: 'Paste', group: 'edit' },
  { id: 'slow', title: 'Slow', children: () => new Promise(() => {}) },
  { id: 'broken', title: 'Broken', children: () => Promise.reject(new Error('offline')) },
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
  const once = 'read once: a changed one is a new row'
  const row: Samples<CommandItemProps> = { ...word, item: once, style: ['color: red', 'color: blue'] }
  expect(await sweep(inPalette(CommandItem), row, { item: item('copy') })).toEqual([])
  const list: Samples<CommandGroupProps> = {
    ...word,
    group: once,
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

it('<CommandPalette>', async () => {
  const options = 'an option of createPalette, read when the palette is made'
  const samples: Samples<Omit<CommandPaletteProps, keyof PaletteOptions>> & Record<keyof PaletteOptions, string> = {
    ...word,
    palette: 'the palette that it shows, provided once',
    panelClass: ['one', 'two'],
    virtualizeAfter: [0, 300],
    rowHeight: { values: [40, 60], with: { virtualizeAfter: 0 } },
    dir: 'set on the dialog when the palette opens',
    commands: options,
    hotkey: options,
    placeholder: options,
    label: options,
    messages: options,
    onOpenChange: options,
    filter: options,
    emptyQuery: options,
    showDisabled: options,
    debounceMs: options,
    pageSize: options,
    restoreFocus: options,
  }
  const open: ComponentFn = (props) => {
    const palette = createPalette({ commands, hotkey: false })
    palette.open()

    return h(CommandPalette, Object.defineProperties({ palette }, Object.getOwnPropertyDescriptors(props)) as Props)
  }
  expect(await sweep(open, samples as Samples<CommandPaletteProps>)).toEqual([])
})
