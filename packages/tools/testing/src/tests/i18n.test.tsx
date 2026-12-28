/**
 * `@pyreon/testing/i18n` — happy-dom suite.
 */
import { createI18n, useI18n } from '@pyreon/i18n'
import { describe, expect, it } from 'vitest'
import { withI18n } from '../i18n'
import { render } from '../index'

const messages = {
  en: { home: 'Home', greet: 'Hello {{name}}' },
  cs: { home: 'Domů', greet: 'Ahoj {{name}}' },
}

function Nav() {
  const { t } = useI18n()
  return <nav>{() => t('home')}</nav>
}

describe('withI18n', () => {
  it('provides an instance made from the options; t() is bound', () => {
    const { i18n, t } = withI18n({ locale: 'en', messages })
    expect(t('greet', { name: 'Ada' })).toBe('Hello Ada')
    expect(i18n.locale()).toBe('en')
  })

  it('setLocale flips rendered translations in place', () => {
    const i18n = withI18n({ locale: 'en', messages })
    const { container } = render(<Nav />, { wrap: [i18n] })
    const nav = container.querySelector('nav')!
    expect(nav.textContent).toBe('Home')
    i18n.setLocale('cs')
    expect(container.querySelector('nav')).toBe(nav) // no remount
    expect(nav.textContent).toBe('Domů')
    expect(i18n.t('home')).toBe('Domů')
  })

  it('takes your own instance', () => {
    const own = createI18n({ locale: 'cs', messages })
    const i18n = withI18n({ i18n: own })
    expect(i18n.i18n).toBe(own)
    expect(render(<Nav />, { wrap: [i18n] }).getByText('Domů')).toBeTruthy()
  })

  it('throws an actionable error when neither locale nor i18n is given', () => {
    expect(() => withI18n({} as never)).toThrow(/pass `locale` \+ `messages`, or your own instance as `i18n`/)
  })
})
