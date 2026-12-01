// `matchLocale` / `preferredLocales` on the web, and the tie that keeps the
// native ports (`native/swift/PyreonLocales.swift`,
// `native/kotlin/.../PyreonLocales.kt`) choosing the same locale:
//
//   1. the Swift and Kotlin test files share one case table, byte for byte;
//   2. every expected result in it is what the WEB `matchLocale` returns;
//   3. the likely-script table is the same in all three sources.
//
// The native suites assert their own port reproduces the table, so a rule
// changed on one platform fails one of the three suites.

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { _resetPreferredLocalesWarning } from '../internal'
import { matchLocale, normalizePreferredLocales, preferredLocales } from '../locale-match'

const ROOT = resolve(import.meta.dirname, '../..')
const read = (rel: string) => readFileSync(resolve(ROOT, rel), 'utf8')
const SWIFT_TESTS = read('native/tests/PyreonI18nTests.swift')
const KOTLIN_TESTS = read('native/tests/PyreonI18nTest.kt')

function block(source: string, tag: string): string {
  const start = source.indexOf(`// <${tag}>`)
  const end = source.indexOf(`// </${tag}>`)
  if (start < 0 || end < start) throw new Error(`missing <${tag}> block`)

  return source.slice(start, end)
}

const quoted = (line: string): string[] => [...line.matchAll(/"([^"]*)"/g)].map((m) => m[1]!)

const rows = (source: string, tag: string): string[][] =>
  block(source, tag)
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .map(quoted)
    .filter((strings) => strings.length > 0)

const list = (s: string): string[] => (s === '' ? [] : s.split(','))

const matchCases = rows(SWIFT_TESTS, 'locale-match-cases')
const normalizeCases = rows(SWIFT_TESTS, 'locale-normalize-cases')

describe('matchLocale — the shared case table', () => {
  it('the Swift and Kotlin suites share one table', () => {
    expect(matchCases.length).toBeGreaterThan(30)
    expect(rows(KOTLIN_TESTS, 'locale-match-cases')).toEqual(matchCases)
    expect(rows(KOTLIN_TESTS, 'locale-normalize-cases')).toEqual(normalizeCases)
  })

  it.each(matchCases.map((row) => [row[0]!, row[1]!, row[2]!, row[3]!] as const))(
    'requested [%s] in [%s] (default %s) → %s',
    (requested, supported, fallback, expected) => {
      expect(matchLocale(list(requested), list(supported), fallback)).toBe(expected)
    },
  )

  it.each(normalizeCases.map((row) => [row[0]!, row[1]!] as const))('normalizes %s → %s', (raw, expected) => {
    expect(normalizePreferredLocales(raw.split('|')).join(',')).toBe(expected)
  })

  it('the likely-script table is identical on all three platforms', () => {
    const table = (source: string) =>
      rows(source, 'likely-scripts')
        .filter((row) => row.length > 1)
        .map((row) => row.join(' '))
    const web = table(read('src/locale-match.ts').replace(/(\w+): /g, '"$1": ').replace(/'/g, '"'))
    expect(web).toEqual(['zh Hans TW Hant HK Hant MO Hant', 'sr Cyrl ME Latn', 'uz Latn AF Arab', 'az Latn IR Arab', 'pa Guru PK Arab'])
    expect(table(read('native/swift/PyreonLocales.swift'))).toEqual(web)
    expect(table(read('native/kotlin/com/pyreon/runtime/PyreonLocales.kt'))).toEqual(web)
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
    expect(matchLocale(['pt-AO'], supported, 'en')).toBe('pt-BR')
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
    for (const tag of ['en-us', 'zh-hant-tw', 'sr-latn-rs', 'es-419', 'ca-es-valencia', 'de-ch-1996', 'iw-il', 'pt-br']) {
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
