/** `resetScope()` and permission sets: nothing stays granted after a sign-out. */
import { h } from '@pyreon/core'
import { effect, resetScope } from '@pyreon/reactivity'
import { _resetBeforeStart, _resetState } from '@pyreon/reactivity/internal'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { describe, expect, it, vi } from 'vitest'
import { createPermissions, usePermissions } from '../index'

describe('resetScope() and permissions', () => {
  it('takes every grant away at sign-out, also the initial ones, and tells the page', async () => {
    const can = createPermissions({ 'posts.edit': true, 'admin.*': () => true })
    can.patch({ 'users.manage': true })
    const seen: boolean[] = []
    const watcher = effect(() => void seen.push(can('posts.edit')))
    await resetScope('user')
    watcher.dispose()
    expect(seen).toEqual([true, false])
    expect([can('users.manage'), can('admin.anything'), can.granted()]).toEqual([false, false, []])
    can.set({ 'posts.read': true })
    expect(can('posts.read')).toBe(true)
  })

  it('reaches a set of which the app kept only a part, and lets go of one nobody uses', async () => {
    const held = (): number => _resetState().own?.length ?? 0
    const { granted } = (() => createPermissions({ 'posts.edit': true }))()
    const before = held()
    ;(() => {
      // A rule that asks its own set must not keep it.
      for (let i = 0; i < 20; i++) {
        const can: ReturnType<typeof createPermissions> = createPermissions({ a: true, b: () => can('a') })
      }
    })()
    await new Promise((r) => setTimeout(r))
    globalThis.gc!()
    await resetScope('user')
    expect(granted()).toEqual([])
    createPermissions()
    expect(held()).toBeLessThan(before + 10)
  })

  it.each(['mounted', 'hydrated'])('reaches a set that only a %s page uses, whose app keeps no handle', async (how) => {
    const App = () => {
      const can = createPermissions({ admin: true })

      return h('i', null, () => (can('admin') ? 'admin' : 'guest'))
    }
    const el = document.createElement('div')
    el.innerHTML = '<i>admin</i>' // Of the server.
    vi.stubEnv('NODE_ENV', 'production') // In development the devtools hold every component.
    ;(() => void (how === 'hydrated' ? hydrateRoot(el, h(App, null)) : mount(h(App, null), el)))()
    vi.unstubAllEnvs()
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r))
      globalThis.gc!()
    }
    expect(el.textContent).toBe('admin')
    await resetScope('user')
    expect(el.textContent).toBe('guest')
  })

  it('keeps a set marked perUser: false, and the fixed grants of a screen', async () => {
    const flags = createPermissions({ 'beta.search': true }, { perUser: false })
    const screen = usePermissions(['posts.edit'])
    await resetScope('user')
    expect([flags('beta.search'), screen('posts.edit')]).toEqual([true, true])
  })

  it('before the app starts it keeps its grants: the page loaded after the sign-out', async () => {
    const can = createPermissions({ 'posts.read': true })
    await _resetBeforeStart()
    expect(can.granted()).toEqual(['posts.read'])
  })

  it("a set made without grants is empty again after resetScope('test')", async () => {
    const can = createPermissions()
    can.set({ 'users.manage': true })
    await resetScope('test')
    expect([can('users.manage'), can.granted()]).toEqual([false, []])
  })

  it("starts from the initial grants again after resetScope('test')", async () => {
    const can = createPermissions({ 'posts.read': true }, { perUser: false })
    can.set({ 'users.manage': true })
    await resetScope('test')
    expect(can.granted()).toEqual(['posts.read'])
  })
})
