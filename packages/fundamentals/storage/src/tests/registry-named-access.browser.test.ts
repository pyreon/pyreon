/**
 * Real Chromium (#5067 review M2, the #4765 class). `@pyreon/store`,
 * `@pyreon/storage` and `@pyreon/state-tree` ask `globalThis.__PYREON_REQUEST_REGISTRY__`
 * (published by `@pyreon/runtime-server` on a server) for the request's
 * registry on every access. In a browser that global is absent, but markup with
 * `id="__PYREON_REQUEST_REGISTRY__"` makes it resolve to the ELEMENT (named
 * access on Window). Calling it then threw on every `useStore()`. happy-dom has
 * no named access, so only a real browser shows it.
 */
import { signal } from '@pyreon/reactivity'
import { model } from '@pyreon/state-tree'
import { defineStore } from '@pyreon/store'
import { afterEach, describe, expect, it } from 'vitest'
import { useMemoryStorage } from '../index'

let el: HTMLElement | undefined

afterEach(() => {
  el?.remove()
  el = undefined
})

describe('a page element named __PYREON_REQUEST_REGISTRY__', () => {
  it('is what the global resolves to, and store, storage and state-tree keep working', () => {
    el = document.createElement('div')
    el.id = '__PYREON_REQUEST_REGISTRY__'
    document.body.append(el)
    expect((globalThis as Record<string, unknown>).__PYREON_REQUEST_REGISTRY__).toBe(el)

    const useCounter = defineStore('named-access-store', () => ({ n: signal(1) }))
    expect(useCounter().store.n()).toBe(1)
    useCounter().store.n.set(2)
    expect(useCounter().store.n()).toBe(2)

    const stored = useMemoryStorage('named-access-storage', 'a')
    expect(stored()).toBe('a')

    const useTree = model({ state: { n: 1 } }).asHook('named-access-tree')
    expect(useTree()).toBe(useTree())
  })
})
