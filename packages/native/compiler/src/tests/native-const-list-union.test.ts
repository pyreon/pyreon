// `type Locale = (typeof LOCALES)[number]` over `const LOCALES = ['en', 'cs'] as const` is the same union as
// `'en' | 'cs'` and lowers to the same enum (#5017). Before, Swift referenced an undeclared `Locale_` with no warning.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createModuleIndex } from '../module-index'
import { isKotlincAvailable, isSwiftcAvailable, isSwiftUIAvailable, validateSwiftTypecheck } from '../validate'
import { transform, validateKotlin, validateKotlinFiles, validateSwiftFilesWithStubs } from './first-party-plugins'

const APP = (alias: string, list = "['en', 'cs'] as const") => `import { signal } from '@pyreon/reactivity'
import { Text, Button, Stack } from '@pyreon/primitives'
export const LOCALES = ${list}
${alias}
export function App() {
  const lang = signal<Locale>('en')
  return <Stack><Text>{lang()}</Text><Button onPress={() => lang.set('cs')}>cs</Button></Stack>
}`

const INDEXED = APP('type Locale = (typeof LOCALES)[number]')
const LITERAL = APP("type Locale = 'en' | 'cs'")

// The other spellings that keep a list's literal types, and the alias inside a wider union.
const SPELLINGS: readonly (readonly [name: string, src: string, literal: string])[] = [
  ['as const satisfies', APP('type Locale = (typeof LOCALES)[number]', "['en', 'cs'] as const satisfies readonly string[]"), LITERAL],
  ['Object.freeze', APP('type Locale = (typeof LOCALES)[number]', "Object.freeze(['en', 'cs'] as const)"), LITERAL],
  ['one branch of a union', APP("type Locale = (typeof LOCALES)[number] | 'de'"), APP("type Locale = 'en' | 'cs' | 'de'")],
]

describe('(typeof LIST)[number] over an as-const string list (#5017)', () => {
  for (const target of ['swift', 'kotlin'] as const) {
    it(`${target}: the same emit as the written-out union, with no warning`, () => {
      const r = transform(INDEXED, { target })
      expect(r.warnings).toEqual([])
      expect(r.code).toBe(transform(LITERAL, { target }).code)
    })
  }
  it.each(SPELLINGS)('%s: the same emit as the written-out union', (_name, src, literal) => {
    for (const target of ['swift', 'kotlin'] as const) {
      const r = transform(src, { target })
      expect(r.warnings, target).toEqual([])
      expect(r.code, target).toBe(transform(literal, { target }).code)
    }
  })
  it.runIf(isSwiftUIAvailable())('type-checks against the real SDK', () => {
    const r = validateSwiftTypecheck(transform(INDEXED, { target: 'swift' }).code ?? '')
    expect(r.ok, r.error).toBe(true)
  }, 180_000)
  it.runIf(isKotlincAvailable())('kotlinc compiles it', () => {
    const r = validateKotlin(transform(INDEXED, { target: 'kotlin' }).code ?? '')
    expect(r.ok, r.error).toBe(true)
  }, 180_000)
})

// The list, or the alias over it, in another file: the type is copied into this file, where the constant is not.
const FILES: Record<string, string> = {
  'langs.tsx': `import { Text } from '@pyreon/primitives'
export const LANGS = ['en', 'pt-BR'] as const satisfies readonly string[]
export type Lang = (typeof LANGS)[number]
export type Wider = (typeof LANGS)[number] | 'other'
export function Tag(props: { l: Lang }) { return <Text>{props.l}</Text> }
`,
  'index.tsx': `export { LANGS as ALL_LANGS } from './langs'
`,
  'Alias.tsx': `import { signal } from '@pyreon/reactivity'
import { Text } from '@pyreon/primitives'
import { LANGS } from './langs'
import { ALL_LANGS } from './index'
type Mine = (typeof LANGS)[number]
type Barrel = (typeof ALL_LANGS)[number]
export function Alias() { const a = signal<Mine>('pt-BR'); const b = signal<Barrel>('en'); return <Text>{a() + b()}</Text> }
`,
  'Type.tsx': `import { signal } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'
import { type Lang, type Wider, Tag } from './langs'
export function Typed() { const a = signal<Lang>('en'); const w = signal<Wider>('other'); return <Stack><Text>{a()}</Text><Text>{w()}</Text><Tag l="pt-BR" /></Stack> }
`,
}

describe('a constant list of another file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-const-list-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  for (const [name, src] of Object.entries(FILES)) writeFileSync(join(dir, name), src)
  const compiled = Object.keys(FILES).map((f) => join(dir, f))
  const emit = (target: 'swift' | 'kotlin') => {
    const moduleIndex = createModuleIndex({ compiledModules: compiled })

    return compiled.map((filename) => transform(readFileSync(filename, 'utf8'), { target, filename, moduleIndex, compiledModules: compiled }))
  }

  it('is the enum it names, declared once per alias, with no warning', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const out = emit(target)
      expect(out.flatMap((r) => r.warnings), target).toEqual([])
      const code = out.map((r) => r.code).join('\n')
      for (const alias of ['Lang', 'Wider', 'Mine', 'Barrel']) expect(code.match(new RegExp(`enum (class )?${alias}\\b`, 'g')), `${target} ${alias}`).toHaveLength(1)
    }
  })
  it.runIf(isSwiftcAvailable())('swiftc accepts the module', () => {
    const r = validateSwiftFilesWithStubs(emit('swift').map((x) => x.code))
    expect(r.ok, r.error).toBe(true)
  }, 180_000)
  it.runIf(isKotlincAvailable())('kotlinc accepts the module', () => {
    const r = validateKotlinFiles(emit('kotlin').map((x) => x.code))
    expect(r.ok, r.error).toBe(true)
  }, 180_000)
})
