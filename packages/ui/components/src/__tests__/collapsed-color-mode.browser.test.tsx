/** @jsxImportSource @pyreon/core */
import { ColorModeProvider, h, onUnmount, useColorMode, useContext, type VNodeChild, type ColorModeInput } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { Provider } from '@pyreon/rocketstyle'
import { _rsCollapse } from '@pyreon/runtime-dom'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { context, PyreonUI } from '@pyreon/ui-core'
import { theme } from '@pyreon/ui-theme'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Button } from '../index'

// A collapsed component must look like the same component that is not collapsed
// (#5425), whatever providers are above it. The page is dark in every case, so
// a read of the page or the system shows.

const Real = () => h(Button, { variant: 'outline' }, 'Save')

const classOf = (mode: 'light' | 'dark') => {
  const { container, unmount } = mountInBrowser(h(PyreonUI, { theme, mode }, h(Real, null)))
  const name = container.querySelector('button')!.className
  unmount()

  return name
}

describe('the mode of a collapsed component', () => {
  const root = document.documentElement
  let light = ''
  let dark = ''

  // What the compiler emits for a collapsed call site (its own tests hold the text).
  const Collapsed = () => {
    const button = _rsCollapse('<button>Save</button>', light, dark, () => useContext(context)().mode === 'dark')
    onUnmount(() => button.cleanup?.())

    return h('div', { ref: (el: HTMLDivElement | null) => el?.append(button.el) })
  }
  const Both = () => [h(Collapsed, null), h(Real, null)]
  const modes = (container: Element) =>
    [...container.querySelectorAll('button')].map(({ className }) =>
      className === light ? 'light' : className === dark ? 'dark' : className,
    )

  beforeAll(() => {
    root.style.colorScheme = 'dark'
    light = classOf('light')
    dark = classOf('dark')
  })
  afterAll(() => {
    root.style.colorScheme = ''
  })

  type Wrap = (child: VNodeChild) => VNodeChild
  const ui = (props: { mode?: ColorModeInput; inversed?: boolean; theme?: typeof theme }): Wrap => (child) => h(PyreonUI, props, child)
  const colorMode = (mode: ColorModeInput): Wrap => (child) => h(ColorModeProvider, { mode }, child)
  const provider = (mode: 'light' | 'dark'): Wrap => (child) => h(Provider, { theme, mode }, child)

  it('the cases below can tell the modes apart, and the page is dark', () => {
    expect(light).not.toBe(dark)
    expect(useColorMode()()).toBe('dark')
  })

  it.each<[string, 'light' | 'dark', Wrap[]]>([
    ['PyreonUI light', 'light', [ui({ theme, mode: 'light' })]],
    ['PyreonUI dark', 'dark', [ui({ theme, mode: 'dark' })]],
    ['PyreonUI light > PyreonUI inversed', 'dark', [ui({ theme, mode: 'light' }), ui({ inversed: true })]],
    ['PyreonUI light > ColorModeProvider dark', 'light', [ui({ theme, mode: 'light' }), colorMode('dark')]],
    ['PyreonUI dark > ColorModeProvider light', 'dark', [ui({ theme, mode: 'dark' }), colorMode('light')]],
    ['PyreonUI light > ColorModeProvider system', 'light', [ui({ theme, mode: 'light' }), colorMode('system')]],
    ['ColorModeProvider dark > PyreonUI', 'dark', [colorMode('dark'), ui({ theme })]],
    ['ColorModeProvider system > PyreonUI', 'dark', [colorMode('system'), ui({ theme })]],
    ['PyreonUI light > rocketstyle Provider dark', 'dark', [ui({ theme, mode: 'light' }), provider('dark')]],
  ])('%s', (_name, mode, wraps) => {
    const { container, unmount } = mountInBrowser(wraps.reduceRight<VNodeChild>((child, wrap) => wrap(child), h(Both, null)))
    expect(modes(container)).toEqual([mode, mode])
    unmount()
  })

  it('rocketstyle Provider dark, with no PyreonUI', () => {
    // The class of the real one is another there: no PyreonUI prepared the
    // theme for the styler. Its mode is compared through its own two classes.
    const real = (mode: 'light' | 'dark') => {
      const { container, unmount } = mountInBrowser(provider(mode)(h(Both, null)))
      const [collapsed, own] = modes(container)
      unmount()

      return { collapsed, own }
    }
    expect(real('light').own).not.toBe(real('dark').own)
    expect(real('light').collapsed).toBe('light')
    expect(real('dark').collapsed).toBe('dark')
  })

  it('changes with the provider, and is light without one', () => {
    const mode = signal<ColorModeInput>('dark')
    const below = mountInBrowser(h(PyreonUI, { theme, mode: () => mode() }, h(Both, null)))
    expect(modes(below.container)).toEqual(['dark', 'dark'])
    mode.set('light')
    expect(modes(below.container)).toEqual(['light', 'light'])
    below.unmount()

    const alone = mountInBrowser(h(Collapsed, null))
    expect(modes(alone.container)).toEqual(['light'])
    alone.unmount()
  })
})
