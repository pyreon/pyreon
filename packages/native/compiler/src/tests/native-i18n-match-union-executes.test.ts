// `matchLocale` over a string union, EXECUTED: the compiler's emit, compiled with the REAL `PyreonLocales` runtime of
// each target and run, gives the same string as the web `matchLocale` for the same input.
//
// A string-literal union is an enum natively (`enum Lang: String` / `enum class Lang`), while the runtime takes and
// returns Strings, as the web does. The emit reads a union-typed argument as its ORIGINAL member strings
// (`EmitContext.asString`, `enum-raw-string.ts`): written as literals when the strings are known at compile time,
// else read off the enum at run time. That read must not be Kotlin's `.name`: a member Kotlin cannot name keeps a
// mangled entry (`'pt-br.v2'` is the entry `ptBr_v2`), and after the entry renames of #4989 no hyphenated member's
// `.name` is its string either. So this union holds a hyphenated member, a script subtag and a mangled one, and a
// helper that takes the union list as a PARAMETER forces the run-time read. A typecheck cannot see any of that: a
// wrong string compiles fine and picks the wrong locale (Android returned `en` for `pt-br.v2` where the web and iOS
// returned `pt-br.v2`).

import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { matchLocale } from '../../../../fundamentals/i18n/src/locale-match'
import { resolveJava } from '../../../runtime-kotlin/scripts/java-runtime'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { transform } from './first-party-plugins'

const I18N_NATIVE = resolve(import.meta.dirname, '../../../../fundamentals/i18n/native')
const JAVA = resolveJava() ?? 'java'

type Lang = 'en' | 'pt-BR' | 'zh-Hant' | 'pt-br.v2'
const LANGS: Lang[] = ['en', 'pt-BR', 'zh-Hant', 'pt-br.v2']

const SRC = `
import { matchLocale } from '@pyreon/i18n'

type Lang = 'en' | 'pt-BR' | 'zh-Hant' | 'pt-br.v2'
const LANGS: Lang[] = ['en', 'pt-BR', 'zh-Hant', 'pt-br.v2']
const AS_CONST = ['en', 'pt-BR', 'zh-Hant', 'pt-br.v2'] as const
const MANGLED: Lang = 'pt-br.v2'

export function pickUnion(tags: string[]): string { return matchLocale(tags, LANGS, 'en') }
export function pickInline(tags: string[]): string { return matchLocale(tags, ['en', 'pt-BR', 'zh-Hant', 'pt-br.v2'], 'en') }
export function pickAsConst(tags: string[]): string { return matchLocale(tags, AS_CONST, 'en') }
export function pickFrom(tags: string[], langs: Lang[], fallback: Lang): string { return matchLocale(tags, langs, fallback) }
export function pickRuntime(tags: string[]): string { return pickFrom(tags, LANGS, MANGLED) }
export function label(tags: string[]): string { return 'lang: ' + matchLocale(tags, LANGS, 'en') }
export function sentence(tags: string[]): string { return \`now \${matchLocale(tags, LANGS, 'en')}\` }
`

/** Each emitted function, and what the web gives for it. */
const FUNCTIONS: Array<[string, (tags: string[]) => string]> = [
  ['pickUnion', (tags) => matchLocale(tags, LANGS, 'en')],
  ['pickInline', (tags) => matchLocale(tags, LANGS, 'en')],
  ['pickAsConst', (tags) => matchLocale(tags, LANGS, 'en')],
  ['pickRuntime', (tags) => matchLocale(tags, LANGS, 'pt-br.v2')],
  ['label', (tags) => `lang: ${matchLocale(tags, LANGS, 'en')}`],
  ['sentence', (tags) => `now ${matchLocale(tags, LANGS, 'en')}`],
]

const INPUTS = ['pt-BR', 'pt-PT', 'zh-TW', 'pt-br.v2', 'PT-BR.V2', 'de']

/** One line per (function, input): `name input -> result`, the web's side. */
function webLines(): string[] {
  return FUNCTIONS.flatMap(([name, web]) => INPUTS.map((input) => `${name} ${input} -> ${web([input])}`))
}

