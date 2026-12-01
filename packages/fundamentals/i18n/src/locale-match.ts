/**
 * The user's preferred locales, and the best supported locale for them.
 *
 * `preferredLocales()` reads the platform's ordered preference list (web
 * `navigator.languages`, iOS `Locale.preferredLanguages`, Android
 * `LocaleList.getDefault()`) and `matchLocale()` picks the app's best
 * supported locale from it. Together they choose the locale an app STARTS in:
 *
 *     createI18n({ locale: matchLocale(preferredLocales(), ['en', 'cs'], 'en'), messages })
 *
 * The native runtimes (`native/swift/PyreonLocales.swift`,
 * `native/kotlin/com/pyreon/runtime/PyreonLocales.kt`) port this file line for
 * line, and the three are held to one shared case table
 * (`native/tests`, checked by `locale-match.test.ts`).
 *
 * `Intl.LocaleMatcher` is still a TC39 proposal, so no runtime offers the
 * matcher; this one is RFC 4647 "lookup" plus the two corrections lookup
 * lacks: a script is compared after adding the language's likely script
 * (`zh-TW` is Traditional, `sr` is Cyrillic), and a sibling region is
 * accepted (`pt-PT` for a `pt-BR` user, `en-US` for an `en` user).
 */

import { isServer } from '@pyreon/reactivity'

interface ParsedTag {
  /** Canonical subtags, extensions and private use dropped: `['zh', 'Hant', 'TW']`. */
  readonly subtags: readonly string[]
  /** The canonical tag: `zh-Hant-TW`. */
  readonly tag: string
  readonly language: string
  readonly region: string
  /** The explicit script, else the language's likely script, else `''` (unknown). */
  readonly script: string
}

/** Deprecated ISO 639 codes the platforms still report (Java's `Locale` kept `iw` / `in` / `ji` for decades). */
const LANGUAGE_ALIASES: Readonly<Record<string, string>> = { iw: 'he', in: 'id', ji: 'yi' }

/**
 * Likely scripts (CLDR `likelySubtags`) for the languages written in more than
 * one script, where a script mismatch means the user cannot read the text.
 * `language: [default script, region → script overrides]`. A language not
 * listed has an unknown script, which agrees with any script.
 */
// <likely-scripts>
const LIKELY_SCRIPTS: Readonly<Record<string, readonly [string, Readonly<Record<string, string>>]>> = {
  zh: ['Hans', { TW: 'Hant', HK: 'Hant', MO: 'Hant' }],
  sr: ['Cyrl', { ME: 'Latn' }],
  uz: ['Latn', { AF: 'Arab' }],
  az: ['Latn', { IR: 'Arab' }],
  pa: ['Guru', { PK: 'Arab' }],
}
// </likely-scripts>

const LETTERS = /^[a-z]+$/
const ALPHANUM = /^[a-z0-9]+$/
const DIGITS = /^[0-9]+$/

/**
 * A BCP 47 tag (or a POSIX-style `en_US`) with conventional casing, its
 * extensions (`-u-…`, `-t-…`) and private use (`-x-…`) dropped, or `undefined`
 * when it has no valid language subtag.
 */
function parseTag(raw: string): ParsedTag | undefined {
  const parts = raw.trim().toLowerCase().split(/[-_]/)
  const subtags: string[] = []
  let region = ''
  let explicitScript = ''
  for (const [i, part] of parts.entries()) {
    // A singleton starts an extension or private use: everything after it is not the language.
    if (part.length === 1) break
    if (!isSubtag(part, i)) return undefined
    if (i === 0) {
      subtags.push(LANGUAGE_ALIASES[part] ?? part)
    } else if (i === 1 && part.length === 4 && LETTERS.test(part)) {
      explicitScript = part[0]!.toUpperCase() + part.slice(1)
      subtags.push(explicitScript)
    } else if (region === '' && atRegionPosition(subtags.length, explicitScript) && isRegion(part)) {
      region = part.toUpperCase()
      subtags.push(region)
    } else {
      subtags.push(part)
    }
  }
  if (subtags.length === 0) return undefined
  const language = subtags[0]!

  return { subtags, tag: subtags.join('-'), language, region, script: explicitScript || likelyScript(language, region) }
}

/** 2–8 letters and digits; the first (language) subtag is letters only. */
const isSubtag = (part: string, index: number): boolean =>
  part.length <= 8 && ALPHANUM.test(part) && (index > 0 || (part.length >= 2 && LETTERS.test(part)))

/** A region follows the language, or the language and an explicit script. */
const atRegionPosition = (count: number, explicitScript: string): boolean =>
  count === 1 || (count === 2 && explicitScript !== '')

const isRegion = (part: string): boolean => (part.length === 2 && LETTERS.test(part)) || (part.length === 3 && DIGITS.test(part))

function likelyScript(language: string, region: string): string {
  const likely = LIKELY_SCRIPTS[language]

  return likely === undefined ? '' : (likely[1][region] ?? likely[0])
}

/** Two scripts agree when they are equal or either is unknown. */
const scriptsAgree = (a: ParsedTag, b: ParsedTag): boolean => a.script === b.script || a.script === '' || b.script === ''

/** `zh-Hant-TW` → `['zh-Hant', 'zh']`: the RFC 4647 lookup truncations, longest first. */
function parents(tag: ParsedTag): string[] {
  const out: string[] = []
  for (let n = tag.subtags.length - 1; n >= 1; n--) out.push(tag.subtags.slice(0, n).join('-'))
  return out
}

