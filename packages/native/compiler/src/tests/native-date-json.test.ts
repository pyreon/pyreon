// A `Date` struct field crosses JSON as the web's ISO string on both native targets (issue #4567).
//
// Natively a date is its epoch milliseconds, a `Double` (date-lowering.ts). `parseTypeAnnotation` used to turn the
// `Date` type into a plain fractional number, so a field typed `Date` was a `Double` to the decoder as well: the ISO
// string every server sends ("2024-01-02T03:04:05.000Z") failed the WHOLE decode on iOS and Android — a fetch's data
// stayed empty, a `JSON.parse` threw — and `JSON.stringify` wrote the milliseconds where the web writes the string.
// The type now keeps a `date` mark, and a struct field carrying it is declared with the runtimes' ISO-string codec
// (date-json.ts): Swift property wrappers (`PyreonDate.swift`), kotlinx serializers (`PyreonDateJson.kt`, compiled
// here against the REAL kotlinx-serialization jars). The field's value is still the `Double`.
//
// Known limit, stated rather than hidden: the web's `JSON.parse` does not revive dates, so a decoded field is the
// server's own TEXT there and `JSON.stringify` echoes it unchanged. Natively it is a date and is written back as
// `toISOString()`. The two agree for every string `toISOString` produces (what a JavaScript server sends); a
// non-canonical one (`2024-01-02T04:04:05+01:00`, no milliseconds) is re-written in canonical form.

import { describe, expect, it } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  canRunKotlin,
  canRunSwift,
  caseNames,
  jvmPath,
  kotlinToolchain,
  mismatches,
  runKotlin,
  runSwift,
  runWeb,
} from './differential-harness'
import { transform } from './first-party-plugins'

const CORPUS = `
type Ev = { id: number; at: Date; seen?: Date; all: Date[] }
function ev(text: string): Ev { try { return JSON.parse(text) as Ev } catch { return { id: -1, at: new Date(0), all: [] } } }
const FULL = '{"id":1,"at":"2024-01-02T03:04:05.678Z","seen":"1999-12-31T23:59:59.000Z","all":["2020-02-29T00:00:00.000Z","1970-01-01T00:00:00.000Z"]}'
export function c_decode_roundtrip(): string { return JSON.stringify(ev(FULL)) }
export function c_decode_optional_missing(): string { return JSON.stringify(ev('{"id":2,"at":"2024-01-02T03:04:05.678Z","all":[]}')) }
export function c_decode_reads_as_date(): string { const e = ev(FULL); const d = new Date(e.at); return String(d.getUTCFullYear()) + '-' + String(d.getUTCMonth()) + '-' + String(d.getUTCDate()) + ' ' + String(d.getTime()) }
export function c_decode_list(): string { const e = ev(FULL); return e.all.map((a) => String(new Date(a).getTime())).join(',') }
export function c_decode_null_at(): string { return JSON.stringify(ev('{"id":3,"at":null,"all":[]}')) }
export function c_decode_far_year(): string { return JSON.stringify(ev('{"id":4,"at":"+012345-06-07T08:09:10.011Z","all":[]}')) }
export function c_encode_constructed(): string { const e: Ev = { id: 5, at: new Date(Date.UTC(2024, 0, 2, 3, 4, 5, 6)), all: [new Date(Date.UTC(2001, 8, 9))] }; return JSON.stringify(e) }
export function c_encode_invalid(): string { const e: Ev = { id: 6, at: new Date('not a date'), all: [] }; return JSON.stringify(e) }
`

