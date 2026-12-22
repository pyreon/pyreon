// ─── The app-root locale provider (registered only with `zero({ i18n })`) ───
//
// Provides the routed locale as the app's one locale source
// (`provideLocaleSource` from `@pyreon/core`), so `@pyreon/format`,
// `@pyreon/time`, `@pyreon/calendar`, hooks and an i18n instance bound to
// `routeLocale` all follow the URL, and writes `<html lang dir>` from it.
//
// The generated routes module registers it (`_registerI18nConfig(config,
// LocaleRoot)`, through `@pyreon/zero/internal`) only when i18n is configured,
// so an app without i18n never bundles it. Every value comes from the routed
// URL, which `extractLocaleFromPath` matches against the configured locales:
// nothing a visitor sends reaches `<html lang>` unless it is a configured
// locale. The server writes the attributes into the document's start tag and
// the hydrating client computes the same values from the same URL.

import type { Props, VNodeChild } from '@pyreon/core'
import { nativeCompat, provideLocaleSource } from '@pyreon/core'
import { useHead } from '@pyreon/head'
import { routeLocale } from './i18n-routing'

function LocaleRootImpl(props: Props & { children?: VNodeChild }): VNodeChild {
  provideLocaleSource(routeLocale)
  useHead(() => ({ htmlAttrs: { lang: routeLocale.locale(), dir: routeLocale.dir() } }))

  return props.children
}

/** @internal — the app-root provider of the routed locale; see the module comment. */
export const LocaleRoot = /* @__PURE__ */ nativeCompat(LocaleRootImpl)
