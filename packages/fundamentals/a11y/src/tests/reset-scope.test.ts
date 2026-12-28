/** `resetScope('user')`: no live region keeps a text about the user who signed out. */
import { resetScope } from '@pyreon/reactivity'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { announce } from '../announce'

afterEach(() => {
  vi.useRealTimers()
})

describe('resetScope()', () => {
  it('removes what was announced and what was about to be', async () => {
    vi.useFakeTimers()
    announce('Ada has 3 messages')
    await vi.advanceTimersByTimeAsync(150)
    expect(document.body.textContent).toContain('Ada')
    announce('Ada has 4 messages')
    await resetScope('user')
    await vi.advanceTimersByTimeAsync(150)
    expect(document.body.textContent).toBe('')

    announce('Signed out')
    await vi.advanceTimersByTimeAsync(150)
    expect(document.body.textContent).toBe('Signed out')
  })
})
