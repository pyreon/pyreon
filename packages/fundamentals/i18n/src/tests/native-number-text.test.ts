// A number in a translated text reads the same on iOS and Android as on the web: `5`, not `5.0`. The two native test
// files run one list of numbers and texts; this suite holds the list to what the web `t()` writes, and both copies to
// each other. (`pyreonNumberString` itself is held to JavaScript by `native-number-format-parity.test.ts`.)

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createI18n } from '../create-i18n'

function cases(file: string): [number: string, text: string][] {
  const source = readFileSync(resolve(import.meta.dirname, '../../native/tests', file), 'utf8')
  const block = source.slice(source.indexOf('// <number-text-cases>'), source.indexOf('// </number-text-cases>'))
  return [...block.matchAll(/\((-?[\d.e-]+), "([^"]+)"\)/g)].map((m) => [m[1]!, m[2]!])
}

const SWIFT = cases('PyreonI18nTests.swift')

describe('a number in a native text', () => {
  it('the Swift and Kotlin test files share one list', () => {
    expect(SWIFT.length).toBeGreaterThan(12)
    expect(cases('PyreonI18nTest.kt')).toEqual(SWIFT)
  })

  it('every text in the list is what the web writes', () => {
    const i18n = createI18n({ locale: 'en', messages: { en: { value: '{{v}}', counted: '{{count}}' } } })
    for (const [number, text] of SWIFT) {
      expect(i18n.t('value', { v: Number(number) }), number).toBe(text)
      expect(i18n.t('counted', { count: Number(number) }), number).toBe(text)
    }
  })

  it('the texts outside the list, for the values without a literal', () => {
    const i18n = createI18n({ locale: 'en', messages: { en: { value: '{{v}}' } } })
    expect([Number.NaN, Infinity, -Infinity, true, '5.0'].map((v) => i18n.t('value', { v }))).toEqual(['NaN', 'Infinity', '-Infinity', 'true', '5.0'])
  })
})
