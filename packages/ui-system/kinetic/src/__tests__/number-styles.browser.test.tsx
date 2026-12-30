/** A number, a custom property and `!important` in a kinetic style mean what they mean in `style={…}`. */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { expect, it } from 'vitest'
import { kinetic } from '../index'
import Transition from '../Transition'

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const styles = {
  enterStyle: { width: 40, '--shift': 1 } as never,
  enterToStyle: { width: 200, '--shift': 2 } as never,
  enterTransition: 'width 60ms linear',
  leaveStyle: { width: 200 },
  leaveToStyle: { width: 40, '--shift': 3 } as never,
  leaveTransition: 'width 60ms linear',
}

const Box = kinetic('div').enter(styles.enterStyle).enterTo(styles.enterToStyle).enterTransition('width 60ms linear').leave(styles.leaveStyle).leaveTo(styles.leaveToStyle).leaveTransition('width 60ms linear')

const Loud = kinetic('div').enterTo({ color: 'rgb(1, 2, 3) !important' } as never)

it.each([
  ['kinetic(tag)', (show: () => boolean) => h(Box, { show }, 'text')],
  ['<Transition> with a compiled child', (show: () => boolean) => <Transition show={show} {...styles}><p>text</p></Transition>],
])('%s', async (_name, page) => {
  const show = signal(false)
  const { container, unmount } = mountInBrowser(page(show) as never)
  const box = () => container.firstElementChild as HTMLElement
  const look = () => [box().getBoundingClientRect().width, getComputedStyle(box()).getPropertyValue('--shift')]
  expect(look()).toEqual([40, '3'])
  show.set(true)
  await wait(300)
  expect(look()).toEqual([200, '2'])
  show.set(false)
  await wait(300)
  expect(look()).toEqual([40, '3'])
  unmount()
})

it.each([
  ['a phase', () => h(Loud, { show: () => true, appear: true, class: 'loud' } as never, 'text'), 'rgb(1, 2, 3)'],
  ['the own style, which is a function', (color: () => string) => h(kinetic('div'), { show: () => true, class: 'loud', style: () => ({ color: `${color()} !important` }) } as never, 'text'), 'rgb(4, 5, 6)'],
])('`!important` in %s wins over a stylesheet with `!important`', async (_name, page, expected) => {
  const sheet = document.head.appendChild(document.createElement('style'))
  sheet.textContent = '.loud { color: rgb(9, 9, 9) !important }'
  const color = signal('rgb(7, 7, 7)')
  const { container, unmount } = mountInBrowser(page(color))
  color.set('rgb(4, 5, 6)')
  await wait(100)
  expect(getComputedStyle(container.firstElementChild as HTMLElement).color).toBe(expected)
  unmount()
  sheet.remove()
})
