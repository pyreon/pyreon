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
 * line. Their data tables are GENERATED from `locale-data.ts`
 * (`scripts/gen-locale-data.ts`), and all three run one shared case table
 * (`src/tests/locale-match-cases.ts`, rendered into both native suites);
 * `locale-match.test.ts` fails when any copy drifts.
 *
 * `Intl.LocaleMatcher` is still a TC39 proposal, so no runtime offers a
 * matcher. This one follows the Unicode CLDR data that ICU's `LocaleMatcher`
 * uses (language aliases, likely subtags, parent locales), reduced to an
 * ordered list of tiers that is small enough to port exactly.
 */

import { isServer } from '@pyreon/reactivity'
import { EQUIVALENT_LANGUAGES, LANGUAGE_ALIASES, LIKELY_REGIONS, LIKELY_SCRIPTS, REGION_PARENTS } from './locale-data'

interface ParsedTag {
  /** Canonical subtags, extensions and private use dropped: `['zh', 'Hant', 'TW']`. */
  readonly subtags: readonly string[]
  /** The canonical tag: `zh-Hant-TW`. */
  readonly tag: string
  readonly language: string
  /** The explicit script, else the language's likely script, else `''` (unknown). */
  readonly script: string
  /** The explicit region, else `''`. */
  readonly region: string
  /** The subtags after the region (`valencia` in `ca-ES-valencia`), joined, else `''`. */
  readonly variants: string
}

const LETTERS = /^[a-z]+$/
const ALPHANUM = /^[a-z0-9]+$/
const DIGITS = /^[0-9]+$/
/**
 * Only ASCII letters, digits, `-` and `_` can form a tag. Checked on the raw
 * input before anything else, so a non-ASCII character (`é`, a decomposed
 * accent, the Kelvin sign that lowercases to `k`) rejects the tag identically
 * on all three platforms, whatever their string lengths count.
 */
const TAG_CHARS = /^[A-Za-z0-9_-]*$/
/** ASCII whitespace only: `String.trim` differs between JS, Swift and Kotlin beyond it. */
const isAsciiSpace = (code: number): boolean => code === 32 || code === 9 || code === 10 || code === 13

/**
 * `raw` without its outer ASCII space (space, tab, LF, CR). A scan from each
 * end, not a regular expression: `/[ \t\n\r]+$/` retries from every space in a
 * long inner run, which is quadratic on a hostile `Accept-Language` header.
 */
function trimAsciiSpace(raw: string): string {
  let start = 0
  let end = raw.length
  while (start < end && isAsciiSpace(raw.charCodeAt(start))) start++
  while (end > start && isAsciiSpace(raw.charCodeAt(end - 1))) end--

  return start === 0 && end === raw.length ? raw : raw.slice(start, end)
}

/**
 * A BCP 47 tag (or a POSIX-style `en_US`) with conventional casing, its
 * language aliased (`iw` → `he`, `sh` → `sr-Latn`), its extensions (`-u-…`,
 * `-t-…`) and private use (`-x-…`) dropped, or `undefined` when it has no
 * valid language subtag. `lenient` (the REQUESTED side only) skips empty
 * subtags after the first, so a malformed header entry such as `en-` or
 * `en--US` still reads as its language.
 */
function parseTag(raw: string, lenient: boolean): ParsedTag | undefined {
  const trimmed = trimAsciiSpace(raw)
  if (!TAG_CHARS.test(trimmed)) return undefined
  const parts = lowerParts(trimmed, lenient)
  const subtags: string[] = []
  let region = ''
  let explicitScript = ''
  let regionAt = -1
  for (const [i, part] of parts.entries()) {
    // A singleton starts an extension or private use: everything after it is not the language.
    if (part.length === 1) break
    if (!isSubtag(part, i)) return undefined
    if (i === 0) {
      const alias = LANGUAGE_ALIASES[part] ?? part
      const cut = alias.indexOf('-')
      subtags.push(cut < 0 ? alias : alias.slice(0, cut))
      if (cut >= 0) {
        explicitScript = alias.slice(cut + 1)
        subtags.push(explicitScript)
      }
    } else if (i === 1 && part.length === 4 && LETTERS.test(part)) {
      // A script written in the tag wins over one an alias supplied.
      explicitScript = part[0]!.toUpperCase() + part.slice(1)
      if (subtags.length === 2) subtags[1] = explicitScript
      else subtags.push(explicitScript)
    } else if (region === '' && atRegionPosition(subtags.length, explicitScript) && isRegion(part)) {
      region = part.toUpperCase()
      subtags.push(region)
      regionAt = subtags.length
    } else {
      subtags.push(part)
    }
  }
  if (subtags.length === 0) return undefined
  const language = subtags[0]!
  const variantsFrom = regionAt >= 0 ? regionAt : explicitScript === '' ? 1 : 2

  return {
    subtags,
    tag: subtags.join('-'),
    language,
    script: explicitScript || likelyScript(language, region),
    region,
    variants: subtags.slice(variantsFrom).join('-'),
  }
}

