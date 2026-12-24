/** @jsxImportSource @pyreon/core */
import type { VNodeChild } from '@pyreon/core'
import { ColorModeProvider, h, onMount, useColorMode } from '@pyreon/core'
import { computed, effect, signal } from '@pyreon/reactivity'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { PyreonUI, type ThemeModeInput } from '@pyreon/ui-core'
import '@pyreon/unistyle'
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest'

// Real-Chromium lock for the one color-mode hook (#5425). `useMode` of ui-core
// read the context when it was called, so in a click handler, where no
// component is active, it always answered "light". `useColorMode` returns an
// accessor, which a component gets in its setup and a handler can call.

const theme = { rootSize: 16, breakpoints: { xs: 0 } }

const ui = (mode: ThemeModeInput | (() => ThemeModeInput), ...children: VNodeChild[]) =>
  h(PyreonUI, { theme, mode }, ...children)

let warn: MockInstance<typeof console.warn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => warn.mockRestore())

describe('useColorMode below PyreonUI', () => {
  it('gives a click handler the mode of the moment of the click', () => {
    const seen: string[] = []
    const Button = () => {
      const mode = useColorMode()

      return h('button', { onClick: () => seen.push(mode()) }, 'x')
    }
    const mode = signal<ThemeModeInput>('dark')
    const { container, unmount } = mountInBrowser(ui(() => mode(), h(Button, null)))
    const button = container.querySelector('button')!
    button.click()
    mode.set('light')
    button.click()
    mode.set('dark')
    button.click()
    expect(seen).toEqual(['dark', 'light', 'dark'])
    unmount()
  })

  it('a provider without a mode keeps the one above it, from a ColorModeProvider too', () => {
    const Probe = () => h('i', null, useColorMode())
    const { container, unmount } = mountInBrowser(
      h(ColorModeProvider, { mode: 'dark' }, h(PyreonUI, { theme }, h(Probe, null))),
    )
    expect(container.querySelector('i')!.textContent).toBe('dark')
    unmount()
  })
})

describe('the warning for a call without a component', () => {
  it('stays quiet wherever a component is active, then warns once in total', async () => {
    const seen: string[] = []
    const App = () => {
      const inComputed = computed(() => useColorMode()())
      effect(() => void seen.push(useColorMode()()))
      onMount(() => void useColorMode())

      return h('p', { title: () => useColorMode()() }, () => useColorMode()(), ' ', () => inComputed())
    }
    const mode = signal<ThemeModeInput>('dark')
    // Without a provider first: there is a component, so the call is right.
    mountInBrowser(h(App, null)).unmount()
    seen.length = 0
    const { container, unmount } = mountInBrowser(ui(() => mode(), h(App, null)))
    mode.set('light')
    expect(seen).toEqual(['dark', 'light'])
    expect(container.querySelector('p')!.title).toBe('light')
    expect(container.querySelector('p')!.textContent).toBe('light light')
    unmount()
    expect(warn).not.toHaveBeenCalled()

    const Late = () => h('button', { onClick: () => useColorMode()() }, 'x')
    const late = mountInBrowser(ui('dark', h(Late, null)))
    late.container.querySelector('button')!.click()
    late.container.querySelector('button')!.click()
    await new Promise((resolve) => setTimeout(() => resolve(useColorMode()())))
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]![0]).toContain('[Pyreon] useColorMode() was called while no component was active')
    late.unmount()
  })
})
