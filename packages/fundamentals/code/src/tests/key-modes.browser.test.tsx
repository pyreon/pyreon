import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { createEditor } from '../editor'
import { createTabbedEditor } from '../tabbed-editor'
import type { EditorInstance } from '../types'

async function open(editor: EditorInstance): Promise<void> {
  const host = document.createElement('div')
  document.body.append(host)
  await (editor as EditorInstance & { _mount: (host: HTMLElement) => Promise<void> })._mount(host)
  editor.focus()
}

describe('key modes', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    document.body.replaceChildren()
  })

  it('Vim has its own keys, also those of the default keymap', async () => {
    const warn = vi.spyOn(console, 'warn')
    const editor = createEditor({ value: 'one\ntwo', vim: true })
    await open(editor)

    await userEvent.keyboard('x{Enter}x')
    expect(editor.value()).toBe('ne\nwo')
    await userEvent.keyboard('{Backspace}ihi {Escape}x')
    expect(editor.value()).toBe('ne\nhiwo')
    await userEvent.keyboard('0vl{Escape}x')
    expect(editor.value()).toBe('ne\nhwo')
    expect(warn).not.toHaveBeenCalled()
    editor.dispose()
  })

  it('Emacs has no effect and says so in development', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const editor = createEditor({ value: 'one', emacs: true })
    await open(editor)

    await userEvent.keyboard('x')
    expect(editor.value()).toBe('xone')
    expect(warn.mock.calls.map(([message]) => message)).toEqual([
      expect.stringContaining('`emacs: true` has no effect for now, because the Emacs package loses its key bindings in a production bundle'),
    ])
    editor.dispose()
  })

  it('Vim stays when the tab changes, in a new tab and in one that was open before', async () => {
    const tabbed = createTabbedEditor({
      tabs: [
        { name: 'a', value: 'aaa' },
        { name: 'b', value: 'bbb' },
      ],
      editorConfig: { vim: true },
    })
    await open(tabbed.editor)

    for (const [tab, value] of [['b', 'bb'], ['a', 'aa'], ['b', 'b']] as const) {
      tabbed.switchTab(tab)
      tabbed.editor.focus()
      await userEvent.keyboard('x')
      expect(tabbed.editor.value()).toBe(value)
    }

    tabbed.dispose()
  })
})
