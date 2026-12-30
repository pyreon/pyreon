// `canonicalizeNames` on the parsed file: which names it writes anew, which it leaves alone, and what the author hears.
// What the emitters make of it is in `hook-binding.test.ts` and `named-elements.test.ts`.

import { parseSync } from 'oxc-parser'
import { describe, expect, it } from 'vitest'
import { ParsedNames } from '../binding-resolve'
import { parsedBinding } from '../parsed-binding'
import { canonicalizeNames } from '../canonical-names'
import { authorsNames, isRuntimeName, ownName } from '../own-names'

const KNOWN = new Set(['signal', 'useOnline', 'useQuery'])
const isTaken = (name: string): boolean => KNOWN.has(name) || isRuntimeName(name)

type Node = Record<string, unknown> & { type: string; name?: string }

const isNode = (value: unknown): value is Node => typeof (value as Node | null)?.type === 'string'

/** Every node of `program`, in the order of the text. */
function nodesOf(value: unknown): Node[] {
  if (Array.isArray(value)) return value.flatMap(nodesOf)

  return isNode(value) ? [value, ...Object.values(value).flatMap(nodesOf)] : []
}

const isPackage = (module: string): boolean => module.startsWith('@pyreon/') || module === '@acme/toy'

function run(source: string, isFrom = (_name: string, module: string) => module.startsWith('@pyreon/'), unloadedOwner: (module: string) => string | undefined = () => undefined) {
  const { program } = parseSync('a.tsx', source, { sourceType: 'module', lang: 'tsx' })
  const names = new ParsedNames(program, source, undefined, undefined)
  const { warnings, ownNames } = canonicalizeNames(program, names, { names: KNOWN, isTaken, isFrom, isPackage, unloadedOwner })
  const nodes = nodesOf(program)

  return {
    warnings: warnings.map(authorsNames),
    ownNames,
    names,
    nodes,
    /** The names of the calls, in the order of the text. */
    calls: nodes.filter((n) => n.type === 'CallExpression').map(({ callee }) => (callee as Node).name),
    tags: nodes.filter((n) => n.type === 'JSXOpeningElement').map(({ name }) => (name as unknown as Node).name),
    identifiers: nodes.filter((n) => n.type === 'Identifier').map((n) => n.name),
  }
}

describe('an export of a Pyreon package has the name its package gives it', () => {
  it.each([
    ['a renamed import', `import { signal as cell } from '@pyreon/reactivity'\nexport const a = cell(1)`],
    ['a namespace', `import * as R from '@pyreon/reactivity'\nexport const a = R.signal(1)`],
    ['a constant', `import { signal } from '@pyreon/reactivity'\nconst cell = signal\nexport const a = cell(1)`],
    ['a constant of a constant', `import { signal as s } from '@pyreon/reactivity'\nconst b = s\nconst cell = b\nexport const a = cell(1)`],
    ['a constant of a constant that comes later', `import { signal } from '@pyreon/reactivity'\nconst cell = b\nconst b = c\nconst c = signal\nexport const a = cell(1)`],
    ['a constant of a namespace', `import * as R from '@pyreon/reactivity'\nconst cell = R.signal\nexport const a = cell(1)`],
    ['an import name in quotes', `import { "signal" as cell } from '@pyreon/reactivity'\nexport const a = cell(1)`],
  ])('%s', (_how, source) => {
    const { calls, warnings } = run(source)
    expect(calls).toEqual(['signal'])
    expect(warnings).toEqual([])
  })

  it('in an element, a type and a shorthand property too', () => {
    const { tags, identifiers, nodes } = run(`import * as P from '@pyreon/primitives'
import { useOnline as online, type Signal as S } from '@pyreon/reactivity'
export const all: S<P.StackProps> = { online }
export const view = <P.Stack><P.Text /></P.Stack>`)
    expect(tags).toEqual(['Stack', 'Text'])
    expect(identifiers.filter((name) => ['P', 'S', 'StackProps', 'Signal', 'useOnline'].includes(name!))).toEqual(expect.arrayContaining(['Signal', 'StackProps', 'useOnline']))
    const property = nodes.find((n) => n.type === 'Property')!
    expect([(property.key as Node).name, (property.value as Node).name, property.shorthand]).toEqual(['online', 'useOnline', false])
  })

  it('and an import that says where it is from', () => {
    const { nodes } = run(`import * as R from '@pyreon/reactivity'\nexport const a = R.signal(1)`)
    const imported = nodes.filter((n) => n.type === 'ImportSpecifier').map((n) => [(n.imported as Node).name, (n.local as Node).name])
    expect(imported).toEqual([['signal', 'signal']])
  })

  it('and keeps what the author wrote', () => {
    const { nodes, names } = run(`import * as R from '@pyreon/reactivity'\nimport { useOnline as net } from '@pyreon/hooks'\nexport const a = [R.signal(1), net()]`)
    const callees = nodes.filter((n) => n.type === 'CallExpression').map((n) => parsedBinding(n.callee as Node)?.written)
    expect(callees).toEqual(['R.signal', 'net'])
    expect(names.named('useOnline')).toMatchObject({ kind: 'package', name: 'useOnline', written: 'net' })
    expect(names.named('net')).toBeUndefined()
  })
})

