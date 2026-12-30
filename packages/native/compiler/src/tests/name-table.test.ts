/** Every name of a file, beside what TypeScript's own checker says it means (`name-table-check.ts`). */
import { globSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseSync } from 'oxc-parser'
import { describe, expect, it } from 'vitest'
import { nameTable } from '../name-table'
import { compareNames } from './name-table-check'

const REPO = resolve(import.meta.dirname, '../../../../..')

/** One name for many things at once: every kind of scope, and every place that reads or declares a name. */
const EVERY_SCOPE = `import { Stack as Box, signal, type Color } from '@pyreon/primitives'
import * as P from '@pyreon/primitives'
import Def, { default as Also } from './x'
export { Later as Early }
export { type Shape, open }
const Later = 1, open = signal(true), $a = 1, a$ = 2, a_ = 3
interface Shape { n: number }
type Later2<T extends Shape = Shape> = { [K in keyof T]: T[K] extends infer U ? U : never }
enum Kind { A = 1, B = A + 1 }
const Kind2 = Kind.A
function Text(props: { signal: number; open?: typeof open }) { var hoisted = later(); if (props) { var deep = 1 } ; return <Box title={signal}><P.Stack a={deep}>{hoisted}{arguments.length}</P.Stack></Box>; function later() { return open } }
const f = (signal: number, { open: o = signal, ...rest }: Shape = { n: signal }) => { const Box = P.Text; return <Box {...rest}>{o}<Text signal={1} /></Box> }
const g = function named(x: number): number { return x > 0 ? named(x - 1) : x }
class Stack2 extends Array<Shape> { static [open.name] = 1; m<T>(this: Stack2, x: T): T { return x } }
for (const open of [1]) { console.log(open) } for (let i = 0, n = 2; i < n; i++) { const i2 = i; void i2 }
try { throw new Error('x') } catch ({ message }) { const m = message; void m } finally { void open }
switch (Kind2) { case 1: { const s = 1; void s; break } default: let t = 2; void t }
let v = 1; ({ v, w: v } = { v: 2, w: 3 }); [v] = [4]; v ||= 5; v++
label: for (;;) { break label }
const h = <T,>(x: T) => { type Shape = T; const y: Shape = x; return y as Color as unknown as Def }
export default function () { const React = 1; return <><Def /><Also.Part open={open} /><div>{React}{$a}{a$}{a_}</div></> }
declare const amb: string; void amb; void g; void h; void f; void document; void Unknown
namespace NS { export const q = 1; export const r = q }; void NS.r
const loop = [1].map((it) => it + ((it) => it)(2)); async function* gen() { for await (const it of loop) yield it }
function over(a: string): string; function over(a: number): string; function over(a: unknown): string { return String(a) }
if (v) { function inBlock() { return inBlock } void inBlock } const isT = (x: unknown): x is Shape => !!x; void isT
`

/** The sources that the native compiler reads, and its own. */
const SOURCES = ['packages/native/*/src/**/*.{ts,tsx}', 'packages/*/*/native-golden/*.tsx', 'packages/*/*/src/native-plugin/*.ts', 'examples/*/src/**/*.{ts,tsx}', 'packages/ui/*/src/**/*.{ts,tsx}']

describe('what a name of a file means', () => {
  it('is what TypeScript says, for every kind of scope', () => {
    const { names, differences } = compareNames('every-scope.tsx', EVERY_SCOPE)!
    expect(differences).toEqual([])
    expect(names).toBeGreaterThan(90)
  })

  it('is what TypeScript says, for the sources the native compiler reads', () => {
    let names = 0
    const differences: string[] = []
    for (const file of globSync(SOURCES, { cwd: REPO, exclude: ['**/node_modules/**', '**/lib/**', '**/dist/**'] })) {
      const compared = compareNames(file, readFileSync(join(REPO, file), 'utf8'))
      names += compared?.names ?? 0
      differences.push(...(compared?.differences ?? []))
    }
    expect(differences).toEqual([])
    expect(names).toBeGreaterThan(200_000)
  })

  it('is nothing for `arguments`, which no line declares', () => {
    const { program } = parseSync('a.ts', 'function f(a: number) { return arguments.length + a }')
    const said = nameTable(program).references.map((r) => [r.name, r.declaration?.kind])
    expect(said).toEqual([
      ['arguments', undefined],
      ['a', 'local'],
    ])
  })
})
