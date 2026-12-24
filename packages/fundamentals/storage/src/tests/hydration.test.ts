/**
 * A page of the server shows the default, this browser has a stored value. Every
 * read gives the stored value at once. A read of a storage that a server cannot
 * see is counted (`_b.u`), so the renderer does not report the difference as a
 * mistake of the app. The pages themselves run in Chromium, next to the hooks that
 * share the mechanism (`stored-value-hydration.browser.test.ts` in `@pyreon/hooks`).
 */
import { effect, renderEffect } from '@pyreon/reactivity'
import { _b } from '@pyreon/reactivity/internal'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createStorage, type StorageSignal, useCookie, useMemoryStorage, useSessionStorage, useStorage } from '../index'

beforeEach(() => {
  for (const storage of [localStorage, sessionStorage]) {
    storage.setItem('hydrated', '"stored"')
    storage.setItem('same', '"stored"')
  }
  document.cookie = 'hydrated=%22stored%22'
})

afterEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  document.cookie = 'hydrated=; max-age=0'
})

/** What content and an effect read, and whether the renderer hears that a server cannot know it. */
function readsOf(use: () => StorageSignal<string>): { content: string[]; app: string[]; isOnlyHere: boolean } {
  const value = use()
  const content: string[] = []
  const app: string[] = []
  const before = _b.u
  const end = renderEffect(() => {
    content.push(value())
  })
  const isOnlyHere = _b.u !== before
  const own = effect(() => {
    app.push(value())
  })
  end()
  own.dispose()

  return { content, app, isOnlyHere }
}

describe('a stored value on a page of the server', () => {
  it.each([
    ['useStorage', () => useStorage('hydrated', 'default')],
    ['useSessionStorage', () => useSessionStorage('hydrated', 'default')],
  ])('%s: every read gives the stored value, and the renderer hears that no server knows it', (_name, use) => {
    expect(readsOf(use)).toEqual({ content: ['stored'], app: ['stored'], isOnlyHere: true })
  })

  it.each([
    ['useStorage', () => useStorage('same', 'stored')],
    ['useSessionStorage', () => useSessionStorage('same', 'stored')],
  ])('%s: a stored value that is the default is what the server showed', (_name, use) => {
    expect(readsOf(use)).toEqual({ content: ['stored'], app: ['stored'], isOnlyHere: false })
  })

  it.each([
    ['useCookie: the server had the cookie too', () => useCookie('hydrated', 'default')],
    [
      'createStorage: only the app knows what the server reads',
      () => createStorage({ get: () => '"stored"', set: () => {}, remove: () => {} }, 'own')('hydrated', 'default'),
    ],
  ])('%s, so a difference is still reported', (_name, use) => {
    expect(readsOf(use)).toEqual({ content: ['stored'], app: ['stored'], isOnlyHere: false })
  })

  it('useMemoryStorage starts with the default in any case', () => {
    expect(readsOf(() => useMemoryStorage('hydrated', 'default'))).toEqual({ content: ['default'], app: ['default'], isOnlyHere: false })
  })
})
