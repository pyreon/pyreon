/**
 * `resetScope('user')` and the built-in components outside `<UserScope>`: one
 * that throws because nobody is signed in goes on showing what it showed, so the
 * reset fails, as with any other part of the page.
 */
import { ErrorBoundary, h, type VNodeChild } from '@pyreon/core'
import { effect, registerReset, resetScope, setErrorHandler, signal } from '@pyreon/reactivity'
import { _resetState } from '@pyreon/reactivity/internal'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

/** A part of a page with an `<ErrorBoundary>` around it, which fails without a user. */
const inBoundary: Record<string, (user: () => User) => VNodeChild> = {
  'a text': (user) => h('b', null, () => user()!.name),
  'an effect': (user) =>
    h(() => {
      effect(() => void user()!.name)

      return h('b', null, 'ada')
    }, null),
}

describe.each(Object.keys(inBoundary))('%s in an <ErrorBoundary>', (part) => {
  const user = signal<User>(null)
  const el = document.createElement('div')

  beforeEach(() => {
    user.set({ name: 'ada' })
    undo.push(mount(h(ErrorBoundary, { fallback: () => 'failed' }, inBoundary[part]!(user)), el))
  })

  it('broken by the reset: the reset fails, whatever the boundary could show', async () => {
    undo.push(registerReset(() => user.set(null)))
    await expect(resetScope('user')).rejects.toThrow('1 of the resets failed')
  })

  it('broken before: the boundary has replaced it, so nothing is broken any more', async () => {
    expect(el.textContent).toBe('ada')
    user.set(null)
    expect(el.textContent).toBe('failed')
    await expect(resetScope('user')).resolves.toBeUndefined()
  })
})
