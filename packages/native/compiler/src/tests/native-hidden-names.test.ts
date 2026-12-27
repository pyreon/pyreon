// A name that is declared again: `const v = w` in a loop under a `const v` that is never absent. The emitters keep one
// type for a name, so a default is only left out (`native-needless-default.test.ts`) when its name means one thing.
import { describe, expect, it } from 'vitest'
import { hiddenNames } from '../hidden-names'
import { parsePyreon } from '../parse'
import { canRunKotlinLite, canRunSwift, caseNames, emitCorpus, mismatches, runKotlinLite, runSwift, runWeb } from './differential-harness'
import { transform } from './first-party-plugins'

/** CI's native job sets this: an absent toolchain there is a broken runner, never a skipped spec. */
const REQUIRED = process.env.PYREON_REQUIRE_NATIVE_VALIDATE === '1'

const CORPUS = `type Int = number
interface Row { n: Int; opt?: Int | undefined }
interface Far { n?: Int | undefined }
const LIMIT: Int = 3
function block(v: Int, ys: (Int | undefined)[]): Int { let sum = 0; for (const w of ys) { const v = w; sum = sum + (v ?? 10) } return sum + v }
function outer(ys: (Int | undefined)[]): Int { const v = ys.length; let sum = 0; for (const w of ys) { const v = w; sum = sum + (v ?? 10) } return sum + v }
function item(v: Int, ys: (Int | undefined)[]): Int { let sum = 0; for (const v of ys) { sum = sum + (v ?? 10) } return sum + v }
function beside(xs: Int[], ys: (Int | undefined)[]): Int { let sum = 0; for (const a of xs) { const v = a; sum = sum + v } for (const b of ys) { const v = b; sum = sum + (v ?? 10) } return sum }
function after(v: Int | undefined, xs: Int[]): Int { let sum = 0; for (const x of xs) { const v = x; sum = sum + v } return sum + (v ?? 10) }
function member(r: Row, rs: Far[]): Int { let sum = r.n; for (const q of rs) { const r = q; sum = sum + (r.n ?? 10) } return sum }
function callback(v: Int, ys: (Int | undefined)[]): Int { return ys.map((v) => v ?? 10).reduce((a, b) => a + b, 0) + v }
function module(ys: (Int | undefined)[]): Int { let sum = 0; for (const w of ys) { const LIMIT = w; sum = sum + (LIMIT ?? 10) } return sum + LIMIT }
function once(xs: Int[]): Int { let sum = 0; for (const x of xs) { const own = x; sum = sum + (own ?? 10) } return sum }
function apart(xs: Int[]): Int { return xs.map((one) => one ?? 10).length + xs.filter((one) => (one ?? 10) > 1).length }
export function c_block(): string { return String(block(1, [2, undefined])) }
export function c_outer(): string { return String(outer([2, undefined])) }
export function c_item(): string { return String(item(1, [2, undefined])) }
export function c_beside(): string { return String(beside([1, 2], [3, undefined])) }
export function c_after(): string { return String(after(undefined, [1, 2])) + ' ' + String(after(5, [1])) }
export function c_member(): string { return String(member({ n: 1 }, [{ n: 2 }, {}])) }
export function c_callback(): string { return String(callback(1, [2, undefined])) }
export function c_module(): string { return String(module([2, undefined])) }
export function c_once(): string { return String(once([1, 2])) }
export function c_apart(): string { return String(apart([1, 2])) }
`

const HIDDEN = ['block', 'outer', 'item', 'beside', 'after', 'member', 'callback', 'module']

describe('hiddenNames', () => {
  it.each([
    ['nothing', 'function f(a: number) { const b = a; return b }', []],
    ['a const in a block, under a parameter', 'function f(v: number, xs: number[]) { for (const x of xs) { const v = x; g(v) } }', ['v']],
    ['a const in a block, under a const', 'function f(xs: number[]) { const v = 1; if (v > 0) { const v = xs[0]; g(v) } }', ['v']],
    ['a const after the block of another', 'function f(xs: number[]) { if (xs.length > 0) { const v = 1; g(v) } const v = 2; g(v) }', ['v']],
    ['consts of two blocks', 'function f(x: number) { if (x > 0) { const v = 1; g(v) } else { const v = 2; g(v) } }', ['v']],
    ['items of two loops', 'function f(xs: number[]) { for (const v of xs) { g(v) } for (const v of xs) { g(v) } }', ['v']],
    ['the counter of a loop', 'function f(i: number) { for (let i = 0; i < 3; i++) { g(i) } }', ['i']],
    ['a const under the item of a loop', 'function f(xs: number[]) { for (const v of xs) { if (v > 0) { const v = 1; g(v) } } }', ['v']],
    ['a parameter of a callback, under a const', 'function f(xs: number[]) { const v = 1; return xs.map((v) => v + 1) }', ['v']],
    ['a parameter of a callback, after a block', 'function f(xs: number[]) { if (xs.length > 0) { const v = 1; g(v) } return xs.map((v) => v + 1) }', ['v']],
    ['the error of a catch, by a const in it', 'function f(xs: number[]) { try { g(1) } catch (e) { const e2 = 1; if (e2 > 0) { const e = 2; g(e) } } }', ['e']],
    ['a const of the module', 'const top = 1\nfunction f(xs: number[]) { for (const x of xs) { const top = x; g(top) } }', ['top']],
    ['a function of the module', 'function f(xs: number[]) { return xs.map((h) => h + 1) }\nfunction h(a: number) { return a }', ['h']],
    ['parameters of two functions', 'function f(a: number) { return a }\nfunction h(a: number) { return a }', []],
    ['parameters and consts of two callbacks', 'function f(xs: number[]) { return xs.map((v) => { const w = v; return w }).concat(xs.map((v) => { const w = v; return w })) }', []],
    ['a const of a callback and one after it', 'function f(xs: number[]) { const a = xs.map((x) => { const v = x; return v }); const v = 1; return a.length + v }', []],
  ])('%s', (_, source, names) => {
    const parsed = parsePyreon(`function g(n: number): void { console.log(n) }\n${source}`)
    expect([...hiddenNames(parsed)]).toEqual(names)
  })
})