describe('what the app declares under the name of an export', () => {
  const own = ownName('useOnline')

  it('is an own name wherever it is read, and a property of that name stays', () => {
    const { identifiers, ownNames } = run(`export function useOnline() { return 1 }
export const o = { useOnline: 1, [useOnline]: 2 }
export const m = o.useOnline
export const s = { useOnline }
export { useOnline as other }`)
    // The declaration, the computed key, the value of the shorthand and the exported local.
    expect(identifiers.filter((name) => name === own)).toHaveLength(4)
    // The two property keys and the member.
    expect(identifiers.filter((name) => name === 'useOnline')).toHaveLength(3)
    expect([...ownNames]).toEqual(['useOnline'])
  })

  it.each([
    ['a function', `function useOnline() { return 1 }`],
    ['a constant that is a function', `const useOnline = () => 1`],
    ['a constant that holds what a call gives', `const useOnline = make(2)`],
    ['a variable', `let useOnline = make(2)`],
  ])('is %s', (_what, declaration) => {
    const { calls, names } = run(`import { useOnline as useNet } from '@pyreon/hooks'\n${declaration}\nexport const a = [useNet(), useOnline()]`)
    expect(calls.filter((name) => name !== 'make')).toEqual(['useOnline', own])
    expect(names.named('useOnline')).toMatchObject({ kind: 'package', written: 'useNet' })
    expect(names.named(own)).toMatchObject({ kind: 'app', written: 'useOnline' })
  })

  it('counts in every scope, called or not', () => {
    const { calls, identifiers } = run(`import { signal } from '@pyreon/reactivity'
export const count = signal(1)
export const twice = (signal: (n: number) => number) => signal(2)
export const load = ({ signal }: { signal: AbortSignal }) => fetch('/a', { signal })`)
    expect(calls).toEqual(['signal', ownName('signal'), 'fetch'])
    // The parameter and its call, the part of the pattern and the value of the shorthand property.
    expect(identifiers.filter((name) => name === ownName('signal'))).toHaveLength(4)
  })

  it('counts for each export that the file imports, and for no other', () => {
    const source = `import { toast as notify } from '@pyreon/toast'\nexport const f = (toast: () => void, announce: () => void) => [toast(), announce(), notify()]`
    expect(run(source).calls).toEqual([ownName('toast'), 'announce', 'toast'])
    expect(run(source.replace(`{ toast as notify }`, '* as T').replace('notify()', 'T.toast()')).calls).toEqual([ownName('toast'), 'announce', 'toast'])
  })

  it('is no type and no member of an enum: the rest of the file reads them as they are', () => {
    const { identifiers, calls } = run(`import { signal as cell } from '@pyreon/reactivity'
type signal = 'a'
enum Kind { signal = 'a' }
export const a: signal = Kind.signal
export const n = cell(1)`)
    expect(identifiers).not.toContain(ownName('signal'))
    expect(calls).toEqual(['signal'])
  })

  it.each([
    ['another package', `import { useOnline } from 'x'`, '`useOnline` is imported from `x`'],
    ['a default export', `import useOnline from 'x'`, '`useOnline` is imported from `x`'],
    ['a package that does not have it', `import { useOnline } from '@pyreon/query'`, '`useOnline` is imported here as `useOnline` from `@pyreon/query`'],
  ])('from %s is named', (_where, line, message) => {
    const { calls, warnings } = run(`${line}\nexport const a = useOnline()`, (name, module) => name === 'useOnline' && module === '@pyreon/hooks')
    expect(calls).toEqual([own])
    expect(warnings).toEqual([expect.stringContaining(message)])
  })

  it('from a package whose plugin is not loaded names that package, once', () => {
    const { calls, warnings } = run(
      `import { useOnline, useQuery } from '@pyreon/query'\nexport const a = [useOnline(), useQuery()]`,
      () => false,
      () => '@pyreon/query',
    )
    expect(calls).toEqual([own, ownName('useQuery')])
    expect(warnings).toEqual([expect.stringContaining('`useOnline`, `useQuery` (from @pyreon/query) have NO native lowering in this compile')])
  })
})

describe('a constant that only gives something another name', () => {
  const statements = (source: string) => run(source).nodes[0]!.body as Node[]

  it('is gone, and what it names stands in its place', () => {
    const source = `function Card() { return null }\nconst Tile = Card, size = 1\nexport const Row = Card<string>\nexport const view = <Tile><Row /></Tile>`
    expect(run(source).tags).toEqual(['Card', 'Card'])
    expect(statements(source)).toHaveLength(3)
  })

  it.each([
    ['holds a value', `const a = 1\nconst b = a\nexport const c = b`],
    ['leads back to itself', `const A = B<string>\nconst B = A<string>\nexport const c = <A />`],
    ['is itself', `const A = A<string>\nexport const c = <A />`],
    ['names something that a function hides', `function sum() { return 1 }\nconst add = sum\nexport const f = (sum: number) => add() + sum`],
  ])('stays when it %s', (_what, source) => {
    expect(statements(source)).toHaveLength(source.split('\n').length)
  })
})

it('a file without any of it is left as it is', () => {
  const source = `import { Stack } from '@pyreon/primitives'\nexport const view = <Stack>{useOnline()}</Stack>`
  const { program } = parseSync('a.tsx', source, { sourceType: 'module', lang: 'tsx' })
  const before = JSON.stringify(program)
  const names = new ParsedNames(program, source, undefined, undefined)
  expect(canonicalizeNames(program, names, { names: KNOWN, isTaken, isFrom: () => true, isPackage, unloadedOwner: () => undefined }).warnings).toEqual([])
  expect(JSON.stringify(program)).toBe(before)
})
