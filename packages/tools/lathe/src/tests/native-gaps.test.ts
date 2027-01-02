/**
 * An operation that carries something native code has no type for costs only itself: it is left out of the native
 * file, with the models only it needs, and named with the place. Everything else in the file stays.
 *
 * Lathe decides that before anything is written (`emit/native-gaps.ts`), so it is a prediction, and the second half of
 * this file holds it to the compilers: what Lathe keeps, `swiftc` and `kotlinc` build, and what it leaves out, they
 * do not build when the rule is switched off.
 */
import { resolveConfig } from '../core/config'
import { generate } from '../core/generate'
import type { OperationReach } from '../core/ir'
import { SHAPES, specOf, VALIDATORS } from './fixtures/native-shapes'
import { hasSwiftc, kotlinCompileReal, kotlinRun, kotlinxSerialization } from './helpers/native-toolchain'
import { transform, validateSwiftFilesWithStubs } from './native-plugins'

const rule = vi.hoisted(() => ({ on: true }))
vi.mock('../emit/native-gaps', async (original) => {
  const actual = await original<typeof import('../emit/native-gaps')>()

  return { ...actual, nativeGaps: (...args: Parameters<typeof actual.nativeGaps>) => (rule.on ? actual.nativeGaps(...args) : undefined) }
})

type Validator = (typeof VALIDATORS)[number]
type Target = 'swift' | 'kotlin'

const NAMES = Object.keys(SHAPES)
const MISSING = NAMES.filter((n) => SHAPES[n]?.gaps !== undefined)

/** The native file of each shape, by the shape's name. */
function filesOf(names: readonly string[], validator: Validator, on = true): { files: Map<string, string>; reach: Map<string, OperationReach> } {
  rule.on = on
  try {
    const out = generate(specOf(names), resolveConfig({ input: 'x', target: 'multiplatform', validator }))
    const files = new Map<string, string>()
    for (const name of names) {
      const file = out.files.find((f) => f.path === `${name.toLowerCase()}.native.tsx`)
      if (file !== undefined) files.set(name, file.contents)
    }

    return { files, reach: out.reach }
  } finally {
    rule.on = true
  }
}

describe.each(VALIDATORS)('what Lathe says, with %s', (validator) => {
  const { files, reach } = filesOf(NAMES, validator)

  it.each(NAMES)('%s', (name) => {
    const gaps = SHAPES[name]?.gaps
    const file = files.get(name) as string
    expect(reach.get(name)?.reach).toBe(gaps === undefined ? 'web+native' : 'web-only')
    expect(reach.get(name)?.noNativeType).toEqual(gaps)
    // The operation beside it is there in any case.
    expect(reach.get(`${name}Beside`)).toEqual({ reach: 'web+native' })
    expect(file).toContain(`export const ${name}Beside = `)

    if (gaps === undefined) {
      expect(file).toContain(`export const ${name} = `)
      expect(file).not.toContain('Not here')
    } else {
      expect(file).not.toContain(`export const ${name} = `)
      for (const model of Object.keys(SHAPES[name]?.models ?? {})) expect(file).not.toMatch(new RegExp(`export (?:const|type) ${model}\\b`))
      expect(file).toContain(` * Not here, on the web only:\n * - \`${name}\`: \`${gaps[0]}\``)
    }
  })
})

/** The output of the compiler for each file, or the message with which it stops. */
function emitted(files: ReadonlyMap<string, string>, target: Target): { code: Map<string, string>; refused: string[] } {
  const code = new Map<string, string>()
  const refused: string[] = []
  for (const [name, source] of files) {
    try {
      code.set(name, transform(source, { target }).code)
    } catch {
      refused.push(name)
    }
  }

  return { code, refused }
}

/** The names whose file the compiler's output calls wrong. Files are written as `<prefix><index>`. */
function wrong(output: string, names: readonly string[], file: RegExp): string[] {
  const at = new Set([...output.matchAll(file)].map((m) => Number(m[1])))

  return names.filter((_, i) => at.has(i))
}

