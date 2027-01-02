// #5310: a strict nil comparison means the same in a condition as in a value. Where the value may hold the nil that is
// not asked for, it is a named error in every position; asking for both nils of one value is the loose test.
import { describe, expect, it } from 'vitest'
import { createCompiler } from '../compiler'
import type { CompilerPlugin } from '../plugin'
import { canRunKotlinLite, canRunSwift, caseNames, emitCorpus, mismatches, runKotlinLite, runSwift, runWeb } from './differential-harness'
import { transform } from './first-party-plugins'

const TARGETS = ['swift', 'kotlin'] as const
const STRICT = /`[=!]==` compares .* not strictly equal/

/** Every place a condition stands, around the comparison `c` of the parameter `d`. */
const POSITIONS: Record<string, (c: string) => string> = {
  'a ternary': (c) => `return ${c} ? 'yes' : 'no'`,
  'a ternary that reads the value': (c) => `return ${c} ? 'x' : 'y' + (d ?? 'z')`,
  'a coalescing ternary': (c) => `return ${c} ? (d ?? 'n') : 'z'`,
  'an early return': (c) => `if (${c}) return 'yes'; return 'no'`,
  'an if with an else': (c) => `let r = ''; if (${c}) { r = 'yes' } else { r = 'other' } return r`,
  'the left of &&': (c) => `return ${c} && 1 < 2 ? 'yes' : 'no'`,
  'the left of ||': (c) => `return ${c} || 2 < 1 ? 'yes' : 'no'`,
  'a compound guard': (c) => `if (${c} || 2 < 1) return 'yes'; return 'no'`,
  'a negation': (c) => `return !(${c}) ? 'yes' : 'no'`,
  'a while': (c) => `let i = 0; while (${c}) { i = i + 1; if (i > 2) break } return String(i)`,
  'a value': (c) => `const v = ${c}; return String(v)`,
}

const rows = (types: readonly string[], comparisons: readonly string[]): [string, string][] =>
  types.flatMap((type) =>
    comparisons.flatMap((c) => Object.entries(POSITIONS).map(([where, body]): [string, string] => [`d: ${type}, \`${c}\` in ${where}`, `export function f(d: ${type}): string { ${body(c)} }`])),
  )

describe('a strict nil test of a value that may hold the other nil is refused in every condition (#5310)', () => {
  it.each([
    ...rows(['string | null | undefined'], ['d === null', 'd === undefined', 'd !== null', 'undefined !== d']),
    ...rows(['string | undefined'], ['d === null']),
    ...rows(['string | null'], ['d !== undefined']),
  ])('%s', (_name, src) => {
    for (const target of TARGETS) expect(() => transform(src, { target }), target).toThrow(STRICT)
  })

  it.each([
    ['an optional field that may be null', 'type P = { a?: string | null }\nexport function f(p: P): string { return p.a === null ? "n" : "v" }'],
    ['an optional parameter that may be null', 'export function f(d?: string | null): string { if (d === undefined) return "u"; return "v" }'],
    ['a result of find', 'export function f(xs: string[]): string { return xs.find((x) => x === "a") === null ? "n" : "v" }'],
    ['one nil, then the other', 'export function f(d: string | null | undefined): string { if (d === null) return "n"; if (d === undefined) return "u"; return d }'],
    ['both nils, of two calls', 'function next(): string | null | undefined { return null }\nexport function f(): string { return next() === null || next() === undefined ? "nil" : "v" }'],
    ['both nils, with a call between them', 'let n = 0\nfunction next(): boolean { n = n + 1; return false }\nexport function f(d: string | null | undefined): string { return d === null || next() || d === undefined ? "nil" : "v" }'],
    ['both nils, of two values', 'export function f(a: string | null | undefined, b: string | null | undefined): string { return a === null || b === undefined ? "nil" : "v" }'],
  ])('%s', (_name, src) => {
    for (const target of TARGETS) expect(() => transform(src, { target }), target).toThrow(STRICT)
  })
})

