// `subject?.field ?? fallback` inside a branch that narrowed `subject` (a regression of #5254 on 0.58.0).
//
// #5254 typed `q.data()` as the declared `T | undefined`, so a data component's render-prop `data` became a KNOWN
// optional and `data !== undefined && …` started to narrow on Swift: the right side runs inside `data.map { data in … }`
// on the unwrapped value. The rewrite turned `data?.venues` into `data.venues` but kept the `?? []`, which is a coalesce
// on a non-optional when `venues` is declared required — swiftc's "left side of nil coalescing operator '??' has
// non-optional type '[Venue]'", a warning in every app build, where 0.58.0 emitted `data != nil && …` with none.
//
// The class: any member chain from a narrowed binder whose every link and result are declared non-optional is the value
// itself, so its `?? fallback` is dropped (`coalesceNeverFires`); an optional link anywhere keeps it. The same narrowing
// already left this warning on the ternary forms (`data == null ? a : (data?.items ?? []).length`, `data ? … : …`) in
// 0.58.0; those are fixed too. Kotlin smart-casts instead of rewriting, so its emit (`data != null && (data?.items ?:
// listOf())`) is unchanged and has no useless-elvis warning.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createModuleIndex } from '../module-index'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { canRunKotlinLite, canRunSwift, caseNames, emitCorpus, mismatches, runKotlinLite, runSwift, runWeb } from './differential-harness'
import { transform, validateKotlinFiles, validateSwiftFilesWithStubs } from './first-party-plugins'
import { classifySwiftWarnings } from './swift-warning-classes'

/** CI's native job sets this: an absent toolchain there is a broken runner, never a skipped spec. */
const REQUIRED = process.env.PYREON_REQUIRE_NATIVE_VALIDATE === '1'

