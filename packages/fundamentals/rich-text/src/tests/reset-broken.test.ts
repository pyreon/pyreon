/** `resetScope('user')` and an editor bound to a signal: while that throws it keeps the old text, so the reset fails. */
import { resetScope, setErrorHandler, type Signal, signal } from '@pyreon/reactivity'
import { _resetState } from '@pyreon/reactivity/internal'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { bindRichTextToSignal, createRichTextEditor, type JSONContent } from '../index'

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
  const draftOf = (text: string): JSONContent => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
  const user = signal<{ draft: JSONContent } | null>({ draft: draftOf('by ada') })
  const editor = createRichTextEditor()
  const draft = Object.assign(() => user()!.draft, { set: () => {} }) as unknown as Signal<JSONContent>
  const binding = bindRichTextToSignal({ editor, signal: draft })
  undo.push(() => binding.dispose())
  expect(editor.json()).toEqual(draftOf('by ada'))
  user.set(null)
  await expect(resetScope('user')).rejects.toThrow('1 of the resets failed')
  expect(editor.json()).toEqual(draftOf('by ada')) // That is why.
})