const RUN = `const on = true
type P = { a?: string | null; b?: string; c: string | null }
function either(n: number): string | null | undefined { if (n > 5) { return 'v' } return n > 3 ? null : undefined }
function or(d: string | null | undefined): string { return d === null || d === undefined ? 'nil' : d }
function and(d: string | null | undefined): string { if (d !== undefined && null !== d) { return d } return 'nil' }
function guard(d: string | null | undefined): string { if (d === undefined || d === null) return 'nil'; return d.toUpperCase() }
function chain(d: string | null | undefined, b: boolean): string { return b && d !== null && d !== undefined ? 'v' : 'no' }
function between(d: string | null | undefined): string { return d === null || d === 'v' || d === undefined ? 'nil or v' : d }
function orValue(d: string | null): string { return d === null || d === 'v' ? 'nil or v' : d }
function orFlag(d: string | null, b: boolean): string { return d === null || b ? 'nil or on' : d.toUpperCase() }
function orField(p: P): string { return p.b === undefined || p.b === 'v' ? 'nil or v' : p.b }
function orThree(d: string | null, b: boolean): string { return d === null || d === 'v' || !b ? 'none' : d }
function orFour(d: string | null, b: boolean): string { return d === null || d === 'v' || d === 'z' || !b ? 'none' : d.toUpperCase() }
function andThree(d: string | null, b: boolean): string { return d !== null && d !== 'v' && b ? d : 'none' }
function betweenAnd(d: string | null | undefined, b: boolean): string { return d !== undefined && b && d !== null ? d : 'no' }
function field(p: P): string { return p.a !== undefined && p.a !== null ? 'v' : 'nil' }
function negated(d: string | null | undefined): string { return !(d === null || d === undefined) ? 'v' : 'nil' }
function undef(d: string | undefined): string { if (d === undefined) return 'u'; return d }
function nul(d: string | null): string { return d !== null ? d : 'n' }
export function c_or(): string { return or(either(9)) + or(either(4)) + or(either(1)) }
export function c_and(): string { return and(either(9)) + and(either(4)) + and(either(1)) }
export function c_guard(): string { return guard(either(9)) + guard(either(4)) + guard(either(1)) }
export function c_chain(): string { return chain(either(9), on) + chain(either(4), on) + chain(either(9), !on) }
export function c_between(): string { return between(either(9)) + between('w') + between(either(4)) + between(either(1)) }
export function c_orValue(): string { return orValue('v') + orValue('w') + orValue(null) }
export function c_orFlag(): string { return orFlag('w', on) + orFlag('w', !on) + orFlag(null, !on) }
export function c_orField(): string { return orField({ b: 'v', c: null }) + orField({ b: 'w', c: null }) + orField({ c: null }) }
export function c_orThree(): string { return [orThree('v', on), orThree('w', on), orThree('w', !on), orThree(null, on)].join() }
export function c_orFour(): string { return [orFour('v', on), orFour('w', on), orFour('z', on), orFour('w', !on), orFour(null, on)].join() }
export function c_andThree(): string { return [andThree('v', on), andThree('w', on), andThree('w', !on), andThree(null, on)].join() }
export function c_betweenAnd(): string { return betweenAnd(either(9), on) + betweenAnd(either(9), !on) + betweenAnd(either(4), on) + betweenAnd(either(1), on) }
export function c_field(): string { return field({ a: 'x', c: null }) + field({ a: null, c: null }) + field({ c: null }) }
export function c_negated(): string { return negated(either(9)) + negated(either(4)) + negated(either(1)) }
export function c_undefined(): string { return undef('a') + undef(undefined) }
export function c_null(): string { return nul('a') + nul(null) }
`

