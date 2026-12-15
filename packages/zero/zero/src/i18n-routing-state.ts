// ─── i18n routing state (client-safe, non-entry) ───────────────────────────
//
// Module state behind `useLocale()` / `setLocale()` in `i18n-routing.ts`,
// split out so the `_`-prefixed setters are not exports of the public
// `@pyreon/zero` / `@pyreon/zero/i18n-routing` entries. They are reachable
// only through `@pyreon/zero/internal`.

import { signal } from '@pyreon/reactivity'
import type { I18nRoutingConfig } from './i18n-routing'

/**
 * Current locale signal — set by `setLocale()` on the client, and to the
 * default locale when the routes module registers the i18n config.
 *
 * Only the fallback of `useLocale()`: with `zero({ i18n })` the locale comes
 * from the URL's locale prefix, the same answer on the server (every request
 * its own URL, so concurrent renders cannot see each other's locale) and on
 * the hydrating client. Reading this signal on the server is racy across
 * concurrent requests; use `useLocale()`.
 */
export const localeSignal = signal('en')

let _i18nConfig: I18nRoutingConfig | undefined

/**
 * @internal — called by the generated `virtual:zero/routes` module when
 * `zero({ i18n })` is set, so `useLocale()` can derive the locale from the URL
 * in every environment (production SSR, SSG, client), not only under the dev
 * middleware. Emitted code imports it from `@pyreon/zero/internal`.
 */
export function _registerI18nConfig(config: I18nRoutingConfig | undefined): void {
  _i18nConfig = config
  if (config) localeSignal.set(config.defaultLocale)
}

/** The config `_registerI18nConfig` recorded, or `undefined` when i18n is off. */
export function registeredI18nConfig(): I18nRoutingConfig | undefined {
  return _i18nConfig
}