const root = mkdtempSync(join(tmpdir(), 'pyreon-narrowed-coalesce-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

// --- the real-app shape: a lathe-generated data component and the screen that renders it ---------------------------

const VENUES = (venues: string) => `import { useQuery } from '@pyreon/query'
import type { VNodeChild } from '@pyreon/core'
import { createHttp } from '@pyreon/http'
type Int = number
type Double = number
export type Venue = { slug: string; name: string; city: string; address: string; now: { open: boolean; freeTables: Int; tables: Int; nextFreeAt: string | null }; timezone: string; distanceKm?: Double | undefined }
export type NearbyVenues = { ${venues} }
const api = createHttp({ baseUrl: 'http://localhost:8091' })
const getV1Venues = api.endpoint<'GET /v1/venues', (raw: unknown) => NearbyVenues>('GET /v1/venues')
export function GetV1VenuesData(props: { near: string; radiusKm: number; limit: number; children: (data: NearbyVenues | undefined) => VNodeChild }): VNodeChild {
  const __q = useQuery<NearbyVenues>(() => getV1Venues.query({ query: { near: props.near, radiusKm: props.radiusKm, limit: props.limit } }))
  return (() => props.children(__q.data())) as VNodeChild
}
`

const NEAR = `import { signal } from '@pyreon/reactivity'
import { For, Show } from '@pyreon/core'
import { Button, Scroll, Stack, Text } from '@pyreon/primitives'
import { GetV1VenuesData } from './venues.native'
type Int = number
function Row(props: { name: string; onPress: () => void }) {
  return <Button onPress={props.onPress}>{props.name}</Button>
}
export function Near() {
  const near = signal('here')
  const q = signal('')
  const onlyOpen = signal(false)
  const keep = (open: boolean, free: Int, text: string): boolean => (!onlyOpen() || (open && free > 0)) && text.includes(q())
  const open = (slug: string): void => { q.set(slug) }
  return (
    <GetV1VenuesData near={near()} radiusKm={50} limit={100}>
      {(data) => (
        <Stack>
          <Show when={() => data !== undefined && !(data?.venues ?? []).some((h) => keep(h.now.open, h.now.freeTables, \`\${h.name} \${h.city} \${h.address}\`))}>
            <Stack padding="md">
              <Text color="muted">{() => ((data?.venues ?? []).length === 0 ? 'none' : 'noMatch')}</Text>
            </Stack>
          </Show>
          <Scroll>
            <For each={() => (data?.venues ?? []).filter((h) => keep(h.now.open, h.now.freeTables, \`\${h.name} \${h.city} \${h.address}\`))} by={(h) => h.slug}>
              {(h) => <Row name={h.name} onPress={() => open(h.slug)} />}
            </For>
          </Scroll>
        </Stack>
      )}
    </GetV1VenuesData>
  )
}
`

let seq = 0

/** Both files compiled with one module index (as `pyreon-native build` does); the screen's code and the whole module's verdict. */
function buildNear(venues: string, target: 'swift' | 'kotlin'): { near: string; ok: string } {
  const dir = join(root, `p${seq++}`)
  const files: Record<string, string> = { 'src/venues.native.tsx': VENUES(venues), 'src/Near.tsx': NEAR }
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  const moduleIndex = createModuleIndex({ compiledModules: Object.keys(files).map((n) => join(dir, n)) })
  const codes = Object.entries(files).map(([name, text]) => transform(text, { target, filename: join(dir, name), moduleIndex }).code)
  const v = target === 'swift' ? validateSwiftFilesWithStubs(codes) : validateKotlinFiles(codes)

  return { near: codes[1]!, ok: v.ok ? '' : String(v.error) }
}

describe('a data component render prop: `data !== undefined && !(data?.venues ?? []).some(…)`', () => {
  it('Swift: the narrowed read has no `??` on the non-optional `venues`; the un-narrowed reads keep theirs', () => {
    const { near, ok } = buildNear('venues: Venue[]', 'swift')
    expect(ok).toBe('')
    expect(near).toContain('data.map { data in !((data.venues)).contains(where:')
    expect(near).not.toMatch(/data\.venues \?\?/)
    // The Text and the For read `data` un-narrowed: optional there, so the fallback is live.
    expect(near.split('(data?.venues ?? [])').length - 1).toBe(2)
  })

  it('Swift: an OPTIONAL `venues` keeps its fallback inside the narrowing', () => {
    const { near, ok } = buildNear('venues?: Venue[] | undefined', 'swift')
    expect(ok).toBe('')
    expect(near).toContain('data.map { data in !((data.venues ?? [])).contains(where:')
  })

  it('Kotlin: smart cast, the elvis stays on the safe call (no useless-elvis), both `venues` forms compile', () => {
    for (const venues of ['venues: Venue[]', 'venues?: Venue[] | undefined']) {
      const { near, ok } = buildNear(venues, 'kotlin')
      expect(ok, venues).toBe('')
      expect(near, venues).toContain('data != null && !((data?.venues ?: listOf())).any(')
    }
  })
})

// --- the class, as plain functions: values on web / Swift / Kotlin, and the real toolchains' warnings ---------------

const SHAPES = `type Double = number
interface Item { id: string; n: Double }
interface Inner { items: Item[] }
interface Box { items: Item[]; opt?: Item[] | undefined; inner: Inner; maybe?: Inner | undefined; label: string }
function andNonOpt(data: Box | undefined): boolean { return data !== undefined && !(data?.items ?? []).some((i) => i.n > 1.0) }
function andOpt(data: Box | undefined): boolean { return data !== undefined && (data?.opt ?? []).length > 0 }
function plain(data: Box | undefined): number { return (data?.items ?? []).length }
function eqNull(data: Box | undefined): number { return data == null ? -1 : (data?.items ?? []).length }
function twoNonOpt(data: Box | undefined): boolean { return data !== undefined && (data?.inner?.items ?? []).length > 0 }
function twoOpt(data: Box | undefined): boolean { return data !== undefined && (data?.maybe?.items ?? []).length > 0 }
function truthy(data: Box | undefined): number { return data ? (data?.items ?? []).length : -2 }
function label(data: Box | undefined): string { return data !== undefined ? data?.label ?? 'none' : 'absent' }
function inMap(bs: (Box | undefined)[]): string { return bs.map((b) => (b !== undefined && (b?.items ?? []).length > 0 ? 'y' : 'n')).join('') }
function inFilter(bs: (Box | undefined)[]): number { return bs.filter((b) => b !== undefined && (b?.opt ?? []).length > 0).length }
function guardFn(data: Box | undefined): number {
  if (data === undefined) return -1
  return (data?.items ?? []).length
}
function guardOpt(data: Box | undefined): number {
  if (!data) return -1
  return (data?.opt ?? []).length
}
const FULL: Box = { items: [{ id: 'a', n: 2.0 }], opt: [{ id: 'b', n: 0.5 }], inner: { items: [{ id: 'c', n: 1.0 }] }, label: 'L' }
const BARE: Box = { items: [], inner: { items: [] }, label: 'B' }
export function c_and_nonopt(): string { return String(andNonOpt(FULL)) + String(andNonOpt(BARE)) + String(andNonOpt(undefined)) }
export function c_and_opt(): string { return String(andOpt(FULL)) + String(andOpt(BARE)) + String(andOpt(undefined)) }
export function c_plain(): string { return String(plain(FULL)) + String(plain(undefined)) }
export function c_eq_null(): string { return String(eqNull(FULL)) + String(eqNull(undefined)) }
export function c_two_nonopt(): string { return String(twoNonOpt(FULL)) + String(twoNonOpt(BARE)) + String(twoNonOpt(undefined)) }
export function c_two_opt(): string { return String(twoOpt(FULL)) + String(twoOpt(BARE)) + String(twoOpt(undefined)) }
export function c_truthy(): string { return String(truthy(FULL)) + String(truthy(undefined)) }
export function c_label(): string { return label(FULL) + label(undefined) }
export function c_in_map(): string { return inMap([FULL, BARE, undefined]) }
export function c_in_filter(): string { return String(inFilter([FULL, BARE, undefined])) }
export function c_guard(): string { return String(guardFn(FULL)) + String(guardFn(undefined)) }
export function c_guard_opt(): string { return String(guardOpt(FULL)) + String(guardOpt(BARE)) + String(guardOpt(undefined)) }
`

describe('the class: `x?.field ?? fallback` after `x` is narrowed', () => {
  const swift = emitCorpus(SHAPES, 'swift').code
  const kotlin = emitCorpus(SHAPES, 'kotlin').code
  const fn = (code: string, name: string): string => code.split('\n').find((l) => new RegExp(`^(func|fun) ${name}\\(`).test(l)) ?? ''

  it('Swift drops the fallback only where every link is non-optional', () => {
    expect(fn(swift, 'andNonOpt')).toContain('data.map { data in !((data.items)).contains(where:')
    expect(fn(swift, 'eqNull')).toContain('data.map { data in ((data.items)).count } ?? -1')
    expect(fn(swift, 'truthy')).toContain('data.map { data in ((data.items)).count } ?? -2')
    expect(fn(swift, 'twoNonOpt')).toContain('((data.inner.items)).count > 0')
    expect(fn(swift, 'label')).toContain('data.map { data in (data.label) } ?? "absent"')
    expect(fn(swift, 'inMap')).toContain('b.map { b in ((b.items)).count > 0')
    // An optional link anywhere keeps it.
    expect(fn(swift, 'andOpt')).toContain('((data.opt ?? [])).count > 0')
    expect(fn(swift, 'twoOpt')).toContain('((data.maybe?.items ?? [])).count > 0')
    expect(fn(swift, 'inFilter')).toContain('((b.opt ?? [])).count > 0')
    // A statement guard (`guard let`) narrows the rest of the body the same way.
    expect(swift).toContain('return ((data.items)).count')
    expect(swift).toContain('return ((data.opt ?? [])).count')
    // Not narrowed: the optional chain and its fallback are untouched.
    expect(fn(swift, 'plain')).toContain('((data?.items ?? [])).count')
  })

  it('Kotlin keeps the smart-cast form', () => {
    expect(fn(kotlin, 'andNonOpt')).toContain('data != null && !((data?.items ?: listOf())).any(')
    expect(fn(kotlin, 'twoOpt')).toContain('data != null && ((data?.maybe?.items ?: listOf()))')
  })

  const names = caseNames(SHAPES)
  const web = runWeb(SHAPES)

  it('the corpus is what it claims', () => {
    expect(web).toEqual(['falsetruefalse', 'truefalsefalse', '10', '1-1', 'truefalsefalse', 'falsefalsefalse', '1-2', 'Labsent', 'ynn', '1', '1-1', '10-1'])
  })

  it.runIf(canRunSwift())('Swift returns the web answers', () => {
    expect(mismatches(names, web, runSwift(SHAPES))).toEqual([])
  }, 180_000)

  it.runIf(canRunKotlinLite() || REQUIRED)('Kotlin returns the web answers', () => {
    expect(mismatches(names, web, runKotlinLite(SHAPES))).toEqual([])
  }, 300_000)

  /** The warning lines swiftc / kotlinc print for `file`. */
  const warningsIn = (stderr: string, file: string): string[] => stderr.split('\n').filter((l) => l.includes(file) && /: warning: /.test(l))

  it.runIf(isSwiftcAvailable() && process.platform === 'darwin')('swiftc (macOS SDK): no warning at all', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pyreon-narrowed-coalesce-swift-'))
    try {
      const runtime = ['PyreonNumber', 'PyreonSlice', 'PyreonCollections'].map((f) =>
        join(__dirname, '../../../runtime-swift/Sources/PyreonRuntime', `${f}.swift`),
      )
      writeFileSync(join(dir, 'Emit.swift'), `import Foundation\n${swift}`)
      const r = spawnSync('swiftc', ['-typecheck', '-module-cache-path', join(dir, 'mc'), ...runtime, join(dir, 'Emit.swift')], { encoding: 'utf8' })
      expect(r.status, r.stderr).toBe(0)
      const warnings = warningsIn(r.stderr, 'Emit.swift')
      expect(warnings).toEqual([])
      expect(classifySwiftWarnings(warnings).hard).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 180_000)

  it.runIf(isKotlincAvailable())('kotlinc: no useless-elvis warning', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pyreon-narrowed-coalesce-kotlin-'))
    try {
      const runtime = ['PyreonNumber', 'PyreonSlice'].map((f) => join(__dirname, '../../../runtime-kotlin/src/main/kotlin/com/pyreon/runtime', `${f}.kt`))
      writeFileSync(join(dir, 'Emit.kt'), `package com.pyreon.runtime\n${kotlin.replace(/^@Serializable\n/gm, '')}`)
      const r = spawnSync('kotlinc', ['-d', join(dir, 'out'), ...runtime, join(dir, 'Emit.kt')], { encoding: 'utf8' })
      expect(r.status, r.stderr).toBe(0)
      expect(warningsIn(r.stderr, 'Emit.kt').filter((w) => /elvis/i.test(w))).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 300_000)
})
