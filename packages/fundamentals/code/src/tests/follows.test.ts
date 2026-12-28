/** `class` and `style` of the editors follow a value that changes after mount (`@pyreon/test-utils/follows`). */
import type { ComponentFn } from '@pyreon/core'
import { follows, type Samples, summary } from '@pyreon/test-utils/follows'
import { expect, it } from 'vitest'
import { CodeEditor } from '../components/code-editor'
import { DiffEditor } from '../components/diff-editor'
import { TabbedEditor } from '../components/tabbed-editor'
import { createEditor } from '../editor'
import { createTabbedEditor } from '../tabbed-editor'
import type { CodeEditorProps, DiffEditorProps, TabbedEditorProps } from '../types'

const box = { class: ['one', 'two'], style: ['color: red', 'color: blue'] } as const
const instance = 'the editor that it shows, mounted once'

const sweep = async <P>(component: unknown, samples: Samples<P>, props: Record<string, unknown>): Promise<string[]> =>
  summary(await follows<P>(component as ComponentFn, samples, { props }))

it('<CodeEditor> and <TabbedEditor>', async () => {
  expect(await sweep<CodeEditorProps>(CodeEditor, { ...box, instance }, { instance: createEditor({ value: 'one' }) })).toEqual([])
  const tabs = createTabbedEditor({ tabs: [{ name: 'a.ts', value: 'one' }] })
  expect(await sweep<TabbedEditorProps>(TabbedEditor, { ...box, instance }, { instance: tabs })).toEqual([])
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
