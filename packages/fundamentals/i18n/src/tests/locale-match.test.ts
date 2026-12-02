// `matchLocale` / `preferredLocales` on the web, and the ties that keep the
// native ports (`native/swift/PyreonLocales.swift`,
// `native/kotlin/.../PyreonLocales.kt`) choosing the same locale:
//
//   1. one case table (`locale-match-cases.ts`) runs here through the web
//      `matchLocale`, and is rendered into both native suites, which run it
//      against their ports;
//   2. the native data tables are rendered from `locale-data.ts`;
//   3. the rendered copies equal what `scripts/gen-locale-data.ts` produces now,
//      so a hand edit or a forgotten regeneration fails here;
//   4. the CLDR rows agree with the ICU that ships with Node, where ICU exposes them.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expectedSources, generatedBlocks } from './locale-data-codegen'
import { _resetPreferredLocalesWarning } from '../internal'
import { EQUIVALENT_LANGUAGES, LANGUAGE_ALIASES, LIKELY_REGIONS, LIKELY_SCRIPTS, REGION_PARENTS } from '../locale-data'
import { matchLocale, normalizePreferredLocales, preferredLocales } from '../locale-match'
import { LOCALE_MATCH_CASES, LOCALE_NORMALIZE_CASES } from './locale-match-cases'

const ROOT = resolve(import.meta.dirname, '../..')
const list = (s: string): string[] => (s === '' ? [] : s.split(','))

describe('matchLocale — the shared case table', () => {
  it('covers every rule (at least 80 cases)', () => {
    expect(LOCALE_MATCH_CASES.length).toBeGreaterThanOrEqual(80)
  })

  it.each(LOCALE_MATCH_CASES.map((row) => [...row]))(
    'requested [%s] in [%s] (default %s) → %s',
    (requested, supported, fallback, expected) => {
      expect(matchLocale(list(requested), list(supported), fallback)).toBe(expected)
    },
  )

  it.each(LOCALE_NORMALIZE_CASES.map((row) => [...row]))('normalizes %s → %s', (raw, expected) => {
    expect(normalizePreferredLocales(raw.split('|')).join(',')).toBe(expected)
  })

  it('the Swift and Kotlin tables and cases are exactly what the generator renders from the TS source', () => {
    const blocks = generatedBlocks()
    expect(new Set(blocks.map((b) => b.file)).size).toBe(4)
    for (const [file, expected] of expectedSources()) {
      expect(readFileSync(resolve(ROOT, file), 'utf8'), `${file} drifted: run bun scripts/gen-locale-data.ts --write`).toBe(expected)
    }
  })

  it('the drift check catches a hand edit to a native table', () => {
    const swift = 'native/swift/PyreonLocales.swift'
    const edited = (file: string) => {
      const source = readFileSync(resolve(ROOT, file), 'utf8')
      return file === swift ? source.replace('"pt": "BR"', '"pt": "PT"') : source
    }
    expect(edited(swift)).not.toBe(readFileSync(resolve(ROOT, swift), 'utf8'))
    expect(expectedSources(edited).get(swift)).not.toBe(edited(swift))
  })
})

describe('the CLDR data agrees with the ICU in Node', () => {
  it('language aliases canonicalize as Intl does', () => {
    for (const [alias, replacement] of Object.entries(LANGUAGE_ALIASES)) {
      expect(Intl.getCanonicalLocales(alias)[0], alias).toBe(replacement)
    }
  })

  it('likely scripts and regions maximize as Intl.Locale does', () => {
    for (const [language, [script, byRegion]] of Object.entries(LIKELY_SCRIPTS)) {
      expect(new Intl.Locale(language).maximize().script, language).toBe(script)
      for (const [region, regional] of Object.entries(byRegion)) {
        expect(new Intl.Locale(`${language}-${region}`).maximize().script, `${language}-${region}`).toBe(regional)
      }
    }
    for (const [tag, region] of Object.entries(LIKELY_REGIONS)) {
      expect(new Intl.Locale(tag).maximize().region, tag).toBe(region)
    }
  })

  it('parent-locale rows stay within one language and name real regions', () => {
    for (const [parent, children] of REGION_PARENTS) {
      const regions = children.split(' ')
      expect(new Set(regions).size, parent).toBe(regions.length)
      for (const region of regions) expect(Intl.getCanonicalLocales(`${parent.split('-')[0]}-${region}`)).toHaveLength(1)
    }
    expect(EQUIVALENT_LANGUAGES.nb).toBe('no')
    expect(EQUIVALENT_LANGUAGES.no).toBe('nb')
  })
})

