// ─── i18n routing state (client-safe, non-entry) ───────────────────────────
//
// Module state behind `useLocale()` / `switchLocale()` in `i18n-routing.ts`,
// split out so the `_`-prefixed setters are not exports of the public
// `@pyreon/zero` / `@pyreon/zero/i18n-routing` entries. They are reachable
// only through `@pyreon/zero/internal`.

import type { ComponentFn } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { requestScopedSignal } from '@pyreon/reactivity/request-scope'
import type { I18nRoutingConfig } from './i18n-routing'

/** The process-wide locale: the default every request starts from. */
const defaultLocale = signal('en')

/**
 * Current locale signal — the default locale once the routes module registers
 * the i18n config.
 *
 * Only the fallback of `useLocale()`: with `zero({ i18n })` the locale comes
 * from the URL's locale prefix, the same answer on the server and on the
 * hydrating client. Per request on the server: a `localeSignal.set()` during a
 * server request changes that request's locale only, starting from the
 * registered default (#5069).
 */
export const localeSignal = requestScopedSignal(defaultLocale)

let _i18nConfig: I18nRoutingConfig | undefined
let _localeRoot: ComponentFn | undefined

/**
 * @internal — called by the generated `virtual:zero/routes` module when
 * `zero({ i18n })` is set, so `useLocale()` can derive the locale from the URL
 * in every environment (production SSR, SSG, client), not only under the dev
 * middleware, and the app root provides the routed locale (`root`: the
 * component that provides it and writes `<html lang dir>`). Emitted code
 * imports both from `@pyreon/zero/internal`, so an app without i18n never
 * bundles the root component.
 */
export function _registerI18nConfig(config: I18nRoutingConfig | undefined, root?: ComponentFn): void {
  _i18nConfig = config
  _localeRoot = config ? root : undefined
  // The process default, never a request's: the routes module can first load
  // during a request (a lazy server chunk), and the default is every request's.
  if (config) defaultLocale.set(config.defaultLocale)
}

/** The config `_registerI18nConfig` recorded, or `undefined` when i18n is off. */
export function registeredI18nConfig(): I18nRoutingConfig | undefined {
  return _i18nConfig
}

/** The app-root locale provider `_registerI18nConfig` recorded, or `undefined` when i18n is off. */
export function registeredLocaleRoot(): ComponentFn | undefined {
  return _localeRoot
}
