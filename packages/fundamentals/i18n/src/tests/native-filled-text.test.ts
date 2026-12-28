// iOS and Android fill a text as the web does: once, so a value that contains `{{other}}` stays as it is. The two native test
// files run one list of messages; this suite holds the list to what the web `t()` writes, and both copies to each other.

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createI18n } from '../create-i18n'

const NATIVE = resolve(import.meta.dirname, '../../native')
const read = (path: string): string => readFileSync(resolve(NATIVE, path), 'utf8')

function cases(file: string): [message: string, text: string][] {
  const source = read(`tests/${file}`)
  const block = source.slice(source.indexOf('// <filled-text-cases>'), source.indexOf('// </filled-text-cases>'))

  return [...block.matchAll(/\(("[^"]*"), ("[^"]*")\)/g)].map((m) => [JSON.parse(m[1]!) as string, JSON.parse(m[2]!) as string])
}

const SWIFT = cases('PyreonI18nTests.swift')
/** The values beside the list in both files. */
const VALUES = { a: '{{b}}', b: 'B', n: 5, flag: true, none: null, gone: undefined }

const filled = (message: string, values: Parameters<ReturnType<typeof createI18n>['t']>[1]): string =>
  createI18n({ locale: 'en', messages: { en: { m: message } } }).t('m', values)

describe('a filled native text', () => {
  it('the Swift and Kotlin test files share one list', () => {
    expect(SWIFT.length).toBeGreaterThan(14)
    expect(cases('PyreonI18nTest.kt')).toEqual(SWIFT)
  })

  it.each(SWIFT)('%j is %j on the web too', (message, text) => {
    expect(filled(message, VALUES)).toBe(text)
  })

  it('the texts outside the list', () => {
    for (const space of ['\u00A0', '\uFEFF', '\u3000', '\u2009', '\u000B', '\n']) expect(filled(`{{${space}b${space}}}`, VALUES)).toBe('B')
    expect(filled('{{\u0085b}}', VALUES)).toBe('{{\u0085b}}')
    for (const value of ['$1', '\\1', '\\', '👩‍👩‍👧 {{b}}']) expect(filled('👍 {{v}} é {{b}}', { v: value, b: 'B' })).toBe(`👍 ${value} é B`)
    const counted = createI18n({ locale: 'en', messages: { en: { items_zero: 'none', items_other: '{{count}} items' } } })
    expect([counted.t('items', { count: null }), counted.t('items', { count: undefined })]).toEqual(['none', '{{count}} items'])
  })

  it('both runtimes look for the same names, with every space that `trim` takes away', () => {
    const patternIn = (path: string): string => /["#](\\\{\\\{.*\\\}\\\})["#]/.exec(read(path))![1]!
    const pattern = patternIn('swift/PyreonI18n.swift')
    expect(patternIn('kotlin/com/pyreon/runtime/PyreonI18n.kt')).toBe(pattern)
    const isFound = new RegExp(`^${pattern}$`)
    const spaces = Array.from({ length: 0x10000 }, (_, code) => String.fromCharCode(code)).filter((c) => c !== '{' && c !== '}' && c.trim() === '')
    expect(spaces.filter((c) => !isFound.test(`{{${c}name${c}}}`))).toEqual([])
    expect(spaces).toHaveLength(25)
  })
})