describe('a Date field crosses JSON as the ISO string', () => {
  it('the corpus is what it claims', () => {
    const web = runWeb(CORPUS)
    expect(web[0]).toBe(
      '{"id":1,"at":"2024-01-02T03:04:05.678Z","seen":"1999-12-31T23:59:59.000Z","all":["2020-02-29T00:00:00.000Z","1970-01-01T00:00:00.000Z"]}',
    )
    expect(web[7]).toBe('{"id":6,"at":null,"all":[]}')
  })

  it('the struct declares each Date field with the ISO codec, and nothing else changes', () => {
    const src = `${CORPUS}\nexport function H() { return null }`
    const swift = transform(src, { target: 'swift' })
    expect(swift.code).toContain('struct Ev: Codable {\n  var id: Int\n  @PyreonISODate var at: Double\n  @PyreonOptionalISODate var seen: Double? = nil\n  @PyreonISODates var all: [Double]\n}')
    const kotlin = transform(src, { target: 'kotlin' })
    expect(kotlin.code).toContain(
      'data class Ev(var id: Long, @Serializable(with = PyreonDateSerializer::class) var at: Double, @Serializable(with = PyreonDateSerializer::class) var seen: Double? = null, @Serializable(with = PyreonDateListSerializer::class) var all: List<Double>)',
    )
    expect([...swift.warnings, ...kotlin.warnings].filter((w) => w.includes('Date'))).toEqual([])
  })

  it('a Date nested deeper than a field has no codec and is named', () => {
    const src = `type Cal = { days: Record<string, Date> }\nexport function H() { const c: Cal = { days: {} }; return <Text>{String(Object.keys(c.days).length)}</Text> }`
    for (const target of ['swift', 'kotlin'] as const) {
      expect(transform(src, { target }).warnings.join('\n')).toContain('`Cal.days` holds a `Date` inside another type')
    }
  })

  it.runIf(canRunSwift())('Swift matches the web', () => {
    expect(mismatches(caseNames(CORPUS), runWeb(CORPUS), runSwift(CORPUS))).toEqual([])
  }, 600_000)

  it.runIf(canRunKotlin())('Kotlin matches the web', () => {
    expect(mismatches(caseNames(CORPUS), runWeb(CORPUS), runKotlin(CORPUS))).toEqual([])
  }, 600_000)

  // #4946: the runtime compiles into every app, so it must not warn; and an invalid date is still the null of
  // whatever format writes it — JSON `null`, and the format's own null for any other encoder (an app's CBOR,
  // ProtoBuf or saved state of the generated models), never a throw.
  it.runIf(canRunKotlin())('PyreonDateJson.kt compiles warning-free and writes null for an invalid date in any format', () => {
    const kx = kotlinToolchain()!
    const runtime = join(import.meta.dirname, '../../../runtime-kotlin/src/main/kotlin/com/pyreon/runtime')
    const dir = mkdtempSync(join(tmpdir(), 'pyreon-date-json-'))
    try {
      writeFileSync(
        join(dir, 'Main.kt'),
        [
          'package com.pyreon.runtime',
          'import kotlinx.serialization.ExperimentalSerializationApi',
          'import kotlinx.serialization.encoding.AbstractEncoder',
          'import kotlinx.serialization.json.Json',
          'import kotlinx.serialization.modules.EmptySerializersModule',
          'import kotlinx.serialization.modules.SerializersModule',
          '@OptIn(ExperimentalSerializationApi::class)',
          'class Recorder : AbstractEncoder() {',
          '  val out = StringBuilder()',
          '  override val serializersModule: SerializersModule = EmptySerializersModule()',
          '  override fun encodeValue(value: Any) { out.append("value:").append(value) }',
          '  override fun encodeNull() { out.append("null") }',
          '}',
          'fun main() {',
          '  println(Json.encodeToString(PyreonDateSerializer, Double.NaN))',
          '  println(Json.encodeToString(PyreonDateSerializer, 0.0))',
          '  println(Recorder().also { PyreonDateSerializer.serialize(it, Double.NaN) }.out)',
          '  println(Recorder().also { PyreonDateSerializer.serialize(it, 0.0) }.out)',
          '}',
        ].join('\n'),
      )
      const files = ['PyreonDate.kt', 'PyreonDateValue.kt', 'PyreonNumber.kt', 'PyreonDateJson.kt'].map((f) => join(runtime, f))
      const compiled = spawnSync(
        'kotlinc',
        [`-Xplugin=${kx.plugin}`, '-cp', kx.classpath, ...files, join(dir, 'Main.kt'), '-d', join(dir, 'out')],
        { encoding: 'utf8' },
      )
      if (compiled.status !== 0) throw new Error(`does not compile:\n${compiled.stderr}`)
      expect(compiled.stderr.split('\n').filter((l) => /PyreonDateJson\.kt:\d+:\d+: warning:/.test(l))).toEqual([])
      const out = execFileSync(jvmPath()!, ['-cp', `${join(dir, 'out')}:${kx.classpath}:${kx.stdlib}`, 'com.pyreon.runtime.MainKt'], {
        encoding: 'utf8',
      })
      expect(out.split('\n').slice(0, 4)).toEqual(['null', '"1970-01-01T00:00:00.000Z"', 'null', 'value:1970-01-01T00:00:00.000Z'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 600_000)
})
