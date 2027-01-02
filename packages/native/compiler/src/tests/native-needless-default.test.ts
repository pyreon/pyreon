// `x ?? fallback` where `x` is declared and never absent. TypeScript says nothing about such a default, so the source
// has it. swiftc and kotlinc warn on it ("left side of nil coalescing operator '??' has non-optional type", "elvis
// operator always returns the left operand of non-nullable type"), and a union of words did not compile at all on
// Swift (`mode?.rawValue ?? "grid"`). The fallback is never taken, so `x` alone is written; whatever can be absent, or
// is not known, keeps it.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { canRunKotlinLite, canRunSwift, caseNames, emitCorpus, mismatches, runKotlinLite, runSwift, runWeb } from './differential-harness'
import { transform, validateKotlinFiles, validateSwiftFilesWithStubs } from './first-party-plugins'

/** CI's native job sets this: an absent toolchain there is a broken runner, never a skipped spec. */
const REQUIRED = process.env.PYREON_REQUIRE_NATIVE_VALIDATE === '1'

const SHAPES = `type Int = number
type Double = number
type Mode = 'grid' | 'list'
type Name = string
type Nick = string | null
interface Item { id: string; n: Double; note?: string | undefined }
interface Far { tags: string[] }
interface Inner { tags: string[]; far?: Far | undefined }
interface Box { items: Item[]; more?: Item[] | undefined; inner: Inner; title: Name; nick: Nick; count: Int; part: Double; ok: boolean; mode: Mode; by: Record<string, Item> }
function items(b: Box): Int { return (b.items ?? []).length }
function itemsChain(b: Box): Int { return (b?.items ?? []).length }
function deep(b: Box): string { return (b.inner.tags ?? ['none']).join('') }
function title(b: Box): string { return b.title ?? 'none' }
function count(b: Box): Int { return (b.count ?? 5) + 1 }
function part(b: Box): Double { return (b.part ?? 0.5) * 2.0 }
function flag(b: Box): string { return (b.ok ?? false) ? 'y' : 'n' }
function mode(b: Box): Mode { return b.mode ?? 'list' }
function row(b: Box): string { return b.items.map((i) => i.id ?? '?').join('') }
function first(b: Box): string { return b.items[0].id ?? '?' }
function chain(b: Box): string { return b.title ?? b.nick ?? 'z' }
function local(b: Box): Int { const own = b.items; return (own ?? []).length }
function twice(b: Box): Int { return ((b.items ?? []).length ?? 7) }
function guarded(b: Box | undefined): Int { if (!b) return -1; return (b.items ?? []).length }
function more(b: Box): Int { return (b.more ?? []).length }
function far(b: Box): string { return (b.inner.far?.tags ?? ['far']).join('') }
function nick(b: Box): string { return b.nick ?? 'nobody' }
function note(b: Box): string { return b.items.map((i) => i.note ?? '-').join('') }
function safe(b: Box): string { return b.items[0]?.id ?? 'empty' }
function by(b: Box): string { return b.by['a']?.id ?? 'missing' }
function maybe(b: Box | undefined): Int { return (b?.items ?? []).length }
const FULL: Box = { items: [{ id: 'a', n: 2.0, note: 'N' }, { id: 'b', n: 1.0 }], more: [{ id: 'c', n: 0.5 }], inner: { tags: ['t', 'u'], far: { tags: ['v'] } }, title: 'T', nick: 'K', count: 3, part: 1.5, ok: true, mode: 'grid', by: { a: { id: 'A', n: 1.0 } } }
const BARE: Box = { items: [], inner: { tags: [] }, title: '', nick: null, count: 0, part: 0.0, ok: false, mode: 'list', by: {} }
export function c_items(): string { return String(items(FULL)) + String(items(BARE)) }
export function c_items_chain(): string { return String(itemsChain(FULL)) + String(itemsChain(BARE)) }
export function c_deep(): string { return deep(FULL) + '|' + deep(BARE) }
export function c_title(): string { return title(FULL) + '|' + title(BARE) }
export function c_count(): string { return String(count(FULL)) + String(count(BARE)) }
export function c_part(): string { return String(part(FULL) > 2.5) + String(part(BARE) > 0.5) }
export function c_flag(): string { return flag(FULL) + flag(BARE) }
export function c_mode(): string { return String(mode(FULL)) + String(mode(BARE)) }
export function c_row(): string { return row(FULL) + '|' + row(BARE) }
export function c_first(): string { return first(FULL) }
export function c_chain(): string { return chain(FULL) + '|' + chain(BARE) }
export function c_local(): string { return String(local(FULL)) + String(local(BARE)) }
export function c_twice(): string { return String(twice(FULL)) + String(twice(BARE)) }
export function c_guarded(): string { return String(guarded(FULL)) + String(guarded(undefined)) }
export function c_more(): string { return String(more(FULL)) + String(more(BARE)) }
export function c_far(): string { return far(FULL) + far(BARE) }
export function c_nick(): string { return nick(FULL) + nick(BARE) }
export function c_note(): string { return note(FULL) }
export function c_safe(): string { return safe(FULL) + safe(BARE) }
export function c_by(): string { return by(FULL) + by(BARE) }
export function c_maybe(): string { return String(maybe(FULL)) + String(maybe(undefined)) }
`

