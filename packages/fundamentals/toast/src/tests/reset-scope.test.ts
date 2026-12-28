/** `resetScope('user')` takes the toasts of the user who signs out away, and a late answer brings none back. */
import { resetScope } from '@pyreon/reactivity'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { _setDefaultDuration, toast } from '../toast'

afterEach(async () => {
  vi.useRealTimers()
  await resetScope('test')
})

describe('resetScope()', () => {
  it('removes every toast at once and does not run its onDismiss', async () => {
    const onDismiss = vi.fn()
    toast('Ada, your export is ready', { onDismiss })
    toast.dismiss(toast('Leaving'))
    await resetScope('user')
    expect(toast.list()).toEqual([])
    expect(onDismiss).not.toHaveBeenCalled()
  })

  it('stops the timers', async () => {
    vi.useFakeTimers()
    const onDismiss = vi.fn()
    toast('short', { duration: 10, onDismiss })
    await resetScope('user')
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(50)
    expect(onDismiss).not.toHaveBeenCalled()
  })

  it('drops the answer of a toast.promise that was still loading, also when the next user has toasts', async () => {
    let answer!: (name: string) => void
    void toast.promise(new Promise<string>((r) => (answer = r)), { loading: 'Saving', success: (name) => `Saved ${name}`, error: 'Failed' })
    await resetScope('user')
    toast('Welcome, Bob')
    answer("Ada's file")
    await Promise.resolve()
    expect(toast.list().map((t) => t.message)).toEqual(['Welcome, Bob'])
  })

  it("puts the app's default duration back for a test only", async () => {
    _setDefaultDuration(9)
    await resetScope('user')
    toast('a')
    expect(toast.list()[0]!.duration).toBe(9)
    await resetScope('test')
    toast('b')
    expect(toast.list().map((t) => [t.id, t.duration])).toEqual([['pyreon-toast-1', 4000]])
  })
})
