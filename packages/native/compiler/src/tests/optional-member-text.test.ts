// A property declared `x?: T | null` keeps its `undefined` in the IR (a schema reading a typed value needs to know its
// nil may be an absent key), but it is ONE native `T?`: a decoded JSON `null` and a missing key are the same nil, so
// text cannot print the web's `undefined` for one and `null` for the other. It prints `null`, as it did before the
// parser kept the `undefined`. A plain `x?: T` prints `undefined` and a written `T | null | undefined` value prints
// `undefined`, both as before.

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
    it(`${target}: \`x?: T | null\` prints null (one native nil), \`x?: T\` and \`T | null | undefined\` print undefined`, () => {
      expect(spelling('export interface P { id: string; tag?: string | null }', 'p.tag', target)).toBe('null')
      expect(spelling('export interface P { id: string; tag?: string }', 'p.tag', target)).toBe('undefined')
      expect(spelling('export interface P { id: string; tag: string | null | undefined }', 'p.tag', target)).toBe('undefined')
      expect(spelling('export interface P { id: string; tag: string | null }', 'p.tag', target)).toBe('null')
    })
  }
})
