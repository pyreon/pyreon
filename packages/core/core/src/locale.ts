/**
 * The locale in scope — one source every package reads.
 *
 * One owner, so a page never renders two locales. It lives here, in core, for
 * the reason colour mode does (`color-mode.ts`): every reader already depends
 * on core, so no reader gains a dependency on a sibling package, and a package
 * that never imports this module ships none of it.
 *
 * A source is a set of optional accessors, read-only: it says which locale is
 * in scope, and changing it stays with its owner (an i18n instance, a router).
 * Whoever owns the locale provides one (an `<I18nProvider>`,
 * `@pyreon/ambient`'s `provideLocale`); every reader treats each field as
 * optional and keeps its own default when it is absent, so each package still
 * works alone.
 *
 * The tag and the zone are checked here, where they are provided, so every
 * reader gets the same value and it is always one `Intl` accepts.
 *
 * Client: owner-based context, like every `provide()`. Server: the
 * request-scoped context stack, so one request's locale is never visible to
 * another. Nothing here is written per request outside that stack.
 */
import { createContext, provide, useContext } from './context'

/**
 * The locale in scope, as reactive accessors. Every field is optional: a
 * provider passes what it owns, and a reader that finds a field absent uses
 * its own default.
 */
export interface LocaleSource {
  /** Active BCP 47 tag. Reactive. Below the provider it is in canonical form (`de_DE` reads as `'de-DE'`), and a malformed tag reads as `'en'`. */
  readonly locale?: (() => string) | undefined
  /** Active IANA time zone. Reactive. An unknown one reads as `'UTC'` below the provider. */
  readonly timeZone?: (() => string) | undefined
}

const LocaleSourceContext = /* @__PURE__ */ createContext<LocaleSource | undefined>(undefined)

/**
 * Set once any source has been provided in this process: until then
 * `useLocaleSource` skips the context walk. It holds no locale data, so a
 * process-wide flag is safe on a server.
 */
let provided = false

/**
 * The canonical form of a tag; throws when it has none. Unicode locale
 * identifiers (UTS #35) also allow `_` between subtags and message files are
 * often named that way, so `de_DE` is `de-DE`. The length limit is far above
 * any real tag.
 */
function intlTag(tag: string): string {
  if (tag.length > 100) throw new RangeError()

  return Intl.getCanonicalLocales(tag.replace(/_/g, '-'))[0] as string
}

/** The zone; throws when `Intl` does not know it. A string always: `undefined` would mean the runtime's own zone. */
function intlZone(zone: string): string {
  new Intl.DateTimeFormat('en', { timeZone: String(zone) })

  return zone
}

/**
 * `read` through `accept`, with `fallback` for a value it rejects. The fallback is
 * a constant, not the runtime's own locale or zone, because those differ
 * between the server and the browser and would break hydration. The verdict
 * is kept for the last value only, so an unchanged value is checked once.
 */
function checked(read: () => string, accept: (value: string) => string, fallback: string): () => string {
  // Starts as something no value equals, so the first read is checked whatever
  // it returns (an untyped accessor can return undefined).
  let last: unknown = read
  let result = fallback

  return () => {
    const value = read()
    if (value !== last) {
      last = value
      try {
        result = accept(value)
      } catch {
        result = fallback
        if (process.env.NODE_ENV !== 'production') {
          // oxlint-disable-next-line no-console
          console.warn(
            `[Pyreon] provideLocaleSource(): ${JSON.stringify(String(value).slice(0, 40))} is not a valid ${accept === intlTag ? 'BCP 47 locale tag' : 'IANA time zone'}, so "${fallback}" is used. ` +
              (accept === intlTag ? 'Provide a tag such as "en-US".' : 'Provide a name such as "Europe/Prague".'),
          )
        }
      }
    }

    return result
  }
}

/**
 * Provide a locale source to every component below the caller. Call it in a
 * component's setup. Returns the merged source.
 *
 * Merges over the nearest outer source: an absent field is inherited.
 *
 * `locale` and `timeZone` are checked on every change, so an untrusted value
 * (a cookie) is safe to pass: `de_DE` reads as `'de-DE'`, a malformed tag as
 * `'en'` and an unknown or empty zone as `'UTC'`, the last two with a
 * development warning. Valid is not the same as supported: match a visitor's
 * tag against your own list before it chooses a message file.
 *
 * @example
 * // in a layout component
 * const lang = signal('de')
 * provideLocaleSource({ locale: lang })
 */
export function provideLocaleSource(source: LocaleSource): LocaleSource {
  const outer = useLocaleSource()
  const merged: LocaleSource = {
    locale: source.locale ? checked(source.locale, intlTag, 'en') : outer?.locale,
    timeZone: source.timeZone ? checked(source.timeZone, intlZone, 'UTC') : outer?.timeZone,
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
 * return <p lang={source?.locale?.()}>…</p>
 */
export function useLocaleSource(): LocaleSource | undefined {
  return provided ? useContext(LocaleSourceContext) : undefined
}
