/**
 * The body of a React or Preact component runs again with every state change, and calls `useBlocker()` again, often with a function
 * from outside the component. The next run has set up before the last one ends: that end must not take the new blocker with it.
 */
import { h, type VNodeChild } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { useState, wrapComponent } from '@pyreon/runtime-dom/compat'
import { createRouter, RouterProvider, useBlocker } from '../index'

const wait = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 10))

it('useBlocker() with the same function asks after every run, once, and not when the form is gone', async () => {
  const router = createRouter({ mode: 'hash', routes: [{ path: '/', component: () => null }, { path: '/next', component: () => null }] })
  const asked = vi.fn(() => true)
  let change = (): void => {}
  const Form = (): VNodeChild => {
    const [n, set] = useState(0)
    change = () => set(n + 1)
    useBlocker(asked)

    return String(n)
  }
  const stop = mount(h(RouterProvider, { router }, h(wrapComponent(Form), null)), document.createElement('div'))
  for (let i = 1; i <= 3; i++) {
    change()
    await wait()
    await router.push('/next')
    expect([asked.mock.calls.length, router.currentRoute().path]).toEqual([i, '/'])
  }
  stop()
  await router.push('/next')
  expect([asked.mock.calls.length, router.currentRoute().path]).toEqual([3, '/next'])
  router.destroy()
})

it('two blockers with one function: the end of one leaves the other', async () => {
  const router = createRouter({ mode: 'hash', routes: [{ path: '/', component: () => null }, { path: '/next', component: () => null }] })
  await router.replace('/')
  const asked = vi.fn(() => true)
  const Form = (): VNodeChild => {
    useBlocker(asked)

    return null
  }
  const open = (): (() => void) => mount(h(RouterProvider, { router }, h(Form, null)), document.createElement('div'))
  const [one, two] = [open(), open()]
  one()
  await router.push('/next')
  expect([asked.mock.calls.length, router.currentRoute().path]).toEqual([1, '/'])
  two()
  await router.push('/next')
  expect(router.currentRoute().path).toBe('/next')
  router.destroy()
})
