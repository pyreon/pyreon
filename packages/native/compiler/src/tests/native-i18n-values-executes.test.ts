// The values of `i18n.t(key, { … })`, EXECUTED: the calls the compiler writes, compiled with the REAL `PyreonI18n` runtime of
// each target and run, give the text of the web `t()` for the same values.
//
// The runtime sees a value without its TypeScript type. So the compiler says what only the type tells: which nil is an
// `undefined` (the placeholder stays) and not a `null` (it reads "null"), and what the web writes as JSON.

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createI18n } from '../../../../fundamentals/i18n/src/create-i18n'
import { resolveJava } from '../../../runtime-kotlin/scripts/java-runtime'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { transform } from './first-party-plugins'

const I18N_NATIVE = resolve(import.meta.dirname, '../../../../fundamentals/i18n/native')
const SWIFT_RUNTIME = resolve(import.meta.dirname, '../../../runtime-swift/Sources/PyreonRuntime')
const KOTLIN_RUNTIME = resolve(import.meta.dirname, '../../../runtime-kotlin/src/main/kotlin/com/pyreon/runtime')
const JAVA = resolveJava() ?? 'java'
const AT = Date.UTC(2026, 0, 2, 3, 4, 5, 6)

/** A prop: its TypeScript type, and what it is in Swift and in Kotlin. */
interface Prop {
  type: string
  /** With a value, and without one (`absent`). */
  web: unknown
  absent?: null | undefined
  swift: [type: string, value: string]
  kotlin: [type: string, value: string]
}

const PROPS: Record<string, Prop> = {
  nick: { type: 'string | undefined', web: 'Ada', swift: ['String?', '"Ada"'], kotlin: ['String?', '"Ada"'] },
  last: { type: 'string | null', web: 'King', absent: null, swift: ['String?', '"King"'], kotlin: ['String?', '"King"'] },
  price: { type: 'number', web: 5, swift: ['Int', '5'], kotlin: ['Long', '5L'] },
  sum: { type: 'number | null', web: 7, absent: null, swift: ['Int?', '7'], kotlin: ['Long?', '7L'] },
  role: { type: 'Role', web: 'read-only', swift: ['Role', '.readOnly'], kotlin: ['Role_', 'Role_.readOnly'] },
  second: { type: 'Role | undefined', web: 'read-only', swift: ['Role?', '.readOnly'], kotlin: ['Role_?', 'Role_.readOnly'] },
  tags: { type: 'string[]', web: ['a', 'b"c'], swift: ['[String]', '["a", "b\\"c"]'], kotlin: ['List<String>', 'listOf("a", "b\\"c")'] },
  more: { type: 'string[] | undefined', web: ['a'], swift: ['[String]?', '["a"]'], kotlin: ['List<String>?', 'listOf("a")'] },
  team: { type: 'Team', web: { name: 'A', size: 2 }, swift: ['Team', 'Team(name: "A", size: 2)'], kotlin: ['Team', 'Team("A", 2L)'] },
  rival: { type: 'Team | null', web: { name: 'B', size: 3 }, absent: null, swift: ['Team?', 'Team(name: "B", size: 3)'], kotlin: ['Team?', 'Team("B", 3L)'] },
  points: { type: 'Record<string, number>', web: { z: 1, a: 2 }, swift: ['PyreonMap<String, Int>', '["z": 1, "a": 2]'], kotlin: ['Map<String, Long>', 'mapOf("z" to 1L, "a" to 2L)'] },
  born: { type: 'Date', web: new Date(AT), swift: ['Double', `${AT}`], kotlin: ['Double', `${AT}.0`] },
  name: { type: 'string', web: 'Bo', swift: ['String', '"Bo"'], kotlin: ['String', '"Bo"'] },
  left: { type: 'Date | undefined', web: new Date(AT), swift: ['Double?', `${AT}`], kotlin: ['Double?', `${AT}.0`] },
}

const NAMES = Object.keys(PROPS)

type Values = Record<string, unknown>

