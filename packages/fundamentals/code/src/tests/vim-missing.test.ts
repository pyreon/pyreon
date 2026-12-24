import { afterEach, expect, it, vi } from 'vitest'
import { createEditor } from '../editor'
import type { EditorInstance } from '../types'

afterEach(() => {
  vi.doUnmock('@replit/codemirror-vim')
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

async function open(): Promise<EditorInstance> {
  const editor = createEditor({ value: 'one', vim: true })
  await (editor as EditorInstance & { _mount: (host: HTMLElement) => Promise<void> })._mount(document.createElement('div'))

  return editor
}

it('the editor works without the Vim package, and the console says in development what to install', async () => {
  vi.doMock('@replit/codemirror-vim', () => {
    throw new Error('not installed')
  })
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

  vi.stubEnv('NODE_ENV', 'production')
  const built = await open()
  expect(built.view()?.state.doc.toString()).toBe('one')
  expect(warn).not.toHaveBeenCalled()
  built.dispose()

  vi.stubEnv('NODE_ENV', 'development')
  const editor = await open()
  expect(editor.view()?.state.doc.toString()).toBe('one')
  expect(warn.mock.calls.map(([message]) => message)).toEqual([
    expect.stringContaining('Install it: bun add @replit/codemirror-vim'),
  ])
  editor.dispose()
})
