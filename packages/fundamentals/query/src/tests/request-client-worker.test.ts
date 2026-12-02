// @vitest-environment node
//
// A Web Worker (or any runtime with no DOM that serves no requests): no
// `document`, so `isServer` is true, but `@pyreon/runtime-server` is never
// loaded. It must not get the server-only plain-cache warning. This file must
// not import anything that loads `@pyreon/runtime-server`.
import { _hasRequestOwnerReader } from '@pyreon/reactivity/internal'
import { QueryCache as CoreQueryCache } from '@tanstack/query-core'
import { expect, it, vi } from 'vitest'
import { QueryClient } from '../index'

it('a plain @tanstack/query-core cache in a worker-like runtime: no warning', () => {
  expect(typeof document, 'no DOM, like a worker').toBe('undefined')
  expect(_hasRequestOwnerReader(), 'no request reader: runtime-server not loaded').toBe(false)
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    const queryCache = new CoreQueryCache()
    const client = new QueryClient({ queryCache })
    client.setQueryData(['k'], 'v')
    expect(queryCache.find({ queryKey: ['k'] })?.state.data).toBe('v')
    expect(warn).not.toHaveBeenCalled()
  } finally {
    warn.mockRestore()
  }
})
