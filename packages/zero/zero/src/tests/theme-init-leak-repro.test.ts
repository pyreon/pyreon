/**
 * @vitest-environment happy-dom
 *
 * `initColorMode()` is idempotent. Every `<ColorModeToggle />` calls it, and a
 * layout can call it too, so a page with a toggle in the header and one in the
 * footer starts it more than once. All of them share one effect that keeps
 * `<html data-theme>` and the favicons in step: the first mount makes it, the
 * last unmount ends it. With an effect for each, one change of the theme writes
 * the same values N times. The system itself is asked once, by `@pyreon/core`.
 */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { _resetInitThemeForTests } from '../internal'
import { colorMode, ColorModeToggle } from '../color-mode'

describe('zero/theme — initColorMode() is idempotent across N ColorModeToggle instances', () => {
  let container: HTMLElement
  const listen = vi.fn()

  beforeAll(() => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: listen }))
  })

  beforeEach(() => {
    _resetInitThemeForTests()
    colorMode.set('light')
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => container.remove())

  afterAll(() => {
    vi.unstubAllGlobals()
  })

  it.each([3, 5])('%i mounted ColorModeToggles write a change once', (count) => {
    const toggles = Array.from({ length: count }, () => h(ColorModeToggle, null))
    const unmount = mount(h('div', null, ...toggles), container)
    const asked = vi.spyOn(document, 'querySelectorAll')
    colorMode.set('dark')
    // Each run of the effect looks for the favicons.
    expect(asked.mock.calls.filter(([what]) => what === '[data-favicon-theme]')).toHaveLength(1)
    expect(document.documentElement.dataset.theme).toBe('dark')
    asked.mockRestore()
    unmount()
  })

  it('and have one listener for the system in total', () => {
    colorMode.set('system')
    for (const count of [1, 4]) {
      const toggles = Array.from({ length: count }, () => h(ColorModeToggle, null))
      mount(h('div', null, ...toggles), container)()
    }
    expect(listen).toHaveBeenCalledTimes(1)
  })
})