function javaOk(): boolean {
  try {
    execFileSync(JAVA, ['-version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

describe('matchLocale over a string union: the emit reads the union as its strings', () => {
  it('the web side, for reference: each member string matches itself and its region / script neighbours', () => {
    expect(webLines().filter((l) => l.startsWith('pickUnion '))).toEqual([
      'pickUnion pt-BR -> pt-BR',
      'pickUnion pt-PT -> pt-BR',
      'pickUnion zh-TW -> zh-Hant',
      'pickUnion pt-br.v2 -> pt-br.v2',
      'pickUnion PT-BR.V2 -> pt-br.v2',
      'pickUnion de -> en',
    ])
  })

  it('a list known at compile time is written as its member strings, on both targets, with no warning', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const r = transform(SRC, { target })
      expect(r.warnings, target).toEqual([])
      const list = target === 'swift' ? '["en", "pt-BR", "zh-Hant", "pt-br.v2"]' : 'listOf("en", "pt-BR", "zh-Hant", "pt-br.v2")'
      // `pickUnion` reads the `Lang[]` const: its strings, not the enum list `LANGS` is natively.
      const head = target === 'swift' ? 'func pickUnion(_ tags: [String]) -> String { ' : 'fun pickUnion(tags: List<String>): String = '
      expect(r.code, target).toContain(`${head}PyreonLocales.match(tags, ${list}, "en")`)
    }
  })

  it('a list only known at run time is read off the enum: Swift rawValue, Kotlin a when over the members (never .name)', () => {
    const swift = transform(SRC, { target: 'swift' }).code
    expect(swift).toContain('PyreonLocales.match(tags, langs.map { $0.rawValue }, fallback.rawValue)')
    const kotlin = transform(SRC, { target: 'kotlin' }).code
    expect(kotlin).toContain('Lang.ptBr_v2 -> "pt-br.v2"')
    expect(kotlin).not.toMatch(/\.name\b/)
  })
})

describe('EXECUTED against the real PyreonLocales runtime: the same string as the web', () => {
  it.runIf(isKotlincAvailable() && javaOk())(
    'Kotlin (JVM)',
    () => {
      const dir = mkdtempSync(join(tmpdir(), 'pyreon-i18n-union-kt-'))
      const app = join(dir, 'App.kt')
      const main = join(dir, 'Main.kt')
      const stub = join(dir, 'LocaleList.kt')
      const jar = join(dir, 'run.jar')
      writeFileSync(app, `package com.pyreon.runtime\n\n${transform(SRC, { target: 'kotlin' }).code}\n`)
      // `android.os.LocaleList`, exactly what `PyreonLocales.kt` touches; never called here (the requested list is given).
      writeFileSync(
        stub,
        'package android.os\nclass LocaleList {\n  fun toLanguageTags(): String = ""\n  companion object {\n    @JvmStatic\n    fun getDefault(): LocaleList = LocaleList()\n  }\n}\n',
      )
      const calls = FUNCTIONS.flatMap(([name]) => INPUTS.map((input) => `  println("${name} ${input} -> " + ${name}(listOf("${input}")))`))
      writeFileSync(main, `package com.pyreon.runtime\n\nfun main() {\n${calls.join('\n')}\n}\n`)
      const runtime = join(I18N_NATIVE, 'kotlin/com/pyreon/runtime/PyreonLocales.kt')
      execFileSync('kotlinc', [app, main, stub, runtime, '-include-runtime', '-d', jar], { stdio: 'pipe' })
      const out = execFileSync(JAVA, ['-cp', jar, 'com.pyreon.runtime.MainKt'], { encoding: 'utf8' }).trim().split('\n')
      expect(out).toEqual(webLines())
    },
    600_000,
  )

  it.runIf(isSwiftcAvailable())(
    'Swift (macOS)',
    () => {
      const dir = mkdtempSync(join(tmpdir(), 'pyreon-i18n-union-swift-'))
      const app = join(dir, 'App.swift')
      const main = join(dir, 'main.swift')
      const exe = join(dir, 'run')
      writeFileSync(app, `import Foundation\n\n${transform(SRC, { target: 'swift' }).code}\n`)
      const calls = FUNCTIONS.flatMap(([name]) => INPUTS.map((input) => `print("${name} ${input} -> " + ${name}(["${input}"]))`))
      writeFileSync(main, `${calls.join('\n')}\n`)
      const runtime = join(I18N_NATIVE, 'swift/PyreonLocales.swift')
      execFileSync('swiftc', [main, app, runtime, '-o', exe], { stdio: 'pipe' })
      const out = execFileSync(exe, { encoding: 'utf8' }).trim().split('\n')
      expect(out).toEqual(webLines())
    },
    600_000,
  )
})
