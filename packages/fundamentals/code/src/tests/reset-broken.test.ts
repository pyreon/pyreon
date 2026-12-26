/** `resetScope('user')` and an editor bound to a signal: while that throws it keeps the old text, so the reset fails. */
import { resetScope, setErrorHandler, type Signal, signal } from '@pyreon/reactivity'
import { _resetState } from '@pyreon/reactivity/internal'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { bindEditorToSignal } from '../bind-signal'
import { createEditor } from '../editor'

const undo: (() => void)[] = []

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  setErrorHandler(() => {})
})

afterEach(() => {
  for (const fn of undo.splice(0).reverse()) fn()
  // After a reset that failed, every page that comes stays empty.
  _resetState().joins = undefined
  vi.restoreAllMocks()
})

it('the draft of a user who is gone', async () => {
  const user = signal<{ draft: string } | null>({ draft: 'by ada' })
  const editor = createEditor({ value: '' })
  const draft = Object.assign(() => user()!.draft, { set: () => {} }) as unknown as Signal<string>
  const binding = bindEditorToSignal({ editor, signal: draft, serialize: (text) => text, parse: (text) => text })
  undo.push(() => binding.dispose())
  expect(editor.value()).toBe('by ada')
  user.set(null)
  await expect(resetScope('user')).rejects.toThrow('1 of the resets failed')
  expect(editor.value()).toBe('by ada') // That is why.
})
