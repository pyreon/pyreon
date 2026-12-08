// The "pick the starting locale" recipe through the real runtime: a component
// built with h() and mounted by @pyreon/runtime-dom, with createI18n seeded
// from matchLocale(preferredLocales(), …). The locale is chosen before the
// first render (no flash of the default), and the app owns it afterwards.

import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createI18n } from '../create-i18n'
import { I18nProvider, useI18n } from '../context'
import { matchLocale, preferredLocales } from '../locale-match'

const messages = {
  en: { greeting: 'Hello' },
  cs: { greeting: 'Ahoj' },
  'pt-BR': { greeting: 'Olá' },
}

const SUPPORTED = ['en', 'cs', 'pt-BR'] as const

function Greeting() {
  const { t } = useI18n()
  return h('p', { id: 'greeting' }, () => t('greeting'))
}

function startApp(): { container: HTMLElement; i18n: ReturnType<typeof createI18n>; unmount: () => void } {
  const i18n = createI18n({ locale: matchLocale(preferredLocales(), SUPPORTED, 'en'), messages, fallbackLocale: 'en' })
  const container = document.createElement('div')
  document.body.appendChild(container)
  const unmount = mount(h(I18nProvider, { value: i18n }, h(Greeting, null)), container)

  return { container, i18n, unmount }
}

describe('starting locale from the browser preference', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('renders the matched locale on the FIRST render', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['de-AT', 'cs-CZ', 'en'])
    const { container, i18n, unmount } = startApp()
    expect(i18n.locale()).toBe('cs')
    expect(container.querySelector('#greeting')?.textContent).toBe('Ahoj')
    unmount()
  })

  it('a region variant matches its sibling (pt-PT user, pt-BR app)', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['pt-PT'])
    const { container, unmount } = startApp()
    expect(container.querySelector('#greeting')?.textContent).toBe('Olá')
    unmount()
  })

  it('no supported preference renders the default', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['ja-JP'])
    const { container, unmount } = startApp()
    expect(container.querySelector('#greeting')?.textContent).toBe('Hello')
    unmount()
  })

  it('is a snapshot: a later preference change does not move the app; locale.set does', () => {
    const languages = vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['cs'])
    const { container, i18n, unmount } = startApp()
    expect(container.querySelector('#greeting')?.textContent).toBe('Ahoj')
    languages.mockReturnValue(['pt-BR'])
    window.dispatchEvent(new Event('languagechange'))
    expect(container.querySelector('#greeting')?.textContent).toBe('Ahoj')
    i18n.locale.set('en')
    expect(container.querySelector('#greeting')?.textContent).toBe('Hello')
    unmount()
  })
})
