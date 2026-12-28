// One module-level instance for the whole server: bound to the routed locale,
// so every read while a page renders is that request's URL.
import { createI18n } from '@pyreon/i18n'
import { routeLocale } from '@pyreon/zero'

export const i18n = createI18n({
  locale: routeLocale,
  messages: { en: { hello: 'Hello' }, de: { hello: 'Hallo' }, ar: { hello: 'مرحبا' } },
  fallbackLocale: 'en',
})
