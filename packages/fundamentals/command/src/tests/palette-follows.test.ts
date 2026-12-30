/**
 * The props of an open `<CommandPalette>` that decide how it looks follow a value that changes, and the dialog on
 * the page stays the same one: a new dialog would lose the focus and the place in the list.
 */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import type { Samples } from '@pyreon/test-utils/follows'
import { follows, summary } from '@pyreon/test-utils/follows'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createCommands } from '../commands'
import type { CommandPaletteProps } from '../components'
import { CommandList, CommandPalette } from '../components'
import { createPalette } from '../palette'
import type { Palette, PaletteOptions } from '../palette-types'
import type { Commands } from '../types'

let commands: Commands
let palette: Palette

beforeEach(() => {
  // happy-dom has no layout: a list 200px high.
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200)
  commands = createCommands()
  commands.register(Array.from({ length: 30 }, (_, i) => ({ id: `c${i}`, title: `Command ${i}` })))
  palette = createPalette({ commands, hotkey: false })
  palette.open()
})

afterEach(() => {
  palette.dispose()
  commands.dispose()
  vi.restoreAllMocks()
})

type Look = Omit<CommandPaletteProps, keyof PaletteOptions>

const samples: Samples<Look> = {
  palette: 'the state of one palette: chosen once',
  class: ['one', 'two'],
  panelClass: ['one', 'two'],
  virtualizeAfter: [10, 100],
  rowHeight: { values: [20, 30], with: { virtualizeAfter: 10 } },
  dir: ['ltr', 'rtl'],
  children: [h('b', null, 'one'), h('b', null, 'two')],
}

it('an open <CommandPalette> follows every prop of its look', async () => {
  expect(summary(await follows<Look>(CommandPalette, samples, { props: { palette } }))).toEqual([])
})

it('a <CommandList> of a layout of your own follows its props', async () => {
  const { class: look, virtualizeAfter, rowHeight } = samples
  const around = (list: unknown) => h(CommandPalette, { palette }, list as never)
  expect(summary(await follows<Look>(CommandList, { class: look, virtualizeAfter, rowHeight }, { around }))).toEqual([])
})

it.each([
  ['class', 'one', 'two'],
  ['panelClass', 'one', 'two'],
  ['virtualizeAfter', 10, 100],
  ['rowHeight', 20, 30],
  ['dir', 'ltr', 'rtl'],
] as const)('keeps the open dialog when %s changes', async (prop, first, second) => {
  const value = signal<string | number>(first)
  const props = Object.defineProperty({ palette }, prop, { get: value, enumerable: true })
  const root = document.body.appendChild(document.createElement('div'))
  const end = mount(h(CommandPalette, props), root)
  await new Promise((resolve) => setTimeout(resolve, 0))
  const dialog = document.querySelector('dialog')
  const close = dialog!.querySelector<HTMLElement>('.pcmd-close')!
  close.focus()
  value.set(second)
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(document.querySelector('dialog')).toBe(dialog)
  expect(document.activeElement).toBe(close)
  end()
  root.remove()
})
