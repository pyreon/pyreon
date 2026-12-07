// #5012: the dev warning `@pyreon/runtime-server` logs when an effect /
// computed is created under a server request scope that already ended.
import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

/** The text `_setStoppedScopeAddHook`'s handler in packages/core/runtime-server/src/index.ts logs. */
const MESSAGE =
  '[Pyreon] An effect() or computed() was created after its server request ended (in a timer, an un-awaited ' +
  'promise, or a response body read after the handler returned). It ran once and will never run again.'

describe('diagnose: reactivity created after a server request ended', () => {
  it('explains the ended request scope and how to keep reactivity alive', () => {
    const d = diagnoseError(MESSAGE)
    expect(d?.cause).toContain('created after its server request ended')
    expect(d?.fix).toContain('server-sent-events body')
    expect(d?.fixCode).toContain('ReadableStream')
  })

  it('does not match an unrelated effect message', () => {
    expect(diagnoseError('[Pyreon] effect() threw during its first run')?.cause ?? '').not.toContain('server request ended')
  })
})
