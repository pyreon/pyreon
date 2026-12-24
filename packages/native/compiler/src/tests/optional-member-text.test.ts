// A property declared `x?: T | null` keeps its `undefined` in the IR (a schema reading a typed value needs to know its
// nil may be an absent key), but it is ONE native `T?`: a decoded JSON `null` and a missing key are the same nil, so
// text cannot print the web's `undefined` for one and `null` for the other. It prints `null`, as it did before the
// parser kept the `undefined`. A plain `x?: T` prints `undefined`. A property written `T | null | undefined` holds either
// on purpose, and one native nil cannot say which, so its text is a compile error.

import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const spelling = (decl: string, read: string, target: 'swift' | 'kotlin'): string | undefined => {
  const src = `${decl}
export function show(p: P, n: number) { return \`t=\${${read}}\` }
`
  const line = (transform(src, { target }).code ?? '').split('\n').find((l) => l.includes('t='))
  return /pyreonOptionalText\([^,]+, "(\w*)"\)/.exec(line ?? '')?.[1]
}

describe('the absent spelling of an optional property in text', () => {
  for (const target of ['swift', 'kotlin'] as const) {
    it(`${target}: \`x?: T | null\` prints null (one native nil), \`x?: T\` prints undefined, \`T | null | undefined\` is an error`, () => {
      expect(spelling('export interface P { id: string; tag?: string | null }', 'p.tag', target)).toBe('null')
      expect(spelling('export interface P { id: string; tag?: string }', 'p.tag', target)).toBe('undefined')
      expect(() => spelling('export interface P { id: string; tag: string | null | undefined }', 'p.tag', target)).toThrow('`p.tag` (its type admits both `null` and `undefined`) is read as text')
      expect(spelling('export interface P { id: string; tag: string | null }', 'p.tag', target)).toBe('null')
    })
  }

  // An expression that makes its own nil prints the nil it makes, as the web does (`x ?? undefined` was typed
  // `T | null` and printed "null"; a ternary with a nil branch was untyped).
  for (const target of ['swift', 'kotlin'] as const) {
    it(`${target}: \`x ?? undefined\` and \`c ? x : undefined\` print undefined, \`c ? x : null\` prints null`, () => {
      const decl = 'export interface P { id: string; b: boolean; tag: string | null; t: string }'
      expect(spelling(decl, 'p.tag ?? undefined', target)).toBe('undefined')
      expect(spelling(decl, 'p.b ? p.t : undefined', target)).toBe('undefined')
      expect(spelling(decl, 'p.b ? p.t : null', target)).toBe('null')
    })
  }
})
