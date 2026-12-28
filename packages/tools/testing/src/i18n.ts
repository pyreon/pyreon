/**
 * `@pyreon/testing/i18n` — an i18n instance around the tree under test:
 *
 *   const i18n = withI18n({ locale: 'en', messages: { en: {...}, cs: {...} } })
 *   render(<App/>, { wrap: [i18n] })
 *
 * A locale change is reactive: translated text patches in place, no remount.
 *
 * Requires the optional peer `@pyreon/i18n`.
 */
import { h } from '@pyreon/core'
import type { I18nInstance, I18nOptions } from '@pyreon/i18n'
import { createI18n, I18nProvider } from '@pyreon/i18n'
import type { Wrapper } from '@pyreon/testing'

export interface WithI18n extends Wrapper {
  /** The live instance. */
  i18n: I18nInstance
  /** Its `t()`, for assertions. */
  t: I18nInstance['t']
  /** Switch the locale; rendered translations patch in place. */
  setLocale: (locale: string) => void
}

/**
 * `<I18nProvider>` with an instance made from `options` (what `createI18n`
 * takes), or with yours: `{ i18n }`.
 *
 * @example
 *   const i18n = withI18n({ locale: 'en', messages: { en: { home: 'Home' }, cs: { home: 'Domů' } } })
 *   const { getByText } = render(<Nav />, { wrap: [i18n] })
 *   i18n.setLocale('cs')
 *   getByText(i18n.t('home')) // 'Domů'
 */
export function withI18n(options: I18nOptions | { i18n: I18nInstance }): WithI18n {
  if (!('i18n' in options) && typeof options.locale !== 'string') {
    throw new Error('[Pyreon] withI18n: pass `locale` + `messages`, or your own instance as `i18n`.')
  }
  const i18n = 'i18n' in options ? options.i18n : createI18n(options)
  const wrap: Wrapper = (children) => h(I18nProvider, { value: i18n }, children)

  return Object.assign(wrap, { i18n, t: i18n.t, setLocale: (locale: string) => i18n.locale.set(locale) })
}
