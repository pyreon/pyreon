/**
 * `resetScope('user')` and the built-in components outside `<UserScope>`: one
 * that throws because nobody is signed in goes on showing what it showed, so the
 * reset fails, as with any other part of the page.
 */
import { h, type VNodeChild } from '@pyreon/core'
import { resetScope, setErrorHandler, signal } from '@pyreon/reactivity'
import { _resetState } from '@pyreon/reactivity/internal'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { KeepAlive, mount, Transition, TransitionGroup } from '../index'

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

type User = { name: string } | null

const parts: Record<string, (user: () => User) => VNodeChild> = {
  'KeepAlive': (user) => h(KeepAlive, { active: () => user()!.name === 'ada' }, h('b', null, 'inbox of ada')),
  'Transition': (user) => h(Transition, { show: () => user()!.name === 'ada' }, h('b', null, 'inbox of ada')),
  'TransitionGroup': (user) =>
    h(TransitionGroup<string>, { items: () => [user()!.name], by: (name) => name, render: (name) => h('b', null, `inbox of ${name}`) }),
}

it.each(Object.keys(parts))('%s: long broken, and broken by the reset itself', async (part) => {
  const user = signal<User>({ name: 'ada' })
  const el = document.createElement('div')
  undo.push(mount(h('main', null, parts[part]!(user)), el))
  await new Promise((r) => setTimeout(r))
  expect(el.textContent).toBe('inbox of ada')
  user.set(null)
  await new Promise((r) => setTimeout(r, 1))
  await expect(resetScope('user')).rejects.toThrow('1 of the resets failed')
  expect(el.textContent).toBe('inbox of ada') // That is why.
  user.set({ name: 'ada' })
  await expect(resetScope('user')).resolves.toBeUndefined()
})
