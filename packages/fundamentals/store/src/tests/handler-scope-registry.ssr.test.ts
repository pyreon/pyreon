// @vitest-environment node
//
// A real node environment: the server renderer and the store meet only through
// `globalThis`, and the package's default happy-dom environment is a browser.
import { signal } from '@pyreon/reactivity'
import { runWithRequestContext } from '@pyreon/runtime-server'
import { _openHandlerScope } from '@pyreon/runtime-server/internal'
import { describe, expect, it } from 'vitest'
import { defineStore } from '../index'

/**
 * The store docs used to say code outside a render (middleware, API routes)
 * has no request registry and shares the process-wide one. Every request
 * `createHandler` and Zero serve runs in a handler scope, and that scope has
 * its own registries: a store read in middleware or an API route belongs to
 * that request. The page render inside it is a frame of its own with its own
 * registry, so a store is not a channel from middleware to the page:
 * `ctx.locals` is.
 */
describe('stores in a handler scope (middleware, API routes)', () => {
  const useSession = defineStore('session-handler-scope', () => ({ user: signal<string | null>(null) }))

  it('two concurrent handler scopes get their own store', async () => {
    const a = _openHandlerScope(new Request('http://x/a'))
    const b = _openHandlerScope(new Request('http://x/b'))
    try {
      a.run(() => useSession().store.user.set('alice'))
      b.run(() => useSession().store.user.set('bob'))
      expect(a.run(() => useSession().store.user())).toBe('alice')
      expect(b.run(() => useSession().store.user())).toBe('bob')
      // Outside every request: the process default, untouched by either.
      expect(useSession().store.user()).toBe(null)
    } finally {
      a.release()
      b.release()
    }
  })

  it('the page render inside the handler scope has its own registry', async () => {
    const scope = _openHandlerScope(new Request('http://x/page'))
    try {
      scope.run(() => useSession().store.user.set('carol'))
      const seen = await scope.run(() => runWithRequestContext(async () => useSession().store.user()))
      expect(seen).toBe(null)
      expect(scope.run(() => useSession().store.user())).toBe('carol')
    } finally {
      scope.release()
    }
  })
})
