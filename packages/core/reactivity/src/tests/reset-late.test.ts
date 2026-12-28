// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

/**
 * An app that loads its sign-out when it is needed: `resetScope` was not there
 * when something on the page threw, so it cannot ask that part once more.
 * Every module comes by a real `import()`, never from `../index`: that one has
 * `resetScope` in it.
 */
type User = { name: string } | null

beforeEach(() => {
  vi.resetModules()
  delete (globalThis as { [key: symbol]: unknown })[Symbol.for('pyreon/reset')]
})

afterEach(() => {
  vi.restoreAllMocks()
  document.documentElement.removeAttribute('style')
  sessionStorage.clear()
  localStorage.clear()
  history.replaceState(null, '')
})

async function page() {
  const { _b } = await import('../batch')
  const { signal } = await import('../signal')
  const { computed } = await import('../computed')
  const { effect, renderEffect, onCleanup, setErrorHandler } = await import('../effect')
  const heard = vi.fn()
  setErrorHandler(heard)
  expect(_b.h).toBeNull()
  const user = signal<User>({ name: 'Ada' })
  let shown = ''
  const show = (name: () => string): void => void renderEffect(() => void (shown = name()))

  return {
    user,
    heard,
    effect,
    onCleanup,
    header: () => show(() => user()!.name),
    /** The computed hands out its last value, so the text that reads it does not throw. */
    headerOfComputed: () => show(computed(() => user()!.name)),
    headerOfEqualComputed: () => show(computed(() => user()!.name, { equals: (a, b) => a === b })),
    shown: () => shown,
    reload: vi.spyOn(location, 'reload').mockImplementation(() => {}),
    said: vi.spyOn(console, 'error').mockImplementation(() => {}),
    signOut: async (scope: 'user' | 'test' = 'user') => (await import('../reset')).resetScope(scope),
  }
}

it.each([
  ['a text', 'header'],
  ['a computed', 'headerOfComputed'],
  ['a computed with `equals`', 'headerOfEqualComputed'],
] as const)('%s on the page threw before: the sign-out counts as failed, and the page is loaded again', async (_what, header) => {
  const { user, heard, shown, reload, signOut, ...put } = await page()
  put[header]()
  user.set(null)
  expect([shown(), heard.mock.calls.length]).toEqual(['Ada', 1])

  await expect(signOut()).rejects.toMatchObject({
    errors: [new Error('[Pyreon] Something threw on this page before `resetScope` was loaded, so nobody knows whether it still shows the user. Repair it: it was reported when it threw.')],
  })
  expect(reload).toHaveBeenCalledOnce()
  // A second call (a double click) does not show the page after all.
  await expect(signOut()).rejects.toThrow('1 of the resets failed')
})

it('nothing threw, or only a cleanup, which shows nothing: it is a sign-out like any other', async () => {
  const { user, heard, effect, onCleanup, header, reload, signOut } = await page()
  effect(() => {
    user()
    onCleanup(() => {
      throw new Error('cleanup')
    })
  })
  header()
  user.set({ name: 'Eve' })
  expect(heard).toHaveBeenCalledOnce()
  await signOut()
  expect(reload).not.toHaveBeenCalled()
})

it('in the document that is loaded for it the error is reported once, and the page works', async () => {
  const { user, heard, header, reload, signOut } = await page()
  header()
  user.set(null)
  heard.mockClear()
  history.replaceState({ 'pyreon:reset': 1 }, '')
  await signOut()
  await signOut()
  expect(heard).toHaveBeenCalledOnce()
  expect(reload).not.toHaveBeenCalled()
})

it('a test does not answer for the one before it', async () => {
  const { user, header, reload, signOut } = await page()
  header()
  user.set(null)
  await signOut('test')
  await signOut()
  expect(reload).not.toHaveBeenCalled()
})