describe('a nil test that does not ask which nil gives the web result', () => {
  const names = caseNames(RUN)
  const web = runWeb(RUN)
  it('the web gives these values, and neither target warns', () => {
    expect(Object.fromEntries(names.map((n, i) => [n, web[i]]))).toEqual({
      c_or: 'vnilnil', c_and: 'vnilnil', c_guard: 'Vnilnil', c_chain: 'vnono', c_between: 'nil or vwnil or vnil or v', c_orThree: 'none,w,none,none', c_orFour: 'none,W,none,none,none', c_andThree: 'none,w,none,none', c_betweenAnd: 'vnonono', c_orValue: 'nil or vwnil or v', c_orFlag: 'nil or onWnil or on', c_orField: 'nil or vwnil or v', c_field: 'vnilnil', c_negated: 'vnilnil', c_undefined: 'au', c_null: 'an',
    })
    for (const target of TARGETS) expect(emitCorpus(RUN, target).warnings, target).toEqual([])
  })
  it.runIf(canRunSwift())('Swift', { timeout: 120_000 }, () => expect(mismatches(names, web, runSwift(RUN))).toEqual([]))
  it.runIf(canRunKotlinLite())('Kotlin', { timeout: 120_000 }, () => expect(mismatches(names, web, runKotlinLite(RUN))).toEqual([]))

  it('Swift reads the value past a nil test that `||` joins to another', () => {
    const { code } = transform("export function f(d: string | null): string { return d === null || d === 'v' ? 'x' : d }", { target: 'swift' })
    expect(code).toContain('(d.map { d in d == "v" ? "x" : d } ?? "x")')
  })

  it.each([
    ['`||`', "d === null || d === '' || !b ? '-' : d", 'd in d == "" || !b ? "-" : d'],
    ['`&&`', "d !== null && d !== 'v' && b ? d : '-'", 'd in d != "v" && b ? d : "-"'],
  ])('and past the first of three tests that %s joins', (_name, ternary, inner) => {
    const { code } = transform(`export function f(d: string | null, b: boolean): string { return ${ternary} }`, { target: 'swift' })
    expect(code).toContain(inner)
  })

  it.each([
    ['a signal of the component', "const s = signal<string | null | undefined>(null); return <Text>{s() === null || s() === undefined ? 'none' : 'v'}</Text>"],
    ['a computed', "const s = signal<string | null | undefined>(null); const c = computed(() => s()); return <Text>{c() !== null && c() !== undefined ? 'v' : 'none'}</Text>"],
    ['a stored value', "const s = useStorage<string | null | undefined>('s', null); return <Text>{s() === null || s() === undefined ? 'none' : 'v'}</Text>"],
    ['a stored value, with another test between', "const s = useStorage<string | null | undefined>('s', null); return <Text>{s() === null || s() === 'x' || s() === undefined ? 'none' : 'v'}</Text>"],
    ['a signal of the module', "return <Text>{top() !== undefined && top() !== null ? 'v' : 'none'}</Text>"],
  ])('both nils of %s are one test', (_name, body) => {
    const src = `import { computed, signal } from '@pyreon/reactivity'\nimport { useStorage } from '@pyreon/storage'\nimport { Text } from '@pyreon/primitives'\nconst top = signal<string | null | undefined>(null)\nexport function A() { ${body} }`
    for (const target of TARGETS) expect(transform(src, { target }).warnings, target).toEqual([])
  })
  it.each([
    ['a query', "useQuery<string>(() => ({ queryKey: ['a'], queryFn: async () => (await fetch('https://e.dev/a')).json() }))"],
    ['an infinite query', "useInfiniteQuery<Page>(() => ({ queryKey: ['a'], queryFn: ({ pageParam }) => fetch(`https://e.dev/a?c=${pageParam}`), initialPageParam: '0', getNextPageParam: (last) => last.cursor }))"],
    ['a mutation', 'useMutation<string>(save.mutation())'],
    ['a list of a feature', 'Todo.useList()'],
    ['an item of a feature', "Todo.useById('1')"],
    ['a mutation of a feature', 'Todo.useCreate()'],
  ])('the error of %s is `undefined` while there is none, as on the web', (_name, call) => {
    const src = (test: string): string => `import { defineFeature } from '@pyreon/feature'\nimport { createHttp } from '@pyreon/http'\nimport { useInfiniteQuery, useMutation, useQuery } from '@pyreon/query'\nimport { Text } from '@pyreon/primitives'\nconst api = createHttp({ baseUrl: 'https://e.dev' })\nconst save = api.endpoint('POST /save')\nexport const Todo = defineFeature({ name: 'todo', schema: { id: 'string', title: 'string' }, api: 'https://e.dev/todos' })\ntype Page = { cursor: string }\nexport function A() { const q = ${call}; return <Text>{${test} ? 'ok' : 'failed'}</Text> }`
    for (const target of TARGETS) {
      expect(() => transform(src('q.error() === undefined'), { target }), target).not.toThrow()
      expect(() => transform(src('q.error() === null'), { target }), target).toThrow(STRICT)
      expect(() => transform(src('q.data() === undefined'), { target }), target).not.toThrow()
      // Both nils of it are one test, as for a signal.
      expect(() => transform(src('q.error() !== null && q.error() !== undefined'), { target }), target).not.toThrow()
      expect(() => transform(src('q.error() === undefined || q.isPending() || q.error() === null'), { target }), target).not.toThrow()
    }
  })
  it('`onSettled` is handed `null` as its error when nothing failed, as on the web', () => {
    const src = (test: string): string => `import { createHttp } from '@pyreon/http'\nimport { useMutation } from '@pyreon/query'\nimport { signal } from '@pyreon/reactivity'\nimport { Button } from '@pyreon/primitives'\nconst api = createHttp({ baseUrl: 'https://e.dev' })\nconst save = api.endpoint('POST /save')\nexport function A() { const s = signal(''); const q = useMutation({ mutationFn: (v: { t: string }) => save({ json: v }) }); return <Button onPress={() => q.mutate({ t: 'x' }, { onSettled: (data, error) => { s.set(${test} ? 'a' : 'b') } })}>x</Button> }`
    for (const target of TARGETS) {
      expect(transform(src('error === null'), { target }).warnings, target).toEqual([])
      expect(() => transform(src('error === undefined'), { target }), target).toThrow(STRICT)
    }
  })
  it('a parameter named like the signal is not the signal', () => {
    const src = `import { signal } from '@pyreon/reactivity'\nconst top = signal<string | null | undefined>(null)\nexport function f(top: () => string | null | undefined): string { return top() === null || top() === undefined ? 'nil' : 'v' }`
    for (const target of TARGETS) expect(() => transform(src, { target }), target).toThrow(STRICT)
  })
})