/** Every `@Serializable` class of an emitted Kotlin file. */
function serializableClasses(code: string): string[] {
  const out: string[] = []
  for (let from = code.indexOf('@Serializable'); from >= 0; from = code.indexOf('@Serializable', from + 1)) {
    let depth = 0
    let end = code.indexOf('(', from)
    for (; end < code.length; end++) {
      if (code[end] === '(') depth++
      if (code[end] === ')' && --depth === 0) break
    }
    out.push(code.slice(from, end + 1))
  }

  return out
}

/** What a shape's file reads and sends, as a Kotlin file of its own that asks kotlinx.serialization for each type. */
function kotlinTypes(code: string, index: number): string {
  const classes = serializableClasses(code)
  const asked = new Set([
    ...[...code.matchAll(/Pyreon(?:Query|Stream|Mutation)<(.+?)>\(/g)].map((m) => m[1] as string),
    ...classes.map((c) => /class (\w+)/.exec(c)?.[1] as string),
  ])

  return `package shape${index}

import kotlinx.serialization.Serializable
import kotlinx.serialization.serializer

${classes.join('\n\n')}

fun ask() {
${[...asked].filter((t) => !t.includes('Unit')).map((t) => `    serializer<${t}>()`).join('\n')}
}
`
}

const kx = kotlinxSerialization()

function kotlinWrong(code: ReadonlyMap<string, string>): string[] {
  const real = kx as NonNullable<typeof kx>
  const names = [...code.keys()]
  const files = Object.fromEntries(names.map((n, i) => [`Shape${i}.kt`, kotlinTypes(code.get(n) as string, i)]))
  const unbuilt = wrong(kotlinCompileReal(files, real).output, names, /Shape(\d+)\.kt:\d+:\d+: error/g)
  const left = names.flatMap((n, i) => (unbuilt.includes(n) ? [] : [i]))
  const main = `fun main() {\n${left.map((i) => `    runCatching { shape${i}.ask() }.onFailure { println("Shape${i}.kt") }`).join('\n')}\n}\n`
  const ran = kotlinRun({ ...Object.fromEntries(left.map((i) => [`Shape${i}.kt`, files[`Shape${i}.kt`] as string])), 'Main.kt': main }, 'MainKt', real)
  expect(ran.ok, ran.output).toBe(true)
  const unread = wrong(ran.output, names, /Shape(\d+)\.kt/g)

  return names.filter((n) => unbuilt.includes(n) || unread.includes(n))
}

describe.each(VALIDATORS)('what the compilers say, with %s', { timeout: 400_000 }, (validator) => {
  it('swiftc builds everything Lathe keeps, as one app', { skip: !hasSwiftc() }, () => {
    const { code, refused } = emitted(filesOf(NAMES, validator).files, 'swift')
    expect(refused).toEqual([])
    const res = validateSwiftFilesWithStubs([...code.values()])
    expect(wrong(res.error ?? '', [...code.keys()], /Input(\d+)\.swift:\d+:\d+: error/g), res.error).toEqual([])
    expect(res.ok, res.error).toBe(true)
  })

  it('swiftc builds nothing Lathe leaves out', { skip: !hasSwiftc() }, () => {
    const { code, refused } = emitted(filesOf(MISSING, validator, false).files, 'swift')
    const res = validateSwiftFilesWithStubs([...code.values()])
    const unbuilt = wrong(res.error ?? '', [...code.keys()], /Input(\d+)\.swift:\d+:\d+: error/g)
    expect([...refused, ...unbuilt].sort()).toEqual([...MISSING].sort())
  })

  it('kotlinc builds everything Lathe keeps, and kotlinx.serialization reads it', { skip: !kx }, () => {
    const { code, refused } = emitted(filesOf(NAMES, validator).files, 'kotlin')
    expect(refused).toEqual([])
    expect(kotlinWrong(code)).toEqual([])
  })

  it('kotlinc builds nothing Lathe leaves out, unless only Swift has no type for it', { skip: !kx }, () => {
    const { code, refused } = emitted(filesOf(MISSING, validator, false).files, 'kotlin')
    expect([...refused, ...kotlinWrong(code)].sort()).toEqual(MISSING.filter((n) => !SHAPES[n]?.kotlinBuilds).sort())
  })
})
