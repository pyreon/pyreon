// ─── The app-root locale provider (registered only with `zero({ i18n })`) ───
//
// Provides the routed locale as the app's one locale source
// (`provideLocaleSource` from `@pyreon/core`), so `@pyreon/format`,
// `@pyreon/time`, `@pyreon/calendar` and an i18n instance bound to
// `routeLocale` all follow the URL, and writes `<html lang dir>` from it (in
// canonical form: a configured `pt_BR` is `lang="pt-BR"`).
//
// The generated routes module registers it (`_registerI18nConfig(config,
// LocaleRoot)`, through `@pyreon/zero/internal`) only when i18n is configured,
// so an app without i18n never bundles it. Every value comes from the routed
// URL, which `extractLocaleFromPath` matches against the configured locales:
// nothing a visitor sends reaches `<html lang>` unless it is a configured
// locale. The server writes the attributes into the document's start tag and
// the hydrating client computes the same values from the same URL. An
// islands-only page has no app root: `island-locale.ts` provides it there.

import type { Props, VNodeChild } from '@pyreon/core'
import { nativeCompat, provideLocaleSource } from '@pyreon/core'
import { _missingLocale } from '@pyreon/core/internal'
import { useHead } from '@pyreon/head'
import { localeDirection } from '@pyreon/i18n/core'
import { routeLocale } from './i18n-routing'
import { warnLocaleReadOutsidePage } from './locale-read-warning'

// With this module zero provides the locale to every page, so a formatter that finds none runs in the wrong place.
if (process.env.NODE_ENV !== 'production') _missingLocale.report = warnLocaleReadOutsidePage

function LocaleRootImpl(props: Props & { children?: VNodeChild }): VNodeChild {
  // The provided accessor, which is canonical and what every other reader gets.
  const { locale = routeLocale } = provideLocaleSource({ locale: routeLocale })
  useHead(() => ({ htmlAttrs: { lang: locale(), dir: localeDirection(locale()) } }))

  return props.children
}

/** @internal — the app-root provider of the routed locale; see the module comment. */
export const LocaleRoot = /* @__PURE__ */ nativeCompat(LocaleRootImpl)
