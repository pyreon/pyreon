/** `resetScope('user')` and a hook that derives a value: while its getter throws it hands out the old one, so the reset fails. */
import { effectScope, resetScope, setErrorHandler, signal } from '@pyreon/reactivity'
import { _resetState } from '@pyreon/reactivity/internal'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useDebouncedValue } from '../useDebouncedValue'
import { usePrevious } from '../usePrevious'
import { useTimeAgo } from '../useTimeAgo'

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

const hooks: Record<string, (user: () => { name: string; since: number }) => () => unknown> = {
  useDebouncedValue: (user) => useDebouncedValue(() => user().name, 1),
  usePrevious: (user) => usePrevious(() => user().name),
  useTimeAgo: (user) => useTimeAgo(() => user().since),
}

it.each(Object.keys(hooks))('%s of a user who is gone', async (hook) => {
  vi.spyOn(console, 'warn').mockImplementation(() => {}) // Hooks outside a component.
  const user = signal<{ name: string; since: number } | null>({ name: 'ada', since: Date.now() - 60_000 })
  const scope = effectScope()
  undo.push(() => scope.dispose())
  const value = scope.runInScope(() => hooks[hook]!(() => user()!))
  const before = value()
  user.set(null)
  await expect(resetScope('user')).rejects.toThrow('1 of the resets failed')
  expect(value()).toBe(before) // That is why.
})
