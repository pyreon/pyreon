/**
 * The code generator behind `scripts/gen-locale-data.ts` (kept under `src/` so
 * the suite typechecks it). Renders the locale-matching data and the shared case table into the Swift
 * and Kotlin sources, from their one TypeScript source:
 *
 *   - `src/locale-data.ts` (CLDR tables) → the `<locale-data>` block of
 *     `native/swift/PyreonLocales.swift` and `native/kotlin/.../PyreonLocales.kt`;
 *   - `src/tests/locale-match-cases.ts` → the `<locale-match-cases>` and
 *     `<locale-normalize-cases>` blocks of both native test suites.
 *
 *   bun scripts/gen-locale-data.ts           # exit 1 when a block drifted
 *   bun scripts/gen-locale-data.ts --write   # rewrite the blocks
 *
 * `src/tests/locale-match.test.ts` runs the same check, so a hand edit to a
 * native table (or a TS change without regenerating) fails the suite.
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { EQUIVALENT_LANGUAGES, LANGUAGE_ALIASES, LIKELY_REGIONS, LIKELY_SCRIPTS, REGION_PARENTS } from '../locale-data'
import { LOCALE_MATCH_CASES, LOCALE_NORMALIZE_CASES } from './locale-match-cases'

/** The package root: every file path below is relative to it. */
export const ROOT = resolve(import.meta.dirname, '../..')

export const SWIFT_RUNTIME = 'native/swift/PyreonLocales.swift'
export const KOTLIN_RUNTIME = 'native/kotlin/com/pyreon/runtime/PyreonLocales.kt'
export const SWIFT_TESTS = 'native/tests/PyreonI18nTests.swift'
export const KOTLIN_TESTS = 'native/tests/PyreonI18nTest.kt'

const hex = (code: number, width: number): string => code.toString(16).toUpperCase().padStart(width, '0')

/** A Swift string literal: printable ASCII verbatim, everything else as `\u{…}`. */
function swiftString(value: string): string {
  let out = '"'
  for (const ch of value) {
    const code = ch.codePointAt(0)!
    if (ch === '"' || ch === '\\') out += `\\${ch}`
    else if (code >= 0x20 && code < 0x7f) out += ch
    else out += `\\u{${hex(code, 1)}}`
  }

  return `${out}"`
}

/** A Kotlin string literal: printable ASCII verbatim (`$` escaped), everything else as UTF-16 `\uXXXX`. */
function kotlinString(value: string): string {
  let out = '"'
  for (let i = 0; i < value.length; i++) {
    const ch = value[i]!
    const code = value.charCodeAt(i)
    if (ch === '"' || ch === '\\' || ch === '$') out += `\\${ch}`
    else if (code >= 0x20 && code < 0x7f) out += ch
    else out += `\\u${hex(code, 4)}`
  }

  return `${out}"`
}

const sorted = <V>(record: Readonly<Record<string, V>>): Array<[string, V]> =>
  Object.entries(record).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))

function swiftData(): string[] {
  const s = swiftString
  const dict = (record: Readonly<Record<string, string>>): string =>
    `[${sorted(record)
      .map(([k, v]) => `${s(k)}: ${s(v)}`)
      .join(', ')}]`

  return [
    `static let languageAliases: [String: String] = ${dict(LANGUAGE_ALIASES)}`,
    `static let equivalentLanguages: [String: String] = ${dict(EQUIVALENT_LANGUAGES)}`,
    'static let likelyScripts: [String: (String, [String: String])] = [',
    ...sorted(LIKELY_SCRIPTS).map(([lang, [script, byRegion]]) => `    ${s(lang)}: (${s(script)}, ${dict(byRegion)}),`),
    ']',
    `static let likelyRegions: [String: String] = ${dict(LIKELY_REGIONS)}`,
    'static let regionParents: [(String, String)] = [',
    ...REGION_PARENTS.map(([parent, children]) => `    (${s(parent)}, ${s(children)}),`),
    ']',
  ]
}

