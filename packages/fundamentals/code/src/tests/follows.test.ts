/** `class` and `style` of the editors, and the tab bar, follow what changes after mount (`@pyreon/test-utils/follows`). */
import { ColorModeProvider, h } from '@pyreon/core'
import type { ComponentFn } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mountReactive, queryAll } from '@pyreon/test-utils'
import { type Act, follows, followsActs, type Samples, summary } from '@pyreon/test-utils/follows'
import { expect, it } from 'vitest'
import { CodeEditor } from '../components/code-editor'
import { DiffEditor } from '../components/diff-editor'
import { TabbedEditor } from '../components/tabbed-editor'
import { createEditor } from '../editor'
import { createTabbedEditor } from '../tabbed-editor'
import type { CodeEditorProps, DiffEditorProps, TabbedEditorInstance, TabbedEditorProps } from '../types'

const box = { class: ['one', 'two'], style: ['color: red', 'color: blue'] } as const

const tabsOf = (...names: string[]): TabbedEditorInstance => createTabbedEditor({ tabs: names.map((name) => ({ name, value: name })) })

const sweep = async <P>(component: unknown, samples: Samples<P>, props: Record<string, unknown>): Promise<string[]> =>
  summary(await follows<P>(component as ComponentFn, samples, { props }))

it('<CodeEditor> and <TabbedEditor>', async () => {
  const instance = createEditor({ value: 'one' })
  expect(await sweep<CodeEditorProps>(CodeEditor, { ...box, instance: 'mounted into the element once: the test below' }, { instance })).toEqual([])
  const tabs = tabsOf('a.ts', 'b.ts')
  expect(await sweep<TabbedEditorProps>(TabbedEditor, { ...box, instance: { once: [tabs, tabsOf('c.ts')] } }, { instance: tabs })).toEqual([])
})

it('<CodeEditor> gives the colour mode of the app to the editor that it shows', () => {
  const [shown, later] = [createEditor({ value: 'one' }), createEditor({ value: 'two' })]
  const mode = signal<'light' | 'dark'>('light')
  const instance = signal(shown)
  const editor = h(CodeEditor, Object.defineProperty({ instance: shown }, 'instance', { get: instance }))
  const { cleanup } = mountReactive(h(ColorModeProvider, { mode: () => mode() }, editor))
  instance.set(later)
  mode.set('dark')
  expect([shown.theme(), later.theme()]).toEqual(['dark', 'light'])
  cleanup()
})

it('<TabbedEditor> shows what happens to its tabs', async () => {
  const bar = (act: (tabs: TabbedEditorInstance, root: HTMLElement) => unknown): Act => {
    const tabs = tabsOf('a.ts', 'b.ts', 'c.ts')

    return { page: () => h(TabbedEditor, { instance: tabs }), act: (root) => act(tabs, root) }
  }
  const press = (key: string) => (_: unknown, root: HTMLElement) => queryAll(root, '[role=tab]')[0]!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  expect(
    await followsActs({
      'a click on another tab': bar((_, root) => queryAll(root, '[role=tab]')[1]!.click()),
      'a click on a close button': bar((_, root) => queryAll(root, '.pyreon-tab-close')[0]!.click()),
      'the arrow key': bar(press('ArrowRight')),
      'the End key': bar(press('End')),
      'the Delete key': bar(press('Delete')),
      'another tab': bar((tabs) => tabs.switchTab('b.ts')),
      'a changed tab': bar((tabs) => tabs.setModified('a.ts', true)),
      'a new name': bar((tabs) => tabs.renameTab('b.ts', 'new.ts')),
      'a new tab': bar((tabs) => tabs.openTab({ name: 'd.ts', value: 'd', closable: false })),
      'a tab that moves': bar((tabs) => tabs.moveTab(0, 2)),
      'a tab that cannot be closed any more': bar((tabs) => tabs.tabs.update((all) => all.map((tab) => ({ ...tab, closable: false })))),
      'no tab': bar((tabs) => tabs.closeAll()),
      'the dark theme': bar((tabs) => tabs.editor.theme.set('dark')),
    }),
  ).toEqual([])
})

it('<DiffEditor>', async () => {
  const inside = 'part of the editor, see code.browser.test.tsx'
  const diff: Samples<DiffEditorProps> = {
    ...box,
    original: inside,
    modified: inside,
    language: inside,
    theme: inside,
    inline: inside,
    readOnly: inside,
    nonce: inside,
    onError: inside,
  }
  expect(await sweep(DiffEditor, diff, { original: 'one', modified: 'two' })).toEqual([])
})