describe('a refusal names the file, the line and the column of what it refuses', () => {
  const page = (body: string): string => `import { computed, signal } from '@pyreon/reactivity'\nimport { Button, Stack, Text } from '@pyreon/primitives'\nimport { Show } from '@pyreon/core'\nconst top = signal<string | null | undefined>(null)\nexport function A() {\n${body}\n}`
  it.each([
    ['a child', page("  return (\n    <Stack>\n      <Text>{top() === null ? 'a' : 'b'}</Text>\n    </Stack>\n  )"), '8:14'],
    ['a view that is chosen', page('  return (\n    <Stack>\n      {top() === null ? <Text>a</Text> : <Text>b</Text>}\n    </Stack>\n  )'), '8:8'],
    ['an early return', page('  if (top() === null) return <Text>a</Text>\n  return <Text>b</Text>'), '6:7'],
    ['the condition of a component', page('  return (\n    <Show when={() => top() === null}>\n      <Text>a</Text>\n    </Show>\n  )'), '7:23'],
    ['a handler', page("  return (\n    <Button\n      onPress={() => {\n        if (top() === null) top.set('x')\n      }}\n    >go</Button>\n  )"), '9:13'],
    ['a computed', page("  const none = computed(() => top() === null)\n  return <Text>{none() ? 'a' : 'b'}</Text>"), '6:31'],
    ['a function', 'export function f(d: string | null | undefined): number {\n  let i = 0\n  while (d === null) { i = i + 1 }\n  return i\n}', '3:10'],
    ['text', 'export function f(d: string | null | undefined): string {\n  return `v ${d}`\n}', '2:15'],
    ['a number', 'export function f(d: string | null | undefined): number {\n  return Number(d)\n}', '2:17'],
  ])('%s', (_name, src, at) => {
    for (const target of TARGETS) {
      expect(() => transform(src, { target, filename: '/app/App.tsx' }), target).toThrow(`[Pyreon] /app/App.tsx:${at}: Native compiler backend "${target}" failed in emit: [Pyreon] `)
      expect(() => transform(src, { target }), target).toThrow(`[Pyreon] input.tsx:${at}: `)
    }
  })

  it('any other error names the innermost expression', () => {
    const fail = (): never => { throw new Error('no lowering') }
    const measure: CompilerPlugin = {
      name: 'measure', apiVersion: 2,
      callExprs: (site) => ((site.callee as { name?: string }).name === 'measure' ? { type: 'measure', args: [] } : undefined),
      exprs: { measure: { swift: fail, kotlin: fail } },
    }
    const compiler = createCompiler({ plugins: [measure] })
    const src = 'export function f(): number {\n  const n = 1 + measure()\n  return n\n}'
    for (const target of TARGETS) expect(() => compiler.transform(src, { target, filename: '/app/a.tsx' }), target).toThrow(`[Pyreon] /app/a.tsx:2:17: Native compiler backend "${target}" failed in emit: no lowering`)
  })

  it('one that no expression threw names the file', () => {
    const compiler = createCompiler({ plugins: [{ name: 'other', apiVersion: 2, backends: [{ target: 'other', emit: () => { throw new Error('no emit') } }] }] })
    expect(() => compiler.transform('export const a = 1', { target: 'other', filename: '/app/a.tsx' })).toThrow('[Pyreon] /app/a.tsx: Native compiler plugin "other" backend "other" failed in emit: no emit')
  })
})
