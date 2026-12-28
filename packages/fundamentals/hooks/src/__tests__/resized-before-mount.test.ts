/**
 * The window can change between the setup of a component and its mount: a sibling
 * opens a panel, or a page waits. The hooks that follow a resize read again when
 * they start to listen, as `useWindowScroll` does. Real mount: with a mocked
 * `onMount` there is no such moment.
 */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { useBreakpoint } from '../useBreakpoint'
import { useWindowResize } from '../useWindowResize'

const width = window.innerWidth

const resize = (to: number): void => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: to })
}

afterEach(() => resize(width))

describe('a window that is resized between setup and mount', () => {
  it.each([
    ['useWindowResize', () => useWindowResize(), (value: unknown) => (value as { width: number }).width, 500, 1300],
    ['useBreakpoint', () => useBreakpoint({ small: 0, large: 1000 }), (value: unknown) => value, 'small', 'large'],
  ] as const)('%s has the new value on the page', (_name, use, of, before, after) => {
    resize(500)
    const host = document.createElement('div')
    let first: unknown
    let runs = 0
    const Resizer = () => {
      resize(1300)

      return null
    }
    const Page = () => {
      const value = use()
      first = of(value())

      return h('p', null, () => (runs++, String(of(value()))), h(Resizer, null))
    }
    const end = mount(h(Page, null), host)

    expect(first).toBe(before)
    expect(host.textContent).toBe(String(after))
    expect(runs).toBe(2)
    end()
  })

  it.each([
    ['useWindowResize', () => useWindowResize()],
    ['useBreakpoint', () => useBreakpoint()],
  ] as const)('%s does not run the page again when nothing changed', (_name, use) => {
    let runs = 0
    const end = mount(
      h(() => {
        const value = use()

        return h('p', null, () => (runs++, JSON.stringify(value())))
      }, null),
      document.createElement('div'),
    )

    expect(runs).toBe(1)
    end()
  })
})
