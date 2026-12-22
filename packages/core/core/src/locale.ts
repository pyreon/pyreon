/**
 * The locale in scope — one source every package reads.
 *
 * Before this, four packages each owned a locale: zero's routed URL prefix,
 * `@pyreon/i18n`'s per-instance signal, `@pyreon/ambient`'s own contexts
 * (read by `@pyreon/format`, `@pyreon/time` and `@pyreon/calendar`), and the
 * `<html lang dir>` attribute. None read another, so an app had to bridge
 * them by hand, and a missed bridge rendered two locales on one page. It
 * lives here, in core, for the reason colour mode does (`color-mode.ts`):
 * every reader already depends on core, so no reader gains a dependency on a
 * sibling package, and a package that never imports this module ships none
 * of it.
 *
 * A source is a set of optional accessors. Whoever owns the locale provides
 * one (zero's routing, an `<I18nProvider>`, `@pyreon/ambient`'s
 * `provideLocale` / `provideTimeZone`); every reader treats each field as
 * optional and keeps its own default when it is absent, so each package still
 * works alone.
 *
 * Client: owner-based context, like every `provide()`. Server: the
 * request-scoped context stack, so one request's locale is never visible to
 * another. Nothing here is written per request outside that stack.
 */
import { isClient } from '@pyreon/reactivity'
import { createContext, provide, useContext } from './context'

/** Writing direction of a locale. */
export type LocaleDirection = 'ltr' | 'rtl'

/** A value a translated message can interpolate. */
export type LocaleMessageParam = string | number | bigint | boolean | Date | null | undefined

/**
 * The locale in scope, as reactive accessors. Every field is optional: a
 * provider passes what it owns, and a reader that finds a field absent uses
 * its own default.
 */
export interface LocaleSource {
  /** Active BCP 47 tag. Reactive. */
  readonly locale?: (() => string) | undefined
  /** Active IANA time zone. Reactive. */
  readonly timeZone?: (() => string) | undefined
  /** Writing direction of the active locale. Reactive. */
  readonly dir?: (() => LocaleDirection) | undefined
  /** Switch the locale. Absent: the source is read-only. */
  readonly switchTo?: ((tag: string) => void | Promise<void>) | undefined
  /** Translate a key in the active locale; `undefined` when the key is missing. Reactive. */
  readonly translate?: ((key: string, params?: Readonly<Record<string, LocaleMessageParam>>) => string | undefined) | undefined
}

const LocaleSourceContext = /* @__PURE__ */ createContext<LocaleSource | undefined>(undefined)

/**
 * Set once any source has been provided in this process: until then
 * `useLocaleSource` skips the context walk. It holds no locale data, so a
 * process-wide flag is safe on a server.
 */
let provided = false

/**
 * Provide a locale source to every component below the caller. Call it in a
 * component's setup. Returns the merged source.
 *
 * Merges over the nearest outer source. The time zone is independent of the
 * locale, so an absent `timeZone` is inherited. `dir`, `switchTo` and
 * `translate` describe a particular locale, so they are inherited only when
 * `locale` is too: a subtree that overrides the locale never gets the outer
 * locale's direction, switcher or messages.
 *
 * @example
 * // in a layout component
 * const lang = signal('de')
 * provideLocaleSource({ locale: lang, switchTo: (tag) => lang.set(tag) })
 */
export function provideLocaleSource(source: LocaleSource): LocaleSource {
  const outer = useLocaleSource()
  const inheritsLocale = source.locale === undefined
  const merged: LocaleSource = {
    locale: source.locale ?? outer?.locale,
    timeZone: source.timeZone ?? outer?.timeZone,
    dir: source.dir ?? (inheritsLocale ? outer?.dir : undefined),
    switchTo: source.switchTo ?? (inheritsLocale ? outer?.switchTo : undefined),
    translate: source.translate ?? (inheritsLocale ? outer?.translate : undefined),
  }
  provided = true
  provide(LocaleSourceContext, merged)

  return merged
}

/**
 * The nearest provided locale source, or `undefined` when none is provided.
 * Read its accessors inside an effect, a computed or JSX to follow a switch.
 *
 * @example
 * const source = useLocaleSource()
 * return <button onClick={() => source?.switchTo?.('de')}>Deutsch</button>
 */
export function useLocaleSource(): LocaleSource | undefined {
  return provided ? useContext(LocaleSourceContext) : undefined
}

let lastLang = ''
let lastCanonical: string | undefined

/**
 * The page's declared language: the `<html lang>` attribute as a canonical
 * BCP 47 tag, or `undefined` when it is absent or not a valid tag. Always
 * `undefined` on the server, which has no document.
 *
 * The default for a reader with no provided source (an island root, a
 * component outside the provider): the server wrote that attribute, so the
 * server and the hydrating client agree on it, where `navigator.language`
 * would not.
 *
 * @example
 * // <html lang="de-at">
 * documentLocale() // => 'de-AT'
 */
export function documentLocale(): string | undefined {
  if (!isClient) return undefined
  const lang = document.documentElement.lang
  if (lang === '') return undefined
  if (lang !== lastLang) {
    lastLang = lang
    try {
      lastCanonical = Intl.getCanonicalLocales(lang)[0]
    } catch {
      lastCanonical = undefined
    }
  }

  return lastCanonical
}