/** Values that are a union in one branch and a string in another, and the same on the web. */
const MIXED: [source: string, web: (p: Values) => unknown][] = [
  ["props.flag ? props.role : 'none'", (p) => (p.flag ? p.role : 'none')],
  ["props.second ?? 'none'", (p) => p.second ?? 'none'],
  ["props.flag ? (props.on ? props.role : 'x') : 'y'", (p) => (p.flag ? (p.on ? p.role : 'x') : 'y')],
  ["props.on ? 'y' : (props.flag ? props.role : 'x')", (p) => (p.on ? 'y' : p.flag ? p.role : 'x')],
  ["props.flag ? (props.on ? props.role : 'x') : undefined", (p) => (p.flag ? (p.on ? p.role : 'x') : undefined)],
  ["props.flag ? props.second : 'none'", (p) => (p.flag ? p.second : 'none')],
  ["props.on ? 'none' : props.second", (p) => (p.on ? 'none' : p.second)],
  ["props.flag ? 'you' : props.nick", (p) => (p.flag ? 'you' : p.nick)],
  ["props.second ?? props.name", (p) => p.second ?? p.name],
  ["props.second ?? (props.on ? props.role : 'x')", (p) => p.second ?? (p.on ? p.role : 'x')],
  ["props.flag ? props.role : undefined", (p) => (p.flag ? p.role : undefined)],
]

const SRC = `
import { createI18n } from '@pyreon/i18n/core'
import { Stack, Text } from '@pyreon/primitives'

type Role = 'admin' | 'read-only'
interface Team { name: string; size: number }
interface Props { flag: boolean; on: boolean; ${NAMES.map((n) => `${n}: ${PROPS[n]!.type}`).join('; ')} }

export function Greeting(props: Props) {
  const i18n = createI18n({ locale: 'en', messages: { en: { m: 'say {{ v }}' } } })

  return (
    <Stack>
${NAMES.map((n) => `      <Text>{i18n.t('m', { v: props.${n} })}</Text>`).join('\n')}
${MIXED.map(([value]) => `      <Text>{i18n.t('m', { v: ${value} })}</Text>`).join('\n')}
      <Text>{i18n.t('m', { v: [] })}</Text>
      <Text>{i18n.t('m', { v: { a: 1, b: 'x' } })}</Text>
      <Text>{i18n.t('m', { v: undefined })}</Text>
      <Text>{i18n.t('m', { v: null })}</Text>
    </Stack>
  )
}
`

/** The types the emit declares (but for `Props`: the values are locals here), and its calls, in the order of the source. */
function emitted(target: 'swift' | 'kotlin'): { types: string; calls: string[] } {
  const { code, warnings } = transform(SRC, { target })
  expect(warnings, target).toEqual([])
  const page = code.search(target === 'swift' ? /^(?:public )?struct Greeting: View/m : /^@Composable/m)
  const calls = [...code.matchAll(/pyreonOptionalText\((i18n\.t\(.*\)), ""\)/g)].map((m) => m[1]!)
  expect(calls).toHaveLength(NAMES.length + MIXED.length + 4)

  const types = code
    .slice(0, page)
    .replaceAll(/^(?:package|import) .*$/gm, '')
    .replace(target === 'swift' ? /^struct Props: Codable \{[^}]*\}$/m : /^@Serializable\ndata class Props\(.*\)$/m, '')
  expect(types).not.toContain('Props')

  return { types, calls }
}

/** Every call runs once in each: with all values or without those that can be absent, and with both conditions. */
const ROUNDS = [
  { isAbsent: false, flag: true, on: true },
  { isAbsent: true, flag: false, on: false },
  { isAbsent: true, flag: true, on: false },
  { isAbsent: false, flag: true, on: false },
  { isAbsent: false, flag: false, on: false },
]

const isOptional = (p: Prop): boolean => p.swift[0].endsWith('?')

/** The texts of every call on the web: of the props, of the mixed values and of the literals. */
function webTexts({ isAbsent, flag, on }: (typeof ROUNDS)[number]): { props: string[]; mixed: string[]; literals: string[] } {
  const { t } = createI18n({ locale: 'en', messages: { en: { m: 'say {{ v }}' } } })
  const props: Values = Object.fromEntries(NAMES.map((n) => [n, isAbsent && isOptional(PROPS[n]!) ? PROPS[n]!.absent : PROPS[n]!.web]))
  const texts = (values: unknown[]): string[] => values.map((v) => t('m', { v: v as string }).slice('say '.length))

  return {
    props: texts(NAMES.map((n) => props[n])),
    mixed: texts(MIXED.map(([, web]) => web({ ...props, flag, on }))),
    literals: texts([[], { a: 1, b: 'x' }, undefined, null]),
  }
}