const SURE = ['items', 'itemsChain', 'deep', 'title', 'count', 'part', 'flag', 'mode', 'row', 'first', 'chain', 'local', 'twice', 'guarded']
const OPTIONAL = ['more', 'far', 'nick', 'note', 'safe', 'by', 'maybe']

describe('a default for what is never absent, in functions', () => {
  const swift = emitCorpus(SHAPES, 'swift').code
  const kotlin = emitCorpus(SHAPES, 'kotlin').code
  /** The function `name` with its body. */
  const fn = (code: string, name: string): string => new RegExp(`^(?:func|fun) ${name}\\([\\s\\S]*?(?=^(?:func|fun|let|val|private|enum|struct) |$(?![\\s\\S]))`, 'm').exec(code)?.[0] ?? ''

  it.each(SURE)('%s: no default on either target', (name) => {
    expect(fn(swift, name)).toContain(`func ${name}(`)
    expect(fn(swift, name)).not.toContain('??')
    expect(fn(kotlin, name)).toContain(`fun ${name}(`)
    expect(fn(kotlin, name)).not.toContain('?:')
  })

  it.each(OPTIONAL)('%s: can be absent, so the default stays', (name) => {
    expect(fn(swift, name)).toContain('??')
    expect(fn(kotlin, name)).toContain('?:')
  })

  const names = caseNames(SHAPES)
  const web = runWeb(SHAPES)

  it('the web answers are what the cases claim', () => {
    expect(Object.fromEntries(names.map((name, i) => [name, web[i]]))).toMatchObject({ c_title: 'T|', c_count: '41', c_mode: 'gridlist', c_chain: 'T|', c_more: '10', c_far: 'vfar', c_nick: 'Knobody', c_safe: 'aempty', c_by: 'Amissing', c_guarded: '2-1' })
  })

  it.runIf(canRunSwift())('Swift returns the web answers', () => {
    expect(mismatches(names, web, runSwift(SHAPES))).toEqual([])
  }, 180_000)

  it.runIf(canRunKotlinLite() || REQUIRED)('Kotlin returns the web answers', () => {
    expect(mismatches(names, web, runKotlinLite(SHAPES))).toEqual([])
  }, 300_000)

  /** What the compiler prints as a warning for the emitted file. */
  const warningsOf = (command: string, args: (dir: string, file: string) => string[], file: string, code: string): string[] => {
    const dir = mkdtempSync(join(tmpdir(), 'pyreon-needless-default-'))
    try {
      writeFileSync(join(dir, file), code)
      const r = spawnSync(command, args(dir, join(dir, file)), { encoding: 'utf8' })
      expect(r.status, r.stderr).toBe(0)

      return r.stderr.split('\n').filter((l) => l.includes(file) && /: warning: /.test(l))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
  const runtime = (path: string, files: string[]): string[] => files.map((f) => join(__dirname, '../../../', path, f))

  it.runIf(isSwiftcAvailable() && process.platform === 'darwin')('swiftc (macOS SDK) has no warning', () => {
    const files = runtime('runtime-swift/Sources/PyreonRuntime', ['PyreonNumber.swift', 'PyreonSlice.swift', 'PyreonCollections.swift', 'PyreonJSON.swift'])
    expect(warningsOf('swiftc', (dir, file) => ['-typecheck', '-module-cache-path', join(dir, 'mc'), ...files, file], 'Emit.swift', `import Foundation\n${swift}`)).toEqual([])
  }, 180_000)

  it.runIf(isKotlincAvailable())('kotlinc has no warning about an elvis', () => {
    const files = runtime('runtime-kotlin/src/main/kotlin/com/pyreon/runtime', ['PyreonNumber.kt', 'PyreonSlice.kt'])
    const code = `package com.pyreon.runtime\n${kotlin.replace(/^@Serializable\n|@EncodeDefault /gm, '')}`
    expect(warningsOf('kotlinc', (dir, file) => ['-d', join(dir, 'out'), ...files, file], 'Emit.kt', code).filter((l) => /elvis/i.test(l))).toEqual([])
  }, 300_000)
})

describe('a default for what is never absent, in a component', () => {
  const PAGE = (body: string) => `import { computed, signal } from '@pyreon/reactivity'
import { For } from '@pyreon/core'
import { Button, Stack, Text } from '@pyreon/primitives'
type Int = number
type Mode = 'grid' | 'list'
type Item = { id: string; name: string; note?: string }
type Answer = { items: Item[]; more?: Item[]; title: string; count: Int; mode: Mode }
export function Page(props: { data: Answer; maybe?: Answer; mode: Mode; side?: Mode; label: string; hint?: string; free: string | number; onRun: () => void; onStop?: () => void }) {
  const near = signal('here')
  const chosen = signal<string | null>(null)
  const view = signal<Mode>('grid')
  const size = computed(() => props.data.items.length)
  return <Stack>${body}</Stack>
}
`
  const emitted = (body: string) => {
    const [swift, kotlin] = (['swift', 'kotlin'] as const).map((target) => transform(PAGE(body), { target, filename: 'Page.tsx' }).code) as [string, string]
    const checked = [validateSwiftFilesWithStubs([swift]), validateKotlinFiles([kotlin])]
    expect(checked.map((v) => (v.ok ? '' : String(v.error)))).toEqual(['', ''])

    return { swift, kotlin }
  }

  it.each([
    ['a list of a prop', '<For each={() => props.data.items ?? []} by={(i) => i.id}>{(i) => <Text>{i.name}</Text>}</For>', 'ForEach((data.items), id:', 'items((data.items), key ='],
    ['with a needless link', '<For each={() => props.data?.items ?? []} by={(i) => i.id}>{(i) => <Text>{i.name}</Text>}</For>', 'ForEach((data.items), id:', 'items((data.items), key ='],
    ['a field of a row', '<For each={() => props.data.items} by={(i) => i.id}>{(i) => <Text>{i.name ?? "x"}</Text>}</For>', '(i.name)', '(i.name)'],
    ['a text', '<Text>{() => props.label ?? "none"}</Text>', '(label)', '(label)'],
    ['a signal', '<Text>{() => near() ?? "there"}</Text>', '(near)', '(near)'],
    ['a computed', '<Text>{() => size() ?? 0}</Text>', '(size)', '(size)'],
    ['a number', '<Text>{() => ((props.data.count ?? 0) > 2 ? "many" : "few")}</Text>', '(data.count)', '(data.count)'],
    ['a union of words', '<Text>{() => props.mode ?? "grid"}</Text>', '\\(mode.rawValue)', '{mode.rawValue}'],
    ['a union of words in a signal, with a word that is none of it', '<Text>{() => view() ?? "none"}</Text>', '\\(view.rawValue)', '{view.rawValue}'],
    ['a function', '<Button onPress={() => { (props.onRun ?? (() => {}))() }}>Run</Button>', 'onRun', 'onRun'],
  ])('%s: compiles without it', (_, body, swiftPart, kotlinPart) => {
    const { swift, kotlin } = emitted(body)
    expect(swift).toContain(swiftPart)
    expect(swift).not.toContain('??')
    expect(kotlin).toContain(kotlinPart)
    expect(kotlin).not.toContain('?:')
  })

  it.each([
    ['an optional list', '<For each={() => props.data.more ?? []} by={(i) => i.id}>{(i) => <Text>{i.name}</Text>}</For>', '(data.more ?? [])', '(data.more ?: listOf())'],
    ['a list of an optional prop', '<For each={() => props.maybe?.items ?? []} by={(i) => i.id}>{(i) => <Text>{i.name}</Text>}</For>', '(maybe?.items ?? [])', '(maybe?.items ?: listOf())'],
    ['an optional field of a row', '<For each={() => props.data.items} by={(i) => i.id}>{(i) => <Text>{i.note ?? "x"}</Text>}</For>', '(i.note ?? "x")', '(i.note ?: "x")'],
    ['an optional text', '<Text>{() => props.hint ?? "none"}</Text>', '(hint ?? "none")', '(hint ?: "none")'],
    ['a signal that may hold null', '<Text>{() => chosen() ?? "none"}</Text>', '(chosen ?? "none")', '(chosen ?: "none")'],
    ['an optional union of words', '<Text>{() => props.side ?? "grid"}</Text>', '(side?.rawValue ?? "grid")', '(side?.rawValue ?: "grid")'],
  ])('%s: keeps it', (_, body, swiftPart, kotlinPart) => {
    const { swift, kotlin } = emitted(body)
    expect(swift).toContain(swiftPart)
    expect(kotlin).toContain(kotlinPart)
  })

  it('a type that neither target spells keeps it: nothing says that it is there', () => {
    const out = (['swift', 'kotlin'] as const).map((target) => transform(PAGE('<Text>{() => String(props.free ?? "x")}</Text>'), { target, filename: 'Page.tsx' }).code)
    expect(out[0]).toContain('(free ?? "x")')
    expect(out[1]).toContain('(free ?: "x")')
  })

  it('with a default that may be absent, the value stays an optional one', () => {
    const { swift, kotlin } = emitted('<Text>{() => props.label ?? props.hint}</Text>')
    expect(swift).toContain('Optional(label)')
    expect(kotlin).toContain('(label)')
    expect(kotlin).not.toContain('?:')
  })
})