describe('matchLocale — the contract', () => {
  it('the issue cases: script and region fallback', () => {
    const supported = ['en', 'zh-Hans', 'zh-Hant', 'pt-BR', 'pt-PT', 'sr', 'sr-Latn'] as const
    expect(matchLocale(['zh-Hant-TW'], supported, 'en')).toBe('zh-Hant')
    expect(matchLocale(['zh-TW'], supported, 'en')).toBe('zh-Hant')
    expect(matchLocale(['zh-CN'], supported, 'en')).toBe('zh-Hans')
    expect(matchLocale(['pt-BR'], supported, 'en')).toBe('pt-BR')
    expect(matchLocale(['pt-PT'], supported, 'en')).toBe('pt-PT')
    // pt-AO inherits from pt-PT in CLDR (it was pt-BR, the first pt in the list, before #5001's review).
    expect(matchLocale(['pt-AO'], supported, 'en')).toBe('pt-PT')
    expect(matchLocale(['sr-Latn-RS'], supported, 'en')).toBe('sr-Latn')
    expect(matchLocale(['sr-RS'], supported, 'en')).toBe('sr')
  })

  it('a later preference in its own script beats an earlier one in another script', () => {
    expect(matchLocale(['zh-Hant-TW', 'en'], ['en', 'zh-Hans'], 'en')).toBe('en')
    expect(matchLocale(['zh-Hant-TW', 'ja'], ['en', 'zh-Hans'], 'en')).toBe('zh-Hans')
  })

  it('returns the supported entry exactly as written, or the default verbatim', () => {
    expect(matchLocale(['EN_us'], ['en-US'], 'cs')).toBe('en-US')
    expect(matchLocale(['xx'], ['en'], 'not-in-the-list')).toBe('not-in-the-list')
    expect(matchLocale([], ['en'], 'en')).toBe('en')
  })

  it('never throws on malformed input', () => {
    expect(matchLocale(['', '*', '-', 'a', '123', 'toolongsubtag', 'en--US', 'é'], ['', 'en', '-x'], 'en')).toBe('en')
  })

  it('narrows the result to the supported union', () => {
    const picked = matchLocale(['cs'], ['en', 'cs'], 'en')
    const check: 'en' | 'cs' = picked
    expect(check).toBe('cs')
  })

  it('normalizes like Intl.getCanonicalLocales for the tags platforms report (extensions aside)', () => {
    for (const tag of ['en-us', 'zh-hant-tw', 'sr-latn-rs', 'es-419', 'ca-es-valencia', 'de-ch-1996', 'iw-il', 'pt-br', 'tl-ph', 'sh-rs', 'mo', 'cmn', 'jw']) {
      expect(normalizePreferredLocales([tag])).toEqual(Intl.getCanonicalLocales(tag))
    }
  })
})

describe('preferredLocales — browser', () => {
  afterEach(() => vi.restoreAllMocks())

  it('reads navigator.languages in order, normalized', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['cs-CZ', 'en_us', 'cs-cz', 'de'])
    expect(preferredLocales()).toEqual(['cs-CZ', 'en-US', 'de'])
  })

  it('falls back to navigator.language when the list is empty', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue([])
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('pt-br')
    expect(preferredLocales()).toEqual(['pt-BR'])
  })

  it('is [] when the browser reports nothing', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue([])
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('')
    expect(preferredLocales()).toEqual([])
  })

  it('returns a fresh array each call (a snapshot, not shared state)', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en'])
    const first = preferredLocales()
    first.push('mutated')
    expect(preferredLocales()).toEqual(['en'])
  })

  it('works without a navigator global', () => {
    vi.stubGlobal('navigator', undefined)
    try {
      expect(preferredLocales()).toEqual([])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('the reset hook is exported for tests', () => {
    expect(() => _resetPreferredLocalesWarning()).not.toThrow()
  })
})

describe('matchLocale: hostile whitespace stays linear', () => {
  it('trims outer ASCII space on both sides and nothing else', () => {
    expect(matchLocale([' \t\r\nde \t\r\n'], ['en', 'de'], 'en')).toBe('de')
    expect(matchLocale(['d e'], ['en', 'de'], 'en')).toBe('en')
  })

  it('a long inner run of spaces does not blow up the match', () => {
    // A trailing-space regular expression retries from every space of the run:
    // 200,000 spaces took seconds. The scan is one pass.
    const hostile = `${' '.repeat(200_000)}x${' '.repeat(200_000)}y`
    const start = performance.now()

    expect(matchLocale([hostile, 'de'], ['en', 'de', hostile], 'en')).toBe(hostile)
    expect(performance.now() - start).toBeLessThan(1000)
  })
})
