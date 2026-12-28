// @vitest-environment node
/** What `resetScope` adds to the updates of a page is not there on a server, where nobody ends what a request made. */
import { expect, it, vi } from 'vitest'
import { _b } from '../batch'
import { effect, isServer, registerReset, resetScope, setErrorHandler, signal } from '../index'
import { _resetState } from '../internal'

it('remembers nothing of what throws', async () => {
  expect(isServer).toBe(true)
  const heard = vi.fn()
  setErrorHandler(heard)
  const user = signal<{ name: string } | null>({ name: 'ada' })
  effect(() => void user()!.name)
  user.set(null)
  expect(heard).toHaveBeenCalledOnce()
  expect([_b.w, _b.t]).toEqual([null, null])
  await expect(resetScope('test')).resolves.toBeUndefined()
  // What throws while it clears is an error of it, as on a page.
  user.set({ name: 'ada' })
  registerReset(() => user.set(null))
  await expect(resetScope('test')).rejects.toThrow('1 of the resets failed')
})

it('makes nobody wait for the reset of another request', async () => {
  const running = resetScope('test')
  expect(_resetState().over).toBeUndefined()
  await running.catch(() => {})
})
