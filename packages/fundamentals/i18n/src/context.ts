import type { Props, VNodeChild } from '@pyreon/core'
import { createContext, nativeCompat, provide, provideLocaleSource, useContext } from '@pyreon/core'
import { _showsChildren } from '@pyreon/core/internal'
import type { I18nInstance } from './types'

export const I18nContext = createContext<I18nInstance | null>(null)

export interface I18nProviderProps extends Props {
  /** The i18n instance to provide (from `createI18n`). */
  value: I18nInstance
  children?: VNodeChild
}

/**
 * Make `i18n` the instance `useI18n()` returns below the calling component: the function form of `<I18nProvider>`.
 *
 * @example
 * function Layout(props: { children?: VNodeChild }) {
 *   provideI18n(i18n)
 *
 *   return <main>{props.children}</main>
 * }
 */
export function provideI18n(i18n: I18nInstance): void {
  provide(I18nContext, i18n)
  provideLocaleSource({ locale: i18n.locale })
}

/**
 * Provide an i18n instance to the component tree.
 *
 * It also provides the app's one locale source (`provideLocaleSource` from
 * `@pyreon/core`) with the instance's locale, so `@pyreon/format`,
 * `@pyreon/time`, `@pyreon/calendar` and any other reader below follow
 * `i18n.locale` with no bridge code. The outer source's time zone is kept.
 *
 * @example
 * const i18n = createI18n({ locale: 'en', messages: { en: { hello: 'Hello' } } })
 *
 * // In JSX:
 * <I18nProvider value={i18n}>
 *   <App />
 * </I18nProvider>
 */
function I18nProvider(props: I18nProviderProps): VNodeChild {
  provideI18n(props.value)

  return props.children
}

// Mark as native — compat-mode jsx() runtimes skip wrapCompatComponent so
// provide(I18nContext, ...) runs inside Pyreon's setup frame.
// ASSIGNMENT + /* @__PURE__ */ form (not a bare statement): inside a built
// lib's shared chunk a bare `nativeCompat(X)` call is an unremovable side
// effect that RETAINS the component body in every consumer bundle that
// never imports it (see runtime-dom's native-compat-treeshake lock). The
// PURE call is droppable exactly when the export is unused; when used it
// returns the SAME fn with the marker applied.
const _I18nProvider = /* @__PURE__ */ _showsChildren(/* @__PURE__ */ nativeCompat(I18nProvider))
export { _I18nProvider as I18nProvider }

/**
 * Access the i18n instance from the nearest I18nProvider.
 * Must be called within a component tree wrapped by I18nProvider.
 *
 * @example
 * function Greeting() {
 *   const { t, locale } = useI18n()
 *   return <h1>{t('greeting', { name: 'World' })}</h1>
 * }
 */
export function useI18n(): I18nInstance {
  const instance = useContext(I18nContext)
  if (!instance) {
    throw new Error('[@pyreon/i18n] useI18n() must be used within an <I18nProvider>.')
  }

  return instance
}
