/**
 * The Unicode CLDR data `matchLocale` needs, and nothing more. This file is the
 * ONE source: `scripts/gen-locale-data.ts` renders the same tables into the
 * Swift and Kotlin runtimes (`native/swift/PyreonLocales.swift`,
 * `native/kotlin/com/pyreon/runtime/PyreonLocales.kt`), and
 * `locale-match.test.ts` fails when either copy drifts from this one.
 *
 * Source: CLDR 49 (`cldr-json/cldr-core/supplemental`). The likely-subtag and
 * alias rows are also checked against the ICU that ships with Node
 * (`Intl.Locale#maximize`, `Intl.getCanonicalLocales`) by the test suite.
 *
 * Every table is a plain literal, so a bundle that never calls `matchLocale` or
 * `preferredLocales` drops all of it.
 */

/**
 * Language aliases from CLDR `supplementalMetadata` (`<languageAlias>`): the
 * deprecated and legacy codes platforms still report (Java's `Locale` kept
 * `iw` / `in` / `ji` for decades; `tl` is the pre-2007 Filipino code), and the
 * macrolanguage code `cmn`. A replacement may carry a script (`sh` is
 * Serbo-Croatian in Latin script); a script written in the tag wins over it.
 */
export const LANGUAGE_ALIASES: Readonly<Record<string, string>> = {
  cmn: 'zh',
  in: 'id',
  iw: 'he',
  ji: 'yi',
  jw: 'jv',
  mo: 'ro',
  sh: 'sr-Latn',
  tl: 'fil',
}

/**
 * Languages CLDR treats as the same written language under two codes: its
 * `languageMatching` gives `nb` (Norwegian Bokmål) and `no` (Norwegian)
 * distance 1, and `parentLocales` makes `no` the parent of `nb`. Android
 * reports `nb`, many apps ship `no`. A match through this table ranks below
 * every match in the requested language itself.
 */
export const EQUIVALENT_LANGUAGES: Readonly<Record<string, string>> = {
  nb: 'no',
  no: 'nb',
}

/**
 * Likely scripts (CLDR `likelySubtags`) for the languages written in more than
 * one script, where a script mismatch means the user cannot read the text:
 * `language: [default script, region → script overrides]`. A language not
 * listed has an unknown script, which agrees with any script.
 */
export const LIKELY_SCRIPTS: Readonly<Record<string, readonly [string, Readonly<Record<string, string>>]>> = {
  az: ['Latn', { IR: 'Arab' }],
  pa: ['Guru', { PK: 'Arab' }],
  sr: ['Cyrl', { ME: 'Latn' }],
  uz: ['Latn', { AF: 'Arab' }],
  zh: ['Hans', { HK: 'Hant', MO: 'Hant', TW: 'Hant' }],
}

/**
 * Likely regions (CLDR `likelySubtags`) for the languages apps commonly ship in
 * several regional variants. A bare `en` is `en-US`, a bare `pt` is `pt-BR`: it
 * decides which of several regional variants a region-less preference gets,
 * and is the tie-breaker among unrelated regions. Keyed by language, or by
 * `language-Script` where the script decides it (`zh-Hant` is Taiwan).
 */
export const LIKELY_REGIONS: Readonly<Record<string, string>> = {
  ar: 'EG',
  de: 'DE',
  en: 'US',
  es: 'ES',
  fr: 'FR',
  it: 'IT',
  nl: 'NL',
  pt: 'BR',
  sv: 'SE',
  'zh-Hans': 'CN',
  'zh-Hant': 'TW',
}

/**
 * CLDR `parentLocales` for regional variants: `[parent, child regions]`. The
 * parent is `language[-Script]-REGION`; each listed region's locale inherits
 * from it (`es-MX` → `es-419`, `pt-AO` → `pt-PT`, `en-AU` → `en-001`,
 * `en-AT` → `en-150` → `en-001`, `zh-Hant-MO` → `zh-Hant-HK`). Only the rows
 * within one language are kept; CLDR's cross-script rows (`az-Arab` → root,
 * `hi-Latn` → `en-IN`) do not decide a match here.
 */
export const REGION_PARENTS: ReadonlyArray<readonly [string, string]> = [
  [
    'en-001',
    '150 AG AI AU BB BM BS BW BZ CC CK CM CX CY DG DM ER FJ FK FM GB GD GG GH GI GM GS GY HK ID IE IL IM IN IO JE JM KE KI KN KY LC LR LS MG MO MS MT MU MV MW MY NA NF NG NR NU NZ PG PK PN PW RW SB SC SD SG SH SL SS SX SZ TC TK TO TT TV TZ UG VC VG VU WS ZA ZM ZW',
  ],
  ['en-150', 'AT BE CH CZ DE DK EE ES FI FR GE HU IT LT LV NL NO PL PT RO SE SI SK UA'],
  ['es-419', 'AR BO BR BZ CL CO CR CU DO EC GT HN JP MX NI PA PE PR PY SV US UY VE'],
  ['pt-PT', 'AO CH CV FR GQ GW LU MO MZ ST TL'],
  ['zh-Hant-HK', 'MO'],
]