describe('a name that is declared again', () => {
  const lines = (['swift', 'kotlin'] as const).map((target) => emitCorpus(CORPUS, target).code)
  /** The function `name` on a target, up to the next one. */
  const fn = (code: string, name: string): string => new RegExp(`^(?:func|fun) ${name}\\([\\s\\S]*?(?=^(?:func|fun) )`, 'm').exec(code)?.[0] ?? ''

  it.each(HIDDEN)('%s: the default stays', (name) => {
    expect(fn(lines[0]!, name)).toContain('?? 10')
    expect(fn(lines[1]!, name)).toContain('?: 10')
  })

  it.each(['once', 'apart'])('%s: the name means one thing, so the default goes', (name) => {
    expect(fn(lines[0]!, name)).toContain(`func ${name}(`)
    expect(fn(lines[0]!, name)).not.toContain('??')
    expect(fn(lines[1]!, name)).toContain(`fun ${name}(`)
    expect(fn(lines[1]!, name)).not.toContain('?:')
  })

  const names = caseNames(CORPUS)
  const web = runWeb(CORPUS)

  it('the web answers are what the cases claim', () => {
    expect(web).toEqual(['13', '14', '13', '16', '13 6', '13', '13', '15', '3', '3'])
  })

  it.runIf(canRunSwift())('Swift returns the web answers', () => {
    expect(mismatches(names, web, runSwift(CORPUS))).toEqual([])
  }, 180_000)

  it.runIf(canRunKotlinLite() || REQUIRED)('Kotlin returns the web answers', () => {
    expect(mismatches(names, web, runKotlinLite(CORPUS))).toEqual([])
  }, 300_000)
})

describe('a name of a component that is declared again', () => {
  const page = (body: string, before = ''): string => `import { signal } from '@pyreon/reactivity'
import { For } from '@pyreon/core'
import { Button, Stack, Text } from '@pyreon/primitives'
${before}
export function Page(props: { label: string; near: Rows; ys: (string | undefined)[]; onRun: (s: string) => void }) {
  const title = 'a'
  const count = signal(1)
  return <Stack>${body}</Stack>
}
`
  const emitted = (source: string): string[] => (['swift', 'kotlin'] as const).map((target) => transform(source, { target, filename: 'Page.tsx' }).code)

  it.each([
    ['a const, by the parameter of a row', '<For each={() => props.near.list} by={(row) => row}>{(title) => <Text>{title ?? "none"}</Text>}</For>'],
    ['a prop, by the parameter of a row', '<For each={() => props.near.list} by={(row) => row}>{(label) => <Text>{label ?? "none"}</Text>}</For>'],
    ['a const, by the parameter of a callback', '<Text>{props.near.list.map((title) => title ?? "none").join()}</Text>'],
    ['a signal, by the parameter of a callback', '<Text>{props.near.list.map((count) => count() ?? "none").join()}</Text>'],
    ['the props, by the parameter of a callback', '<Text>{props.near.list.map((props) => props.label ?? "none").join()}</Text>'],
    ['a prop, by a const of a handler', '<Button onPress={() => { const label = props.ys[0]; props.onRun(label ?? "none") }}>x</Button>'],
  ])('%s: the default stays', (_, body) => {
    const [swift, kotlin] = emitted(page(body))
    expect(swift).toContain('?? "none"')
    expect(kotlin).toContain('?: "none"')
  })

  it('what a plugin keeps, a store, has names too', () => {
    const source = (inner: string): string => `import { signal } from '@pyreon/reactivity'
import { defineStore } from '@pyreon/store'
export const useRows = defineStore('rows', () => {
  const size = signal(0)
  const fill = (ys: (number | undefined)[]) => { for (const y of ys) { const ${inner} = y; size.set(${inner} ?? 10) } }
  const read = () => { size.set(size() ?? 10) }
  return { size, fill, read }
})
`
    const defaults = (name: string): number[] => emitted(source(name)).map((code) => code.match(/\?[?:] 10/g)?.length ?? 0)
    expect(defaults('other')).toEqual([1, 1])
    expect(defaults('size')).toEqual([2, 2])
  })

  it('two handlers with a const of the same name do not hide each other', () => {
    const body = '<Button onPress={() => { const s = props.label; props.onRun(s ?? "none") }}>x</Button>'
    const [swift, kotlin] = emitted(page(body + body))
    expect(swift).not.toContain('??')
    expect(kotlin).not.toContain('?:')
  })
})
