import { name as __pkgName, version as __pkgVersion } from '../package.json' with { type: 'json' }
import { registerSingleton } from '@pyreon/reactivity'

// Singleton sentinel — fail-loud detection of duplicate @pyreon/i18n
// instances in the same heap. See @pyreon/reactivity/singleton-sentinel for
// full rationale. Hardcoded version is acceptable here — it's a diagnostic
// aid, not a load-bearing identity check.
registerSingleton(__pkgName, __pkgVersion, import.meta.url)

export type { I18nProviderProps } from './context'
export { I18nContext, I18nProvider, useI18n } from './context'
export { createI18n } from './create-i18n'
export { localeDirection } from './direction'
export { interpolate } from './interpolation'
export { matchLocale, preferredLocales } from './locale-match'
export { resolvePluralCategory } from './pluralization'
export type { TransProps } from './trans'
export { parseRichText, Trans } from './trans'
export type {
  DateFormats,
  I18nInstance,
  I18nLocaleSource,
  I18nOptions,
  InterpolationValue,
  InterpolationValues,
  ListFormats,
  NamedFormatters,
  NamespaceLoader,
  NumberFormats,
  PluralRules,
  RelativeTimeFormats,
  TranslationDictionary,
  TranslationMessages,
} from './types'
export type { TextDirection } from './direction'
export type {
  MessageKeys,
  TranslationParams,
  TypedTranslationKey,
} from './type-helpers'
