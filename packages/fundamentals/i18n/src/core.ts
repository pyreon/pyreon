/**
 * Framework-agnostic i18n core — no @pyreon/core dependency.
 * Use this entry point for backend/server usage where you only need
 * createI18n() and translation utilities.
 *
 * @example
 * ```ts
 * import { createI18n, interpolate } from "@pyreon/i18n/core"
 * ```
 */
export { createI18n } from './create-i18n'
export { localeDirection } from './direction'
export { interpolate } from './interpolation'
export { matchLocale, preferredLocales } from './locale-match'
export { resolvePluralCategory } from './pluralization'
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