function kotlinData(): string[] {
  const s = kotlinString
  const map = (record: Readonly<Record<string, string>>): string =>
    `mapOf(${sorted(record)
      .map(([k, v]) => `${s(k)} to ${s(v)}`)
      .join(', ')})`

  return [
    `internal val languageAliases: Map<String, String> = ${map(LANGUAGE_ALIASES)}`,
    `internal val equivalentLanguages: Map<String, String> = ${map(EQUIVALENT_LANGUAGES)}`,
    'internal val likelyScripts: Map<String, Pair<String, Map<String, String>>> = mapOf(',
    ...sorted(LIKELY_SCRIPTS).map(([lang, [script, byRegion]]) => `    ${s(lang)} to (${s(script)} to ${map(byRegion)}),`),
    ')',
    `internal val likelyRegions: Map<String, String> = ${map(LIKELY_REGIONS)}`,
    'internal val regionParents: List<Pair<String, String>> = listOf(',
    ...REGION_PARENTS.map(([parent, children]) => `    ${s(parent)} to ${s(children)},`),
    ')',
  ]
}

function swiftCases(): { match: string[]; normalize: string[] } {
  const s = swiftString

  return {
    match: [
      'static let localeMatchCases: [(String, String, String, String)] = [',
      ...LOCALE_MATCH_CASES.map((row) => `    (${row.map(s).join(', ')}),`),
      ']',
    ],
    normalize: [
      'static let localeNormalizeCases: [(String, String)] = [',
      ...LOCALE_NORMALIZE_CASES.map((row) => `    (${row.map(s).join(', ')}),`),
      ']',
    ],
  }
}

function kotlinCases(): { match: string[]; normalize: string[] } {
  const s = kotlinString

  return {
    match: [
      'val localeMatchCases: List<LocaleCase> = listOf(',
      ...LOCALE_MATCH_CASES.map((row) => `    LocaleCase(${row.map(s).join(', ')}),`),
      ')',
    ],
    normalize: [
      'val localeNormalizeCases: List<Pair<String, String>> = listOf(',
      ...LOCALE_NORMALIZE_CASES.map((row) => `    Pair(${row.map(s).join(', ')}),`),
      ')',
    ],
  }
}

const GENERATED = 'Generated by scripts/gen-locale-data.ts from'

/** Each generated block: the file, its marker tag, the indentation, and its lines. */
export function generatedBlocks(): Array<{ file: string; tag: string; indent: string; lines: string[] }> {
  const swift = swiftCases()
  const kotlin = kotlinCases()
  const data = `// ${GENERATED} src/locale-data.ts (CLDR); do not edit.`
  const cases = `// ${GENERATED} src/tests/locale-match-cases.ts; do not edit.`

  return [
    { file: SWIFT_RUNTIME, tag: 'locale-data', indent: '    ', lines: [data, ...swiftData()] },
    { file: KOTLIN_RUNTIME, tag: 'locale-data', indent: '    ', lines: [data, ...kotlinData()] },
    { file: SWIFT_TESTS, tag: 'locale-match-cases', indent: '    ', lines: [cases, ...swift.match] },
    { file: SWIFT_TESTS, tag: 'locale-normalize-cases', indent: '    ', lines: [cases, ...swift.normalize] },
    { file: KOTLIN_TESTS, tag: 'locale-match-cases', indent: '', lines: [cases, ...kotlin.match] },
    { file: KOTLIN_TESTS, tag: 'locale-normalize-cases', indent: '', lines: [cases, ...kotlin.normalize] },
  ]
}

/** `source` with the `// <tag>` … `// </tag>` block's body replaced. Throws when the markers are missing. */
export function replaceBlock(source: string, tag: string, indent: string, lines: readonly string[]): string {
  const open = `${indent}// <${tag}>\n`
  const close = `${indent}// </${tag}>`
  const start = source.indexOf(open)
  const end = source.indexOf(close)
  if (start < 0 || end < start) throw new Error(`[Pyreon] gen-locale-data: missing the // <${tag}> block`)
  const body = lines.map((line) => `${indent}${line}`).join('\n')

  return `${source.slice(0, start + open.length)}${body}\n${source.slice(end)}`
}

/** Every file the generator owns, as it should read: `{ file → expected source }`. */
export function expectedSources(read: (file: string) => string = (file) => readFileSync(resolve(ROOT, file), 'utf8')): Map<string, string> {
  const out = new Map<string, string>()
  for (const block of generatedBlocks()) {
    const current = out.get(block.file) ?? read(block.file)
    out.set(block.file, replaceBlock(current, block.tag, block.indent, block.lines))
  }

  return out
}
