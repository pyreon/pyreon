/**
 * Every prop of `<Toaster>` follows a value that changes after mount: the page then looks like a page mounted with the
 * new value, written as JSX (through the real compiler) and with `h()` (`@pyreon/test-utils/follows`).
 */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { query } from '@pyreon/test-utils'
import { type Act, follows, followsActs, type Samples, summary } from '@pyreon/test-utils/follows'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { _reset, toast } from '../toast'
import { Toaster } from '../toaster'
import type { ToasterProps } from '../types'

const three = () => {
  _reset()
  for (const text of ['one', 'two', 'three']) toast(text, { duration: 0 })
  // They stand on the page before it is shown: `entering` lasts for one frame.
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)))
}

const removeStyles = () => document.querySelector('style[data-pyreon-toast]')?.remove()

beforeEach(() => {
  removeStyles()
})

afterEach(() => {
  _reset()
  removeStyles()
})

const samples: Samples<ToasterProps> = {
  position: { values: ['top-left', 'bottom-right'], probe: three },
  max: { values: [1, 2], probe: three },
  gap: { values: [1, 2], probe: three },
  offset: { values: [1, 2], probe: three },
  duration: {
    values: [1000, 2000],
    // Of a toast that is raised after the change.
    probe: () => {
      const id = toast('one')
      const { duration } = toast.list().find((one) => one.id === id)!
      toast.remove(id)

      return duration
    },
  },
  label: { values: ['Messages', 'News'], probe: three },
  dismissLabel: { values: ['Close', 'Remove'], probe: three },
  nonce: {
    // The browser asks for it when the style element is added.
    once: ['one', 'two'],
    probe: () => {
      const style = query(document, 'style[data-pyreon-toast]')
      style.remove()

      return style.getAttribute('nonce')
    },
  },
  injectStyles: 'the styles of a page are added once and stay: the test below',
}

it('<Toaster> follows every prop', async () => {
  expect(summary(await follows(Toaster, samples))).toEqual([])
})

it('shows what happens to its toasts', async () => {
  const list = (act: () => unknown): Act => ({
    page: () => h(Toaster, {}),
    act: () => {
      act()
      // A new toast is `entering` for one frame.
      return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)))
    },
  })
  await three()
  const first = () => toast.list()[0]!.id
  expect(
    await followsActs({
      'another message': list(() => toast.update(first(), { message: 'new' })),
      'another type': list(() => toast.update(first(), { type: 'error' })),
      'a new toast': list(() => toast('four', { duration: 0 })),
      'a toast leaves': list(() => toast.remove(first())),
    }),
  ).toEqual([])
})

const show = (prop: keyof ToasterProps, value: () => unknown) =>
  mount(h(Toaster, Object.defineProperty({}, prop, { get: value, enumerable: true, configurable: true })), document.body)

it('adds the styles when injectStyles is turned on later', () => {
  const inject = signal(false)
  const end = show('injectStyles', inject)
  const styles = () => document.querySelectorAll('style[data-pyreon-toast]').length
  expect(styles()).toBe(0)
  inject.set(true)
  expect(styles()).toBe(1)
  end()
})

it('keeps the elements of the toasts when a prop changes', async () => {
  const position = signal('top-left')
  const end = show('position', position)
  await three()
  const shown = [...document.querySelectorAll('.pyreon-toast')]
  expect(shown).toHaveLength(3)
  position.set('bottom-right')
  const now = [...document.querySelectorAll('.pyreon-toast')]
  expect(now.map((one, i) => one === shown[i])).toEqual([true, true, true])
  end()
})

it('shows no toast with max 0, and the newest ones after it', async () => {
  const max = signal(0)
  const end = show('max', max)
  await three()
  const texts = () => [...document.querySelectorAll('.pyreon-toast__message')].map((one) => one.textContent)
  expect(texts()).toEqual([])
  max.set(2)
  expect(texts()).toEqual(['two', 'three'])
  end()
})

it('gives the default duration back when the Toaster goes', () => {
  const duration = signal<number | undefined>(1000)
  const end = show('duration', duration)
  duration.set(2000)
  end()
  toast('one')
  expect(toast.list()[0]!.duration).toBe(4000)
})