/**
 * The best of the app's `supported` locales for the user's `requested` list
 * (most preferred first), or `defaultLocale` when none is close enough.
 * Returns the `supported` entry exactly as written, so it can key `messages`.
 *
 * Each requested tag, in order, is tried in its own script first: the exact
 * tag, then its parents (`zh-Hant-TW` → `zh-Hant` → `zh`), then a sibling with
 * the same language and script (the same region first, then the first in
 * `supported` order: `pt-PT` for `pt-BR`, `zh-TW` for `zh-Hant-HK`). Only when
 * no requested tag matches in its script is a different script of the same
 * language accepted (`sr-Latn` for `sr`). Tags compare case-insensitively,
 * `_` reads as `-`, and extensions (`-u-…`) are ignored. Never throws.
 *
 * @example
 * matchLocale(['zh-Hant-TW', 'en'], ['en', 'zh-Hans', 'zh-Hant'], 'en') // => 'zh-Hant'
 * matchLocale(['pt-BR'], ['en', 'pt-PT'], 'en') // => 'pt-PT'
 * matchLocale(['de-AT'], ['en', 'cs'], 'en') // => 'en'
 */
export function matchLocale<T extends string>(
  requested: readonly string[],
  supported: readonly T[],
  defaultLocale: T,
): T {
  const wanted: ParsedTag[] = []
  for (const raw of requested) {
    const tag = parseTag(raw)
    if (tag !== undefined) wanted.push(tag)
  }
  const offered: Array<{ readonly value: T; readonly tag: ParsedTag }> = []
  for (const value of supported) {
    const tag = parseTag(value)
    if (tag !== undefined) offered.push({ value, tag })
  }
  const find = (accept: (tag: ParsedTag) => boolean): T | undefined => {
    for (const entry of offered) if (accept(entry.tag)) return entry.value
    return undefined
  }

  // Pass 1: each preference, in order, in its own script.
  for (const want of wanted) {
    const exact = find((tag) => tag.tag === want.tag)
    if (exact !== undefined) return exact
    for (const parent of parents(want)) {
      const hit = find((tag) => tag.tag === parent && scriptsAgree(tag, want))
      if (hit !== undefined) return hit
    }
    if (want.region !== '') {
      const sameRegion = find((tag) => tag.language === want.language && tag.region === want.region && scriptsAgree(tag, want))
      if (sameRegion !== undefined) return sameRegion
    }
    const sibling = find((tag) => tag.language === want.language && scriptsAgree(tag, want))
    if (sibling !== undefined) return sibling
  }
  // Pass 2: the same language in another script, only when no preference matched in its own.
  for (const want of wanted) {
    for (const parent of parents(want)) {
      const hit = find((tag) => tag.tag === parent)
      if (hit !== undefined) return hit
    }
    const sameLanguage = find((tag) => tag.language === want.language)
    if (sameLanguage !== undefined) return sameLanguage
  }

  return defaultLocale
}

/**
 * Normalizes a platform preference list: canonical casing, extensions dropped,
 * unparseable entries and repeats removed, order kept.
 */
export function normalizePreferredLocales(raw: readonly string[]): string[] {
  const out: string[] = []
  for (const entry of raw) {
    const tag = parseTag(entry)?.tag
    if (tag !== undefined && !out.includes(tag)) out.push(tag)
  }

  return out
}

let warnedOnServer = false

/** Test hook: forget that the server warning was printed. */
export function _resetPreferredLocalesWarning(): void {
  warnedOnServer = false
}

/**
 * The user's preferred locales, most preferred first, as BCP 47 tags with
 * conventional casing (`['cs-CZ', 'en-US']`). Read synchronously, so the
 * starting locale is chosen before the first render. On the web it is
 * `navigator.languages`; natively PMTC lowers it to the platform list (iOS
 * `Locale.preferredLanguages`, which carries a per-app language set in
 * Settings; Android `LocaleList.getDefault()`, which carries a per-app locale).
 *
 * It is a snapshot, not a signal: pass it to `matchLocale` once, when the app
 * starts, and let the app own `i18n.locale` from then on.
 *
 * On the server there is no device, so it returns `[]` (and warns once in
 * development): a server render cannot know the browser's list, so choosing
 * the rendered locale from it would differ from the hydrating client. For SSR,
 * carry the locale in the URL (`@pyreon/zero`'s `i18nRouting`, which negotiates
 * `Accept-Language` on the server).
 *
 * @example
 * const i18n = createI18n({ locale: matchLocale(preferredLocales(), ['en', 'cs'], 'en'), messages })
 */
export function preferredLocales(): string[] {
  if (isServer) {
    if (process.env.NODE_ENV !== 'production' && !warnedOnServer) {
      warnedOnServer = true
      console.warn(
        '[Pyreon] preferredLocales() has no user preference on the server and returns []. ' +
          'A locale chosen from it renders the default on the server and may differ on the hydrating client. ' +
          "For SSR, carry the locale in the URL (@pyreon/zero's i18nRouting negotiates Accept-Language) and read it with useLocale().",
      )
    }

    return []
  }
  const nav = typeof navigator === 'undefined' ? undefined : navigator
  const list = nav?.languages !== undefined && nav.languages.length > 0 ? nav.languages : nav?.language ? [nav.language] : []

  return normalizePreferredLocales(list)
}
