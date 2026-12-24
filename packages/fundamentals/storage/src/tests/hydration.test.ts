/**
 * Which backends answer the content of a page that is being hydrated with the
 * default: those a server cannot read. `_b.y` is what the renderer sets for that
 * walk. The pages themselves run in Chromium, next to the hooks that share the
 * mechanism (`stored-value-hydration.browser.test.ts` in `@pyreon/hooks`).
 */
import { effect, renderEffect } from '@pyreon/reactivity'
import { _b } from '@pyreon/reactivity/internal'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createStorage, type StorageSignal, useCookie, useMemoryStorage, useSessionStorage, useStorage } from '../index'

beforeEach(() => {
  localStorage.setItem('hydrated', '"stored"')
  sessionStorage.setItem('hydrated', '"stored"')
  document.cookie = 'hydrated=%22stored%22'
})

afterEach(() => {
  _b.y = 0
  localStorage.clear()
  sessionStorage.clear()
  document.cookie = 'hydrated=; max-age=0'
})

/** What content reads while its page is hydrated and after that, and what an effect reads. */
async function readsOf(use: () => StorageSignal<string>): Promise<{ content: string[]; app: string[] }> {
  const value = use()
  const content: string[] = []
  const app: string[] = []
  _b.y = 1
  const end = renderEffect(() => {
    content.push(value())
  })
  const own = effect(() => {
    app.push(value())
  })
  _b.y = 0
  await Promise.resolve()
  end()
  own.dispose()

  return { content, app }
}

describe('a stored value while a page is hydrated', () => {
  it.each([
    ['useStorage', () => useStorage('hydrated', 'default')],
    ['useSessionStorage', () => useSessionStorage('hydrated', 'default')],
  ])('%s: the content reads the default and then the stored value, the app only the stored value', async (_name, use) => {
    expect(await readsOf(use)).toEqual({ content: ['default', 'stored'], app: ['stored'] })
  })

  it.each([
    ['useCookie: the server had the cookie too', () => useCookie('hydrated', 'default')],
    [
      'createStorage: only the app knows what the server reads',
      () => createStorage({ get: () => '"stored"', set: () => {}, remove: () => {} }, 'own')('hydrated', 'default'),
    ],
  ])('%s, so the content reads the value', async (_name, use) => {
    expect(await readsOf(use)).toEqual({ content: ['stored'], app: ['stored'] })
  })

  it('useMemoryStorage starts with the default in any case', async () => {
    expect(await readsOf(() => useMemoryStorage('hydrated', 'default'))).toEqual({ content: ['default'], app: ['default'] })
  })
})
