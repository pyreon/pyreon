// Coverage: module-resolve.ts — the config shapes `module-resolve-aliases.test.ts` (which compares with TypeScript
// over real files) does not write: JSONC the reader must tolerate or refuse, solution-style `references` entries that
// name nothing, `include` globs, an `extends` array and an `extends` cycle, an exact (star-less) `paths` key, and an
// absolute specifier. Read through an in-memory reader, so each shape is exactly the bytes below.
import { describe, expect, it } from 'vitest'
import { isAppImport, mayImportAppModule, parseJsonc, resolveModule, type ReadModule } from '../module-resolve'

const reader = (files: Record<string, string>): ReadModule => (p) => files[p]

describe('parseJsonc', () => {
  it('drops line and block comments and trailing commas, and keeps comment-like text inside strings', () => {
    expect(
      parseJsonc('{\n  // line\n  "a": "x // not a comment /* nor this */", /* block */\n  "b": "q\\"uote",\n  "c": [1, 2,],\n}'),
    ).toEqual({ a: 'x // not a comment /* nor this */', b: 'q"uote', c: [1, 2] })
  })

  it('an unterminated block comment ends the text', () => {
    expect(parseJsonc('{ "a": 1 } /* never closed')).toEqual({ a: 1 })
  })

  it('is undefined for invalid JSON, an array, or null', () => {
    expect(parseJsonc('{ "a": ')).toBeUndefined()
    expect(parseJsonc('[1, 2]')).toBeUndefined()
    expect(parseJsonc('null')).toBeUndefined()
  })
})

describe('resolveModule / isAppImport over config shapes', () => {
  it('an absolute specifier is never resolved as an app module', () => {
    expect(resolveModule('/app/src/App.tsx', '/app/src/Panel', reader({ '/app/src/Panel.tsx': '' }))).toBeUndefined()
  })

  it('an exact (star-less) `paths` key matches only itself', () => {
    const read = reader({
      '/app/tsconfig.json': '{ "compilerOptions": { "paths": { "shared": ["./src/shared/index.ts"] } } }',
      '/app/src/shared/index.ts': 'export const x = 1',
    })
    expect(resolveModule('/app/src/App.tsx', 'shared', read)?.path).toBe('/app/src/shared/index.ts')
    expect(resolveModule('/app/src/App.tsx', 'shared/deep', read)).toBeUndefined()
    expect(isAppImport('/app/src/App.tsx', 'shared/deep', read)).toBe(false)
  })

  it('an `extends` ARRAY: the later entry wins, and `paths` resolve against the config that declares them', () => {
    const read = reader({
      '/app/tsconfig.a.json': '{ "compilerOptions": { "paths": { "@a/*": ["./a/*"] } } }',
      '/app/tsconfig.b.json': '{ "compilerOptions": { "paths": { "@b/*": ["./b/*"] } } }',
      '/app/tsconfig.json': '{ "extends": ["./tsconfig.a.json", "./tsconfig.b.json", 7] }',
      '/app/b/Panel.tsx': '',
      '/app/a/Panel.tsx': '',
    })
    expect(resolveModule('/app/src/App.tsx', '@b/Panel', read)?.path).toBe('/app/b/Panel.tsx')
    // The earlier entry's `paths` are replaced by the later one's, as TypeScript does.
    expect(resolveModule('/app/src/App.tsx', '@a/Panel', read)).toBeUndefined()
  })

  it('an `extends` cycle stops at the depth bound instead of looping', () => {
    const read = reader({
      '/app/tsconfig.json': '{ "extends": "./tsconfig.loop.json", "compilerOptions": { "baseUrl": "." } }',
      '/app/tsconfig.loop.json': '{ "extends": "./tsconfig.json" }',
      '/app/src/Panel.tsx': '',
    })
    expect(resolveModule('/app/src/App.tsx', 'src/Panel', read)?.path).toBe('/app/src/Panel.tsx')
  })

  it('a config that does not parse declares no aliases', () => {
    const read = reader({ '/app/tsconfig.json': '{ "compilerOptions": ', '/app/src/Panel.tsx': '' })
    expect(resolveModule('/app/src/App.tsx', 'src/Panel', read)).toBeUndefined()
  })

  it('solution style: a reference without a string path or to nothing is skipped; `include` globs are read to their first wildcard', () => {
    const read = reader({
      '/app/tsconfig.json': JSON.stringify({
        files: [],
        references: [{ path: 3 }, null, { path: './tsconfig.missing.json' }, { path: './tsconfig.node.json' }, { path: './tsconfig.app.json' }],
      }),
      '/app/tsconfig.node.json': JSON.stringify({ include: ['vite.config.ts'], compilerOptions: { paths: { '@/*': ['./node/*'] } } }),
      '/app/tsconfig.app.json': JSON.stringify({ include: ['**/*.tsx', 5], compilerOptions: { paths: { '@/*': ['./src/*'] } } }),
      '/app/src/Panel.tsx': '',
    })
    expect(resolveModule('/app/src/App.tsx', '@/Panel', read)?.path).toBe('/app/src/Panel.tsx')
  })

  it('solution style: a referenced directory is read as its tsconfig.json, and a reference without `include` covers every file', () => {
    const read = reader({
      '/app/tsconfig.json': JSON.stringify({ files: [], references: [{ path: './web' }] }),
      '/app/web/tsconfig.json': JSON.stringify({ compilerOptions: { paths: { '~/*': ['./src/*'] } } }),
      '/app/web/src/Panel.tsx': '',
    })
    expect(resolveModule('/app/web/src/App.tsx', '~/Panel', read)?.path).toBe('/app/web/src/Panel.tsx')
    // Without `include` the reference covers a file outside its own directory too.
    expect(resolveModule('/app/src/App.tsx', '~/Panel', read)?.path).toBe('/app/web/src/Panel.tsx')
  })

  it('solution style with no reference covering the file: no aliases', () => {
    const read = reader({
      '/app/tsconfig.json': JSON.stringify({ files: [], references: [{ path: './tsconfig.node.json' }] }),
      '/app/tsconfig.node.json': JSON.stringify({ include: ['scripts'], compilerOptions: { paths: { '@/*': ['./src/*'] } } }),
      '/app/src/Panel.tsx': '',
    })
    expect(resolveModule('/app/src/App.tsx', '@/Panel', read)).toBeUndefined()
  })

  it('mayImportAppModule: a relative or alias spelling answers before any config is read; else the predicate decides', () => {
    let asked = 0
    const isApp = (spec: string) => (asked++, spec === 'pkg-app')
    expect(mayImportAppModule("import { a } from './a'", isApp)).toBe(true)
    expect(mayImportAppModule("import { a } from '#internal'", isApp)).toBe(true)
    expect(asked).toBe(0)
    expect(mayImportAppModule("import { a } from 'react'\nimport 'pkg-app'", isApp)).toBe(true)
    expect(mayImportAppModule("import { a } from 'react'", isApp)).toBe(false)
  })
})