/** The lowercased subtags; `lenient` drops empty ones after the first (`en-`, `en--US`). */
function lowerParts(tag: string, lenient: boolean): string[] {
  const parts = tag.toLowerCase().split(/[-_]/)

  return lenient ? parts.filter((part, i) => i === 0 || part !== '') : parts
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

/** `en` → `US`, `zh-Hant` → `TW`; `''` when the language has no listed likely region. */
const likelyRegion = (language: string, script: string): string =>
  LIKELY_REGIONS[`${language}-${script}`] ?? LIKELY_REGIONS[language] ?? ''

/** The CLDR parent region of `language[-script]-region` (`es-MX` → `419`), or `''`. */
function parentRegion(language: string, script: string, region: string): string {
  for (const [parent, children] of REGION_PARENTS) {
    const cut = parent.lastIndexOf('-')
    const owner = parent.slice(0, cut)
    if ((owner === language || owner === `${language}-${script}`) && ` ${children} `.includes(` ${region} `)) {
      return parent.slice(cut + 1)
    }
  }

  return ''
}

/**
 * The region and its CLDR parent regions, nearest first, for a tag whose region
 * is written or likely: `es-MX` → `['MX', '419']`, `en-AT` → `['AT', '150', '001']`,
 * `en` → `['US']`, `cs` → `[]`.
 */
function regionChain(tag: ParsedTag): string[] {
  const out: string[] = []
  let region = tag.region || likelyRegion(tag.language, tag.script)
  while (region !== '' && !out.includes(region)) {
    out.push(region)
    region = parentRegion(tag.language, tag.script, region)
  }

  return out
}

/**
 * The raw string compared for an exact match: outer ASCII space trimmed and
 * ASCII letters lowercased, nothing else, so it is the same string on all three
 * platforms (`toLowerCase` would fold the Kelvin sign to `k`).
 */
const rawKey = (raw: string): string => trimAsciiSpace(raw).replace(/[A-Z]/g, (c) => c.toLowerCase())

/** Two scripts agree when they are equal or either is unknown. */
const scriptsAgree = (a: ParsedTag, b: ParsedTag): boolean => a.script === b.script || a.script === '' || b.script === ''

/**
 * How far `offer` is from `want`, lower is closer, or `-1` for another language.
 * Tiers, each doubled so a variant mismatch (`ca-ES-valencia` for `ca-ES`) sorts
 * after the same tier without one:
 *
 * 0. the same tag;
 * 1. the same region, written or likely (`en-US` for `en`, `zh-Hant-TW` for `zh-TW`);
 * 2–4. a CLDR parent region (`es-419` for `es-MX`, `pt-PT` for `pt-AO`, `en-001` for `en-AU`);
 * 5. the region-less language (`es` for `es-MX`);
 * 6. a region with a shared parent (`en-GB` for `en-AU`, both `en-001`; `es-MX` for `es-419`);
 * 7. the language's likely region (`en-US` for `en-CA`, `es-ES` for `es-419`);
 * 8. any other region.
 *
 * An equivalent language (`no` for `nb`) adds 20, after every tier of the language itself.
 */
function distance(want: ParsedTag, offer: ParsedTag): number {
  let base = 0
  if (offer.language !== want.language) {
    if (EQUIVALENT_LANGUAGES[want.language] !== offer.language) return -1
    base = 20
  } else if (offer.tag === want.tag) {
    return 0
  }
  const wantChain = regionChain(want)
  let tier = 8
  if (offer.region === '') {
    tier = want.region === '' ? 1 : 5
  } else if (wantChain.includes(offer.region)) {
    tier = 1 + wantChain.indexOf(offer.region)
  } else if (regionChain(offer).some((region) => wantChain.includes(region))) {
    tier = 6
  } else if (offer.region === likelyRegion(want.language, want.script)) {
    tier = 7
  }

  return base + tier * 2 + (offer.variants !== '' && offer.variants !== want.variants ? 1 : 0)
}

/** The closest parseable `offered` entry to `want` (ties: the first), within its script when `sameScript`. */
function closest<T extends string>(
  want: ParsedTag,
  offered: ReadonlyArray<{ readonly value: T; readonly tag: ParsedTag | undefined }>,
  sameScript: boolean,
): T | undefined {
  let best: T | undefined
  let bestDistance = Number.POSITIVE_INFINITY
  for (const offer of offered) {
    if (offer.tag === undefined || (sameScript && !scriptsAgree(offer.tag, want))) continue
    const d = distance(want, offer.tag)
    if (d >= 0 && d < bestDistance) {
      best = offer.value
      bestDistance = d
    }
  }

  return best
}

/**
 * The best of the app's `supported` locales for the user's `requested` list
 * (most preferred first), or `defaultLocale` when none is close enough.
 * Returns the `supported` entry exactly as written, so it can key `messages`.
 *
 * The user's order comes first: each requested tag, in order, takes its
 * closest supported locale, and a later preference is only consulted when an
 * earlier one has no supported locale in its language. For one preference the
 * candidates rank by CLDR data (Unicode's locale database, the data behind
 * ICU's `LocaleMatcher`):
 *
 * 1. the exact tag (first the raw strings, ASCII case-insensitive, so a
 *    configured identifier that is no BCP 47 tag, such as `x-pirate`, still
 *    matches itself; such an entry takes no part in the rules below);
 * 2. the same language, script and region, the region written or likely
 *    (a bare `en` is `en-US`, `pt` is `pt-BR`, `zh-TW` is `zh-Hant-TW`);
 * 3. a CLDR parent locale (`es-MX` → `es-419`, `pt-AO` → `pt-PT`,
 *    `en-AU` → `en-001`, `zh-MO` → `zh-HK`), nearest first;
 * 4. the region-less language (`es` for `es-MX`, `zh-Hant` for `zh-HK`);
 * 5. a sibling region under the same parent (`en-GB` for `en-AU`, `es-MX` for `es-419`);
 * 6. the language's likely region (`en-US` for `en-CA`), then any other region;
 * 7. ties keep the order of `supported`.
 *
 * Scripts are compared after adding the likely script (`zh-TW` is Traditional,
 * `sr` is Cyrillic). Another script of the same language is accepted only when
 * no requested tag has a match in its own script, so `['zh-Hant-TW', 'en']`
 * against `['en', 'zh-Hans']` picks `en`. Language aliases from CLDR apply on
 * both sides (`iw` = `he`, `tl` = `fil`, `mo` = `ro`, `sh` = `sr-Latn`,
 * `cmn` = `zh`), and `nb` / `no` match each other after every match in the
 * language itself. Tags compare case-insensitively, `_` reads as `-`,
 * extensions (`-u-…`) are ignored, a tag with a non-ASCII character takes
 * part in the exact match only, an empty subtag in a requested tag (`en-`,
 * `en--US`) is skipped, and it never throws.
 *
 * @example
 * matchLocale(['zh-Hant-TW', 'en'], ['en', 'zh-Hans', 'zh-Hant'], 'en') // => 'zh-Hant'
 * matchLocale(['es-MX'], ['en', 'es-ES', 'es-419'], 'en') // => 'es-419'
 * matchLocale(['en-AU'], ['en-US', 'en-GB'], 'en-US') // => 'en-GB'
 * matchLocale(['pt'], ['pt-PT', 'pt-BR'], 'pt-PT') // => 'pt-BR'
 * matchLocale(['nb-NO'], ['en', 'no'], 'en') // => 'no'
 * matchLocale(['de-AT'], ['en', 'cs'], 'en') // => 'en'
 */
export function matchLocale<T extends string>(
  requested: readonly string[],
  supported: readonly T[],
  defaultLocale: T,
): T {
  const wanted = requested.map((raw) => ({ key: rawKey(raw), tag: parseTag(raw, true) }))
  const offered = supported.map((value) => ({ value, key: rawKey(value), tag: parseTag(value, false) }))
  // Pass 1 keeps each preference in its own script; pass 2 accepts another script of its language.
  for (const sameScript of [true, false]) {
    for (const want of wanted) {
      // The raw strings first: a configured identifier that is no BCP 47 tag (`x-pirate`, `pt-br.v2`) still
      // matches itself exactly, and takes no part in the fallback below.
      const exact = sameScript && want.key !== '' ? offered.find((offer) => offer.key === want.key) : undefined
      if (exact !== undefined) return exact.value
      const best = want.tag === undefined ? undefined : closest(want.tag, offered, sameScript)
      if (best !== undefined) return best
    }
  }

  return defaultLocale
}

/**
 * Normalizes a platform preference list: canonical casing, aliases applied,
 * extensions dropped, unparseable entries and repeats removed, order kept.
 */
export function normalizePreferredLocales(raw: readonly string[]): string[] {
  const out: string[] = []
  for (const entry of raw) {
    const tag = parseTag(entry, false)?.tag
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
 * A browser Web Worker (dedicated, shared or service): no `document`, so
 * `isServer` is true there, but it has the user's `navigator.languages`.
 * `importScripts` exists on every browser `WorkerGlobalScope` (a module worker
 * has it too; it throws only when called) and on no server runtime: Node 21+,
 * Bun and Deno define a `navigator`, whose list is the SERVER's locale.
 */
const inBrowserWorker = (): boolean => typeof (globalThis as { importScripts?: unknown }).importScripts === 'function'

/**
 * The user's preferred locales, most preferred first, as BCP 47 tags with
 * conventional casing (`['cs-CZ', 'en-US']`). Read synchronously, so the
 * starting locale is chosen before the first render. On the web it is
 * `navigator.languages` (on the main thread and in a Web Worker); natively
 * PMTC lowers it to the platform list (iOS `Locale.preferredLanguages`, which
 * carries a per-app language set in Settings; Android `LocaleList.getDefault()`,
 * which carries a per-app locale).
 *
 * It is a snapshot, not a signal: pass it to `matchLocale` once, when the app
 * starts, and let the app own `i18n.locale` from then on.
 *
 * On the server there is no user, so it returns `[]` (and warns once in
 * development), even though Node, Bun and Deno define a `navigator`: its list
 * is the server's own locale, and choosing the rendered locale from it would
 * differ from the hydrating client. For SSR, carry the locale in the URL
 * (`@pyreon/zero`'s `zero({ i18n })`, which negotiates the locale cookie and
 * `Accept-Language` on the server with this same matcher).
 *
 * @example
 * const i18n = createI18n({ locale: matchLocale(preferredLocales(), ['en', 'cs'], 'en'), messages })
 */
export function preferredLocales(): string[] {
  if (isServer && !inBrowserWorker()) {
    if (process.env.NODE_ENV !== 'production' && !warnedOnServer) {
      warnedOnServer = true
      console.warn(
        '[Pyreon] preferredLocales() has no user preference on the server and returns []. ' +
          'A locale chosen from it renders the default on the server while the hydrating client picks the user\'s own: a hydration mismatch. ' +
          "For SSR and SSG, pick the locale on the server from the request (@pyreon/zero's zero({ i18n }) negotiates Accept-Language with the same matchLocale and carries it in the URL) " +
          'and start the client from the server\'s choice (useLocale()), not from preferredLocales(). preferredLocales() is for client-only (SPA) and native starts.',
      )
    }

    return []
  }
  if (typeof navigator === 'undefined') return []
  const { languages, language } = navigator
  const list = languages !== undefined && languages.length > 0 ? languages : language ? [language] : []

  return normalizePreferredLocales(list)
}
