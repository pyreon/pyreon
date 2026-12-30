/** A failed resource that a function child or a function attribute reads: the `<ErrorBoundary>` shows it, as in Solid. */
import { h, type VNodeChild } from '@pyreon/core'
import { setErrorHandler } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { createResource, ErrorBoundary, Suspense } from '../index'

afterEach(() => {
  setErrorHandler(undefined as never)
  vi.restoreAllMocks()
})

const reads: Record<string, { part: (user: () => string | undefined) => VNodeChild; html: string }> = {
  'a function child': { part: (user) => h('p', null, () => user()), html: '<p>Ann</p>' },
  'a function attribute': { part: (user) => h('p', { title: () => user() }, 'user'), html: '<p title="Ann">user</p>' },
}

it.each(Object.keys(reads))('%s', async (how) => {
  const told: unknown[] = []
  setErrorHandler((err) => told.push(err))
  let isOnline = false
  let reset = () => {}

  const User = () => {
    const [user] = createResource(async () => {
      if (!isOnline) throw new Error('offline')

      return 'Ann'
    })

    return reads[how]!.part(user)
  }

  const fallback = (err: unknown, again: () => void): VNodeChild => {
    reset = again

    return h('b', null, String(err))
  }
  const el = document.createElement('div')
  const text = () => el.innerHTML.replace(/<!--.*?-->/g, '')
  const end = mount(h(ErrorBoundary, { fallback }, h(Suspense, { fallback: 'wait' }, h(User, null))), el)
  expect(text()).toBe('wait')
  await vi.waitFor(() => expect(text()).toBe('<b>Error: offline</b>'))
  expect(told).toEqual([])
  isOnline = true
  reset()
  await vi.waitFor(() => expect(text()).toBe(reads[how]!.html))
  end()
})
