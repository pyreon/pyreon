/** What starts open is closed and opened again: the real height, a real transition, its real end. */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { expect, it } from 'vitest'
import { fade, kinetic } from '../index'

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

it.each([true, false])('.collapse() opens again, first shown: %s', async (first) => {
  const Panel = kinetic('div').collapse({ transition: 'height 200ms linear' })
  const show = signal(first)
  const told: string[] = []
  const { container, unmount } = mountInBrowser(
    h(Panel, { show, onEnter: () => void told.push('enter'), onAfterEnter: () => void told.push('after') }, h('p', { style: 'height: 100px; margin: 0' }, 'content')),
  )
  const height = (): number => (container.firstElementChild as HTMLElement).getBoundingClientRect().height
  if (!first) {
    show.set(true)
    await wait(400)
  }
  expect(height()).toBe(100)
  show.set(false)
  await wait(400)
  expect(height()).toBe(0)
  told.length = 0
  show.set(true)
  await wait(100)
  expect(height()).toBeGreaterThan(5)
  expect(height()).toBeLessThan(95)
  await wait(300)
  expect(height()).toBe(100)
  expect(told).toEqual(['enter', 'after'])
  unmount()
})

it.each([{ unmount: true }, { unmount: false }])('a fade opens again, $unmount', async (props) => {
  const Panel = kinetic('div').preset(fade)
  const show = signal(true)
  const told: string[] = []
  const { container, unmount } = mountInBrowser(
    h(Panel, { ...props, show, onEnter: () => void told.push('enter'), onAfterEnter: () => void told.push('after') }, 'content'),
  )
  const opacity = (): number => Number(getComputedStyle(container.firstElementChild as HTMLElement).opacity)
  show.set(false)
  await wait(700)
  told.length = 0
  show.set(true)
  await wait(100)
  expect(opacity()).toBeLessThan(1)
  await wait(700)
  expect(opacity()).toBe(1)
  expect(told).toEqual(['enter', 'after'])
  unmount()
})
