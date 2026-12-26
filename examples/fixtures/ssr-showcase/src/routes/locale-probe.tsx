/**
 * /locale-probe — the one locale source end to end (`e2e/ssg-i18n.spec.ts`).
 *
 * A module-level i18n instance bound to zero's routed locale, `formatNumber`
 * from `@pyreon/format` (which reads the locale zero provides) and a switcher.
 * Under `vite.config.i18n.ts` every locale variant prerenders its own
 * translation, number and `<html lang dir>`, hydrates without changing them,
 * and a switch moves all of them. Without i18n routing it renders the
 * default locale.
 */
import { formatNumber } from '@pyreon/format'
import { createI18n, I18nProvider } from '@pyreon/i18n'
import { routeLocale, switchLocale } from '@pyreon/zero'

const i18n = createI18n({
  locale: routeLocale,
  messages: { en: { hello: 'Hello' }, de: { hello: 'Hallo' }, cs: { hello: 'Ahoj' } },
  fallbackLocale: 'en',
})

export default function LocaleProbe() {
  return (
    <I18nProvider value={i18n}>
      <main data-testid="locale-probe">
        <p data-testid="locale-out">{() => `${i18n.t('hello')}|${formatNumber(1234.5)}|${i18n.locale()}`}</p>
        <button type="button" data-testid="locale-to-cs" onClick={() => switchLocale('cs')}>
          Čeština
        </button>
      </main>
    </I18nProvider>
  )
}