const ALL_TEXTS = (): string[] => ROUNDS.map(webTexts).flatMap(({ props, mixed, literals }) => [...props, ...mixed, ...literals].map((text) => `say ${text}`))

/** The calls in every round, with the props as locals. */
const rounds = (calls: readonly string[], target: 'swift' | 'kotlin', round: (body: string) => string): string =>
  ROUNDS.map(({ isAbsent, flag, on }) => {
    const [declare, nil] = target === 'swift' ? ['let', 'nil'] : ['val', 'null']
    const locals = NAMES.map((n) => {
      const [type, value] = PROPS[n]![target]

      return `${declare} ${n}: ${type} = ${isAbsent && isOptional(PROPS[n]!) ? nil : value}`
    })

    return round([`${declare} flag = ${flag}`, `${declare} on = ${on}`, ...locals, ...calls.map((call) => `${target === 'swift' ? 'print' : 'println'}(${call})`)].join('\n  '))
  }).join('\n')

let dir: string

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'pyreon-i18n-values-'))
})

afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

const write = (name: string, source: string): string => {
  writeFileSync(join(dir, name), source)

  return join(dir, name)
}

describe('the values of t()', () => {
  it('what the web writes, for reference', () => {
    const iso = '"2026-01-02T03:04:05.006Z"'
    const literals = ['[]', '{"a":1,"b":"x"}', '{{ v }}', 'null']
    expect(webTexts(ROUNDS[0]!)).toEqual({
      props: ['Ada', 'King', '5', '7', 'read-only', 'read-only', '["a","b\\"c"]', '["a"]', '{"name":"A","size":2}', '{"name":"B","size":3}', '{"z":1,"a":2}', iso, 'Bo', iso],
      mixed: ['read-only', 'read-only', 'read-only', 'y', 'read-only', 'read-only', 'none', 'you', 'read-only', 'read-only', 'read-only'],
      literals,
    })
    expect(webTexts(ROUNDS[1]!)).toEqual({
      props: ['{{ v }}', 'null', '5', 'null', 'read-only', '{{ v }}', '["a","b\\"c"]', '{{ v }}', '{"name":"A","size":2}', 'null', '{"z":1,"a":2}', iso, 'Bo', '{{ v }}'],
      mixed: ['none', 'none', 'y', 'x', '{{ v }}', 'none', '{{ v }}', '{{ v }}', 'Bo', 'x', '{{ v }}'],
      literals,
    })
  })

  it('the calls the compiler writes', () => {
    expect(emitted('swift').calls).toMatchInlineSnapshot(`
      [
        "i18n.t("m", ["v": nick], undefined: ["v"])",
        "i18n.t("m", ["v": last])",
        "i18n.t("m", ["v": price])",
        "i18n.t("m", ["v": sum])",
        "i18n.t("m", ["v": role.rawValue])",
        "i18n.t("m", ["v": second?.rawValue], undefined: ["v"])",
        "i18n.t("m", ["v": PyreonJSON.stringify(tags)])",
        "i18n.t("m", ["v": more.map { PyreonJSON.stringify($0) }], undefined: ["v"])",
        "i18n.t("m", ["v": PyreonJSON.stringify(team)])",
        "i18n.t("m", ["v": rival.map { PyreonJSON.stringify($0) }])",
        "i18n.t("m", ["v": PyreonJSON.stringify(points)])",
        "i18n.t("m", ["v": PyreonJSON.stringify(pyreonDateISO(born))])",
        "i18n.t("m", ["v": name])",
        "i18n.t("m", ["v": left.map { PyreonJSON.stringify(pyreonDateISO($0)) }], undefined: ["v"])",
        "i18n.t("m", ["v": flag ? role.rawValue : "none"])",
        "i18n.t("m", ["v": (second?.rawValue ?? "none")])",
        "i18n.t("m", ["v": flag ? (on ? role.rawValue : "x") : "y"])",
        "i18n.t("m", ["v": on ? "y" : (flag ? role.rawValue : "x")])",
        "i18n.t("m", ["v": flag ? (on ? role.rawValue : "x") : nil], undefined: ["v"])",
        "i18n.t("m", ["v": flag ? second?.rawValue : "none"], undefined: ["v"])",
        "i18n.t("m", ["v": on ? "none" : second?.rawValue], undefined: ["v"])",
        "i18n.t("m", ["v": flag ? "you" : nick], undefined: ["v"])",
        "i18n.t("m", ["v": (second?.rawValue ?? name)])",
        "i18n.t("m", ["v": (second?.rawValue ?? (on ? role.rawValue : "x"))])",
        "i18n.t("m", ["v": (flag ? role : nil)?.rawValue], undefined: ["v"])",
        "i18n.t("m", ["v": "[]"])",
        "i18n.t("m", ["v": PyreonJSON.stringify(__Obj0(a: 1, b: "x"))])",
        "i18n.t("m", ["v": nil], undefined: ["v"])",
        "i18n.t("m", ["v": nil])",
      ]
    `)
    expect(emitted('kotlin').calls).toMatchInlineSnapshot(`
      [
        "i18n.t("m", mapOf("v" to nick), undefined = setOf("v"))",
        "i18n.t("m", mapOf("v" to last))",
        "i18n.t("m", mapOf("v" to price))",
        "i18n.t("m", mapOf("v" to sum))",
        "i18n.t("m", mapOf("v" to role.rawValue))",
        "i18n.t("m", mapOf("v" to second?.rawValue), undefined = setOf("v"))",
        "i18n.t("m", mapOf("v" to PyreonJson.stringify(tags)))",
        "i18n.t("m", mapOf("v" to more?.let { PyreonJson.stringify(it) }), undefined = setOf("v"))",
        "i18n.t("m", mapOf("v" to PyreonJson.stringify(team)))",
        "i18n.t("m", mapOf("v" to rival?.let { PyreonJson.stringify(it) }))",
        "i18n.t("m", mapOf("v" to PyreonJson.stringify(points)))",
        "i18n.t("m", mapOf("v" to PyreonJson.stringify(pyreonDateISO(born))))",
        "i18n.t("m", mapOf("v" to name))",
        "i18n.t("m", mapOf("v" to left?.let { PyreonJson.stringify(pyreonDateISO(it)) }), undefined = setOf("v"))",
        "i18n.t("m", mapOf("v" to if (flag) role.rawValue else "none"))",
        "i18n.t("m", mapOf("v" to (second?.rawValue ?: "none")))",
        "i18n.t("m", mapOf("v" to if (flag) (if (on) role.rawValue else "x") else "y"))",
        "i18n.t("m", mapOf("v" to if (on) "y" else (if (flag) role.rawValue else "x")))",
        "i18n.t("m", mapOf("v" to if (flag) (if (on) role.rawValue else "x") else null), undefined = setOf("v"))",
        "i18n.t("m", mapOf("v" to if (flag) second?.rawValue else "none"), undefined = setOf("v"))",
        "i18n.t("m", mapOf("v" to if (on) "none" else second?.rawValue), undefined = setOf("v"))",
        "i18n.t("m", mapOf("v" to if (flag) "you" else nick), undefined = setOf("v"))",
        "i18n.t("m", mapOf("v" to (second?.rawValue ?: name)))",
        "i18n.t("m", mapOf("v" to (second?.rawValue ?: (if (on) role.rawValue else "x"))))",
        "i18n.t("m", mapOf("v" to (if (flag) role else null)?.rawValue), undefined = setOf("v"))",
        "i18n.t("m", mapOf("v" to "[]"))",
        "i18n.t("m", mapOf("v" to PyreonJson.stringify(__Obj0(a = 1L, b = "x"))))",
        "i18n.t("m", mapOf("v" to null), undefined = setOf("v"))",
        "i18n.t("m", mapOf("v" to null))",
      ]
    `)
  })

  it('no values are an empty dictionary', () => {
    const none = SRC.replace("i18n.t('m', { v: null })", "i18n.t('m', {})")
    expect(transform(none, { target: 'swift' }).code).toContain('i18n.t("m", [:])')
    expect(transform(none, { target: 'kotlin' }).code).toContain('i18n.t("m", mapOf())')
  })

  it('a value that can be `null` and `undefined` is named: natively there is one nil', () => {
    const both = SRC.replace("nick: string | undefined", "nick: string | undefined | null")
    for (const target of ['swift', 'kotlin'] as const) expect(() => transform(both, { target })).toThrow(/admits both `null` and `undefined`/)
  })

  it.runIf(isSwiftcAvailable())(
    'Swift (macOS): the same texts',
    () => {
      const { types, calls } = emitted('swift')
      const app = write('App.swift', `import Foundation\n${types}`)
      const main = write('main.swift', `import Foundation\nlet i18n = PyreonI18n(locale: "en", messages: ["en": ["m": "say {{ v }}"]])\n${rounds(calls, 'swift', (body) => `do {\n  ${body}\n}`)}\n`)
      // One module here, so the runtime is not imported.
      const i18n = write('PyreonI18n.swift', readFileSync(join(I18N_NATIVE, 'swift/PyreonI18n.swift'), 'utf8').replace('import PyreonRuntime\n', ''))
      const runtime = ['PyreonJSON', 'PyreonNumber', 'PyreonDate', 'PyreonCollections'].map((name) => join(SWIFT_RUNTIME, `${name}.swift`))
      const exe = join(dir, 'run')
      execFileSync('swiftc', [main, app, i18n, ...runtime, '-o', exe], { stdio: 'pipe' })
      expect(execFileSync(exe, { encoding: 'utf8' }).trim().split('\n')).toEqual(ALL_TEXTS())
    },
    600_000,
  )

  it.runIf(isKotlincAvailable())(
    'Kotlin (JVM): the same texts',
    () => {
      const { types, calls } = emitted('kotlin')
      const app = write('App.kt', `package com.pyreon.runtime\n${types}`)
      // The serializer needs a compiler plugin, and its bytes have a test of their own (native-json-stringify-parity).
      const json = write(
        'Json.kt',
        [
          'package com.pyreon.runtime',
          '@Target(AnnotationTarget.CLASS) annotation class Serializable',
          '@Target(AnnotationTarget.PROPERTY, AnnotationTarget.CLASS) annotation class SerialName(val value: String)',
          '@Target(AnnotationTarget.PROPERTY) annotation class JsonNames(vararg val names: String)',
          'object PyreonJson {',
          '  fun stringify(value: Any?): String = when (value) {',
          '    null -> "null"',
          '    is Number -> value.toString()',
          '    is String -> "\\"" + value.replace("\\"", "\\\\\\"") + "\\""',
          '    is List<*> -> value.joinToString(",", "[", "]") { stringify(it) }',
          '    is Map<*, *> -> value.entries.joinToString(",", "{", "}") { stringify(it.key) + ":" + stringify(it.value) }',
          '    is Team -> "{\\"name\\":" + stringify(value.name) + ",\\"size\\":" + value.size + "}"',
          '    else -> value.javaClass.getMethod("getA").invoke(value).let { a -> "{\\"a\\":$a,\\"b\\":" + stringify(value.javaClass.getMethod("getB").invoke(value)) + "}" }',
          '  }',
          '}',
        ].join('\n'),
      )
      const state = write('State.kt', 'package androidx.compose.runtime\ninterface MutableState<T> { var value: T }\nfun <T> mutableStateOf(initial: T): MutableState<T> = object : MutableState<T> { override var value: T = initial }\n')
      const main = write('Main.kt', `package com.pyreon.runtime\nval i18n = PyreonI18n("en", mapOf("en" to mapOf("m" to "say {{ v }}")))\nfun main() {\n${rounds(calls, 'kotlin', (b) => `run {\n  ${b}\n}`)}\n}\n`)
      const runtime = [join(I18N_NATIVE, 'kotlin/com/pyreon/runtime/PyreonI18n.kt'), ...['PyreonNumber', 'PyreonDate'].map((name) => join(KOTLIN_RUNTIME, `${name}.kt`))]
      const jar = join(dir, 'run.jar')
      execFileSync('kotlinc', [app, json, state, main, ...runtime, '-include-runtime', '-d', jar], { stdio: 'pipe' })
      expect(execFileSync(JAVA, ['-cp', jar, 'com.pyreon.runtime.MainKt'], { encoding: 'utf8' }).trim().split('\n')).toEqual(ALL_TEXTS())
    },
    600_000,
  )
})
