// @vitest-environment happy-dom
/**
 * `<Meta favicon>` does not import the theme: an app without one does not ship it. Here `color-mode.tsx` loads after `<Meta>` is on
 * the page, as it does with a lazy `<ColorModeToggle>`. Nothing in this file may import `../color-mode` at the top.
 */
import { h } from '@pyreon/core'
import { HeadProvider, useHead } from '@pyreon/head'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { expect, it, vi } from 'vitest'
import { Meta } from '../meta'

const favicon = { source: './icon.svg', darkSource: './dark.svg' }

const icons = () =>
  [...document.head.querySelectorAll('link[data-favicon-theme]')].map((link) => `${link.getAttribute('href')} ${link.getAttribute('media')}`)

it('leaves the icon to the system without a theme, and follows a theme that loads later', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  localStorage.setItem('zero-theme', 'dark')
  const title = signal('One')
  const Title = () => {
    useHead(() => ({ title: title() }))

    return null
  }
  const container = document.createElement('div')
  mount(h(HeadProvider, null, h(Meta, { favicon }), h(Title, null)), container)

  expect(icons()).toEqual([
    '/favicon-light.svg (prefers-color-scheme: light)',
    '/favicon-dark.svg (prefers-color-scheme: dark)',
  ])

  const { setColorMode: setTheme, ColorModeToggle: ThemeToggle } = await import('../color-mode')
  mount(h(ThemeToggle, null), document.createElement('div'))
  title.set('Two')
  expect(icons().sort()).toEqual(['/favicon-dark.svg all', '/favicon-light.svg not all'])

  setTheme('light')
  title.set('Three')
  expect(icons().sort()).toEqual(['/favicon-dark.svg not all', '/favicon-light.svg all'])
})
