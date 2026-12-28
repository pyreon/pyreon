// @vitest-environment happy-dom
/**
 * The dark icon of `<Meta favicon>` follows the theme. `initColorMode()` sets the
 * `media` of the icon links that are on the page when the theme changes, so
 * links that `<Meta>` adds afterwards have to name the right icon themselves,
 * and an update of the head must not put an older answer back.
 */
import { h } from '@pyreon/core'
import { HeadProvider, useHead } from '@pyreon/head'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { _resetInitThemeForTests } from '../internal'
import { Meta } from '../meta'
import { setColorMode, colorMode, ColorModeToggle } from '../color-mode'

const favicon = { source: './icon.svg', darkSource: './dark.svg' }

/** The `media` of the light and the dark icon. */
const icons = () =>
  ['light', 'dark'].map((mode) => {
    const links = document.head.querySelectorAll<HTMLLinkElement>(`link[data-favicon-theme="${mode}"]`)
    expect(links).toHaveLength(1)

    return links[0]!.getAttribute('media')
  })

/** An app with a theme toggle, and `<Meta>` once `isShown` is true. */
function start(isShown: () => boolean, other: () => string = () => 'Page', isToggleLast = false) {
  const Other = () => {
    useHead(() => ({ title: other() }))

    return null
  }
  const container = document.createElement('div')
  document.body.appendChild(container)
  stop = mount(
    h(
      HeadProvider,
      null,
      isToggleLast ? null : h(ColorModeToggle, null),
      h(Other, null),
      () => (isShown() ? h(Meta, { favicon }) : null),
      isToggleLast ? h(ColorModeToggle, null) : null,
    ),
    container,
  )
}

let stop = () => {}

describe('<Meta favicon> with a darkSource follows the theme', () => {
  beforeEach(() => {
    localStorage.clear()
    _resetInitThemeForTests()
    colorMode.set('system')
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  })

  afterEach(() => {
    stop()
    document.body.replaceChildren()
    document.head.replaceChildren()
    localStorage.clear()
    vi.unstubAllGlobals()
  })

  it('shows the dark icon to a visitor whose stored theme is dark', () => {
    localStorage.setItem('zero-theme', 'dark')
    start(() => true)

    expect(icons()).toEqual(['not all', 'all'])
  })

  it('does so when <Meta> mounts after the theme was set', () => {
    const isShown = signal(false)
    start(isShown)
    setColorMode('dark')
    isShown.set(true)

    expect(icons()).toEqual(['not all', 'all'])
  })

  it('follows a later change of the theme, also after another update of the head', () => {
    const title = signal('One')
    start(() => true, title)
    setColorMode('dark')
    title.set('Two')
    expect(icons()).toEqual(['not all', 'all'])

    setColorMode('light')
    title.set('Three')
    expect(icons()).toEqual(['all', 'not all'])
  })

  it('leaves the choice to the system without a chosen theme', () => {
    start(() => true)
    setColorMode('dark')
    setColorMode('system')

    expect(icons()).toEqual(['(prefers-color-scheme: light)', '(prefers-color-scheme: dark)'])
  })

  it('gives the same answers when the toggle comes after <Meta>', () => {
    localStorage.setItem('zero-theme', 'dark')
    start(() => true, undefined, true)
    expect(icons()).toEqual(['not all', 'all'])

    setColorMode('light')
    expect(icons()).toEqual(['all', 'not all'])

    setColorMode('system')
    expect(icons()).toEqual(['(prefers-color-scheme: light)', '(prefers-color-scheme: dark)'])
  })

  it('an icon link of the HTML template follows the resolved theme', () => {
    document.head.innerHTML = '<link rel="icon" data-favicon-theme="light"><link rel="icon" data-favicon-theme="dark" media="not all">'
    start(() => false)
    setColorMode('dark')
    expect(icons()).toEqual(['not all', ''])

    setColorMode('system')
    expect(icons()).toEqual(['', 'not all'])
  })
})
