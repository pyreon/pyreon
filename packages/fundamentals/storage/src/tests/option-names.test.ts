import { afterEach, describe, expect, it, vi } from 'vitest'
import { createStorage, useCookie, useIndexedDB, useSessionStorage, useStorage } from '../index'
import { _resetRegistry } from '../internal'
import type { StorageOptions } from '../types'

const useCustom = createStorage({ get: () => null, set: () => {}, remove: () => {} }, 'option-names')
const hide = (value: string): string => [...value].reverse().join('')

describe('an option that decides how a value is written is never left out silently', () => {
  afterEach(() => {
    _resetRegistry()
    localStorage.clear()
    sessionStorage.clear()
  })

  it.each<[string, (key: string, value: string, options: StorageOptions<string>) => unknown]>([
    ['useStorage', useStorage],
    ['useSessionStorage', useSessionStorage],
    ['useCookie', useCookie],
    ['useIndexedDB', useIndexedDB],
    ['createStorage', useCustom],
  ])('%s stops for `serializer` and `deserializer` and names the option', (name, use) => {
    const set = vi.spyOn(Storage.prototype, 'setItem')

    expect(() => use(`${name}-a`, '', { serializer: hide } as StorageOptions<string>)).toThrow('[Pyreon] @pyreon/storage: `serializer` is `serialize` and')
    expect(() => use(`${name}-b`, '', { deserializer: hide } as StorageOptions<string>)).toThrow('`deserializer` is `deserialize`')
    expect(set).not.toHaveBeenCalled()
    set.mockRestore()
    expect(() => use(`${name}-c`, '', { serialize: hide, deserialize: hide })).not.toThrow()
  })

  it('stops in production too, with a short text', () => {
    vi.stubEnv('NODE_ENV', 'production')
    try {
      expect(() => useStorage('production', '', { deserializer: hide } as StorageOptions<string>)).toThrow(/^\[Pyreon\] serializer$/)
    } finally {
      vi.unstubAllEnvs()
    }
  })
})
