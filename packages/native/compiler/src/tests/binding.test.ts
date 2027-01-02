/**
 * What a name in the parsed app stands for (`bindingOf`), read off the module that reaches the emitters: after every
 * rewriting of the source, every pass and every copy of the first-party plugins.
 */
import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { FIRST_PARTY_PLUGINS } from '../../../../../scripts/native-first-party-plugins'
import { type Binding, bindingOf, madeElement, madeIdentifier } from '../binding'
import { type CompilerPlugin, createCompiler } from '../index'
import { createModuleIndex } from '../module-index'
import type { ExprIR, TargetLanguage } from '../types'

const TARGETS = ['swift', 'kotlin'] as const

const root = mkdtempSync(join(tmpdir(), 'pyreon-binding-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

type Named = Extract<ExprIR, { kind: 'identifier' | 'jsx-element' | 'member' }>

/** Every name, element and member below `value`. */
function namedIn(value: unknown, found: Named[] = [], seen = new Set<unknown>()): Named[] {
  if (value === null || typeof value !== 'object' || seen.has(value)) return found
  seen.add(value)
  const { kind } = value as { kind?: unknown }
  if (kind === 'identifier' || kind === 'jsx-element' || kind === 'member') found.push(value as Named)
  for (const child of value instanceof Map ? value.values() : Object.values(value)) namedIn(child, found, seen)

  return found
}

/** Compile `source` and return what reaches the emitters. */
function namedNodes(source: string, target: TargetLanguage, filename?: string, compiledModules: readonly string[] = []): Named[] {
  let found: Named[] | undefined
  const probe: CompilerPlugin = {
    name: 'probe',
    apiVersion: 2,
    prepareIR(module) {
      found = namedIn([module.components, module.helperFns, module.moduleDecls, module.moduleItems])
      // Nothing after this step changes a binding, and the output is not asked for.
      throw new Error('read')
    },
  }
  const moduleIndex = createModuleIndex(compiledModules.length === 0 ? {} : { compiledModules })
  const compiler = createCompiler({ plugins: [...FIRST_PARTY_PLUGINS, probe] })
  try {
    compiler.transform(source, filename === undefined ? { target } : { target, filename, moduleIndex })
  } catch (error) {
    if (found === undefined) throw error
  }

  return found!
}

let projects = 0

/** The bindings of `App.tsx` among `files`, by the name the author wrote. */
function bindingsFor(target: TargetLanguage, files: Record<string, string>): { readonly dir: string; readonly of: (written: string) => Binding | undefined } {
  const dir = join(root, `p${projects++}`)
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  const found = namedNodes(files['App.tsx']!, target, join(dir, 'App.tsx'), Object.keys(files).map((name) => join(dir, name)))

  return { dir, of: (written) => found.map(bindingOf).find((binding) => binding?.written === written) }
}


const UI = `import { Stack, Text } from '@pyreon/primitives'\n`

describe.each(TARGETS)('%s: what a name stands for', (target) => {
  const bindings = (files: Record<string, string>) => bindingsFor(target, files)
  const inFile = (source: string) => bindings({ 'App.tsx': source }).of

  it('a package: the module that declares the export, whichever passes it on', () => {
    const of = inFile(`import { Stack as Box, Text } from '@pyreon/primitives'
import { signal as cell } from '@pyreon/store'
import { For, Show } from '@pyreon/core'
export function App() { const n = cell(1); return <Box><Show when={() => n() > 0}><Text>{n()}</Text></Show><For each={[1]} by={(i) => i}>{(i) => <Text>{i}</Text>}</For></Box> }`)
    expect(of('Box')).toEqual({ kind: 'package', module: '@pyreon/primitives', name: 'Stack', from: '@pyreon/primitives', written: 'Box' })
    expect(of('Show')).toEqual({ kind: 'package', module: '@pyreon/core', name: 'Show', from: '@pyreon/core', written: 'Show' })
    expect(of('n')).toEqual({ kind: 'local', at: expect.any(Number), written: 'n' })
  })

  it('the same export from every package that passes it on, also under another name', () => {
    const cases = [
      ['@pyreon/reactivity', 'batch', '@pyreon/reactivity', 'batch'],
      ['@pyreon/store', 'batch', '@pyreon/reactivity', 'batch'],
      ['@pyreon/meta', 'batch', '@pyreon/reactivity', 'batch'],
      ['@pyreon/format', 'setLocale', '@pyreon/ambient', 'setLocale'],
      // `@pyreon/reactivity` declares it for the packages alone: an app has it from this one.
      ['@pyreon/url-state', 'defineSearch', '@pyreon/url-state', 'defineSearch'],
      ['@pyreon/meta', 'defineSearch', '@pyreon/url-state', 'defineSearch'],
      ['@pyreon/preact-compat/signals', 'untracked', '@pyreon/reactivity', 'runUntracked'],
    ] as const
    for (const [from, exported, module, name] of cases) {
      const of = inFile(`${UI}import { ${exported} as given } from '${from}'\nfunction run() { given(1) }\nexport function App() { return <Text>a</Text> }`)
      expect(of('given'), from).toEqual({ kind: 'package', module, name, from, written: 'given' })
    }
  })

  it('a package read whole: the export behind `P.`, on the element and on the member', () => {
    const nodes = namedNodes(`import * as P from '@pyreon/primitives'\nimport * as F from '@acme/format'\nexport function App() { return <P.Stack><P.Text>{F.price(1)}</P.Text></P.Stack> }`, target)
    expect(bindingOf(nodes.find((n) => n.kind === 'jsx-element')!)).toEqual({ kind: 'package', module: '@pyreon/primitives', name: 'Stack', from: '@pyreon/primitives', written: 'P.Stack' })
    expect(bindingOf(nodes.find((n) => n.kind === 'member')!)).toEqual({ kind: 'package', module: '@acme/format', name: 'price', from: '@acme/format', written: 'F.price' })
  })

  it('an element without an import: the package of the one list, and nothing when it is not on it', () => {
    const of = inFile(`export function App() { return <Stack><Text>a</Text><Heading>b</Heading></Stack> }`)
    expect(of('Text')).toEqual({ kind: 'package', module: '@pyreon/primitives', name: 'Text', written: 'Text' })
    expect(of('Heading')).toEqual({ kind: 'free', written: 'Heading' })
  })

  it('an element without an import is the app\'s own where the file declares it', () => {
    const of = inFile(`export function Text(props: { size: number }) { return <Stack /> }\nexport function App() { return <Text size={1} /> }`)
    expect(of('Text')).toMatchObject({ kind: 'app', name: 'Text', is: 'component' })
  })

  it('an HTML tag, a global, a mistake and `arguments`', () => {
    const of = inFile(`${UI}function count(a: number) { return arguments.length }\nexport function App() { return <Stack><div /><Text>{Math.max(count(1), missing)}</Text></Stack> }`)
    expect(of('div')).toEqual({ kind: 'tag', written: 'div' })
    expect(of('Math')).toEqual({ kind: 'free', written: 'Math' })
    expect(of('missing')).toEqual({ kind: 'free', written: 'missing' })
    expect(of('arguments')).toEqual({ kind: 'free', written: 'arguments' })
  })

  it('the app: the file that declares it in the end, and what it is there', () => {
    const { dir, of } = bindings({
      'App.tsx': `${UI}import { Row as Line, total, useOpen, LIMIT } from './ui'
import Card from './Card'
import * as ui from './ui'
import { useCart } from './cart'
import { gone } from './gone'
export function App() {
  const cart = useCart()
  return <Stack><Line title="a" /><Card title="b" /><ui.Row title="c" /><Text>{total(LIMIT)}{gone}</Text><Text>{cart.store.count()}</Text></Stack>
}`,
      'ui/index.ts': `export * from './parts'\nexport { sum as total } from '../lib/math'\n`,
      'ui/parts.tsx': `${UI}export function Row(props: { title: string }) { return <Text>{props.title}</Text> }\nexport const LIMIT = 3\nexport function useOpen() { return true }\n`,
      'lib/math.ts': `export function sum(n: number): number { return n + 1 }\n`,
      'Card.tsx': `${UI}export default function Card(props: { title: string }) { return <Text>{props.title}</Text> }\n`,
      'cart.tsx': `import { defineStore, signal } from '@pyreon/store'\nexport const useCart = defineStore('cart', () => { const count = signal(0); return { count } })\n`,
    })
    expect(of('Line')).toEqual({ kind: 'app', file: join(dir, 'ui/parts.tsx'), name: 'Row', is: 'component', from: './ui', written: 'Line' })
    expect(of('ui.Row')).toEqual({ kind: 'app', file: join(dir, 'ui/parts.tsx'), name: 'Row', is: 'component', from: './ui', written: 'ui.Row' })
    expect(of('Card')).toEqual({ kind: 'app', file: join(dir, 'Card.tsx'), name: 'Card', is: 'component', from: './Card', written: 'Card' })
    expect(of('total')).toEqual({ kind: 'app', file: join(dir, 'lib/math.ts'), name: 'sum', is: 'function', from: './ui', written: 'total' })
    expect(of('LIMIT')).toEqual({ kind: 'app', file: join(dir, 'ui/parts.tsx'), name: 'LIMIT', is: 'value', from: './ui', written: 'LIMIT' })
    expect(of('useCart')).toEqual({ kind: 'app', file: join(dir, 'cart.tsx'), name: 'useCart', is: 'store', from: './cart', written: 'useCart' })
    expect(of('gone')).toEqual({ kind: 'app', file: undefined, name: 'gone', is: 'unknown', from: './gone', written: 'gone' })
  })

  it('a function or a value that the app only declares is of the native project, also in the file that imports it', () => {
    const { of } = bindings({
      'App.tsx': `${UI}import { ring } from './platform'
declare const vendor: { name: string }
function first(x: unknown) { return 1 }
export function App() { return <Stack><Text>{first(ring)}</Text><Text>{first(vendor)}</Text><Text>{first(first)}</Text></Stack> }`,
      'platform.ts': `export declare function ring(): void\n`,
    })
    expect(of('ring')).toMatchObject({ kind: 'app', is: 'function', from: './platform', native: true })
    expect(of('vendor')).toMatchObject({ kind: 'app', is: 'value', native: true })
    expect(of('first')).not.toHaveProperty('native')
  })

  it('a class, an enum and a type', () => {
    const { dir, of } = bindings({
      'App.tsx': `${UI}import { Money, Status, type Item } from './lib'
class Rate {}
function first(x: unknown) { return 1 }
export function App() { return <Stack><Text>{first(Money)}</Text><Text>{first(Status)}</Text><Text>{first(Item)}</Text><Text>{first(Rate)}</Text></Stack> }`,
      'lib.ts': `export class Money {}\nexport enum Status { Open = 'open' }\nexport type Item = { id: string }\n`,
    })
    const file = join(dir, 'lib.ts')
    expect(of('Money')).toEqual({ kind: 'app', file, name: 'Money', is: 'class', from: './lib', written: 'Money' })
    expect(of('Rate')).toEqual({ kind: 'app', file: join(dir, 'App.tsx'), name: 'Rate', is: 'class', written: 'Rate' })
    for (const name of ['Status', 'Item']) expect(of(name)).toEqual({ kind: 'app', file, name, is: 'type', from: './lib', written: name })
  })

  it('a request of an API client, also under the name that a constant of the file gives it', () => {
    const api = `import { createHttp } from '@pyreon/http'\nexport const api = createHttp({ baseUrl: 'https://example.com' })\nexport const getUser = api.endpoint('GET /users/:id')\nexport const fetchUser = getUser\n`
    const read = (names: string[]) => `function first(x: unknown) { return 1 }\nexport function App() { return <Stack>${names.map((name) => `<Text>{first(${name})}</Text>`).join('')}</Stack> }`
    const here = bindings({ 'App.tsx': `${UI}${api}const again = load\nconst load = getUser\n${read(['load', 'again', 'api'])}` })
    for (const name of ['load', 'again']) expect(here.of(name)).toEqual({ kind: 'app', file: join(here.dir, 'App.tsx'), name: 'getUser', is: 'endpoint', written: name })
    expect(here.of('api')).toMatchObject({ name: 'api', is: 'value' })
    const there = bindings({ 'App.tsx': `${UI}import * as net from './api'\nimport { fetchUser, getUser } from './api'\nconst load = getUser\n${read(['load', 'fetchUser', 'net.getUser'])}`, 'api.ts': api })
    expect(there.of('load')).toEqual({ kind: 'app', file: join(there.dir, 'api.ts'), name: 'getUser', is: 'endpoint', from: './api', written: 'load' })
    // The name of a function of the framework, which is another one in the parsed file.
    const named = bindings({ 'App.tsx': `${UI}import { useOnline } from './api'\nconst load = useOnline\n${read(['load'])}`, 'api.ts': api.replaceAll('getUser', 'useOnline') })
    expect(named.of('load')).toEqual({ kind: 'app', file: join(named.dir, 'api.ts'), name: 'useOnline', is: 'endpoint', from: './api', written: 'load' })
    // No call of these two is lowered as a request.
    for (const name of ['fetchUser', 'net.getUser']) expect(there.of(name)).toMatchObject({ kind: 'app', is: 'value' })
  })

  it('a function of the app with the name of one of the framework: the name its file has, in that file and in another one', () => {
    const files = {
      'App.tsx': `${UI}import { signal, useOnline, Label } from './lib'\nexport function App() { return <Stack><Label /><Text>{signal(2)}{String(useOnline())}</Text></Stack> }`,
      'lib.tsx': `${UI}export function useOnline() { return true }\nexport function signal(n: number): number { return n }\nexport function Label() { return <Text>{signal(1)}{String(useOnline())}</Text> }`,
    }
    const there = bindings(files)
    const here = bindings({ ...files, 'App.tsx': files['lib.tsx'] })
    for (const [name, is] of [['signal', 'function'], ['useOnline', 'hook']] as const) {
      expect(there.of(name)).toEqual({ kind: 'app', file: join(there.dir, 'lib.tsx'), name, is, from: './lib', written: name })
      expect(here.of(name)).toEqual({ kind: 'app', file: join(here.dir, 'App.tsx'), name, is, written: name })
    }
  })

  it.each(['./card', '..', '@/card', '~/card', '#card'])('a module of the app that cannot be read: %s', (from) => {
    const source = `import { Card } from '${from}'\nexport function App() { return <Card /> }`
    const unread = { kind: 'app', file: undefined, name: 'Card', is: 'unknown', from, written: 'Card' }
    expect(inFile(source)('Card')).toEqual(unread)
    // Also where the file itself is not on the disk.
    expect(bindingOf(namedNodes(source, target)[0]!)).toEqual(unread)
    expect(bindingOf(namedNodes(source, target, join(root, 'none', 'App.tsx'))[0]!)).toEqual(unread)
  })

  it('an app file that only passes a package on stands for the package', () => {
    const { of } = bindings({
      'App.tsx': `import { Box, Text } from './ui'\nexport function App() { return <Box><Text>a</Text></Box> }`,
      'ui.ts': `export { Stack as Box } from '@pyreon/primitives'\nexport * from '@pyreon/primitives'\n`,
    })
    expect(of('Box')).toEqual({ kind: 'package', module: '@pyreon/primitives', name: 'Stack', from: './ui', written: 'Box' })
    expect(of('Text')).toEqual({ kind: 'package', module: '@pyreon/primitives', name: 'Text', from: './ui', written: 'Text' })
  })

  it('a constant that only gives something another name stands for that', () => {
    const { dir, of } = bindings({
      'App.tsx': `import * as P from '@pyreon/primitives'
import { Table } from '@acme/table'
import { Card } from './Card'
const Column = P.Stack
const Rows = Table<{ id: string }>
const Tile = Card
let Other = Card
export function App() { return <Column><Rows /><Tile title="a" /><Other title="b" /></Column> }`,
      'Card.tsx': `${UI}export function Card(props: { title: string }) { return <Text>{props.title}</Text> }\n`,
    })
    expect(of('Column')).toMatchObject({ kind: 'package', module: '@pyreon/primitives', name: 'Stack' })
    expect(of('Rows')).toMatchObject({ kind: 'package', module: '@acme/table', name: 'Table' })
    expect(of('Tile')).toMatchObject({ kind: 'app', file: join(dir, 'Card.tsx'), name: 'Card', is: 'component' })
    // It can change.
    expect(of('Other')).toMatchObject({ kind: 'app', file: join(dir, 'App.tsx'), name: 'Other', is: 'value' })
  })

  it.each([
    ['a constant of itself', { 'App.tsx': `const own: any = own` }],
    ['a constant of what it holds', { 'App.tsx': `const own: any = own.get('a')` }],
    ['two constants of each other', { 'App.tsx': `const own: any = other\nconst other: any = own` }],
    ['two calls of each other', { 'App.tsx': `const own: any = other.a()\nconst other: any = own.b()` }],
    ['a member of the file itself', { 'App.tsx': `import * as me from './App'\nexport const own: any = me.own` }],
    ['constants of two files', { 'App.tsx': `import { own as other } from './b'\nexport const own: any = other`, 'b.tsx': `import { own as other } from './App'\nexport const own: any = other` }],
    ['two files that pass it on', { 'App.tsx': `import { own } from './a'`, 'a.tsx': `export { own } from './b'`, 'b.tsx': `export { own } from './a'` }],
    ['two files that pass everything on', { 'App.tsx': `import { own } from './a'`, 'a.tsx': `export * from './b'`, 'b.tsx': `export * from './a'` }],
  ])('names that lead back to themselves come to an end: %s', (_what, files) => {
    const { of } = bindings({ ...files, 'App.tsx': `${UI}${files['App.tsx']}\nexport function App() { return <Text>{String(own)}</Text> }` })
    expect(of('own')).toMatchObject({ kind: 'app' })
  })

  it('a name of the file hides an import, and an inner one hides both', () => {
    const nodes = namedNodes(`${UI}import { price } from '@acme/format'\nconst sizes = [1, 2]\nexport function App() { return <Text>{sizes.map((price) => price + 1).join(',')}{price(2)}</Text> }`, target)
    expect(nodes.filter((n) => n.kind === 'identifier' && n.name === 'price').map((n) => bindingOf(n)?.kind)).toEqual(['local', 'package'])
  })
})

describe.each(TARGETS)('%s: the name as the author wrote it', (target) => {
  const bindings = (files: Record<string, string>) => bindingsFor(target, files)

  it('stays beside a name that Swift or a hook of a package takes', () => {
    const source = `import { Stack, Text } from '@pyreon/primitives'
import { useOnline as useNet } from '@pyreon/hooks'
function Task(props: { title: string }) { return <Text>{props.title}</Text> }
export function App() { const net = useNet(); return <Stack><Task title="a" /><Text>{net() ? 'on' : 'off'}</Text></Stack> }`
    const { of } = bindings({ 'App.tsx': source })
    expect(of('Task')).toMatchObject({ kind: 'app', is: 'component', written: 'Task' })
    expect(of('net')).toEqual({ kind: 'local', at: expect.any(Number), written: 'net' })
  })

  it('stays when the props are taken apart, when the component is an arrow, and in Plain Mode', () => {
    for (const source of [
      `export const App = ({ cost, items }: { cost: number; items: number[] }) => <Text>{price(cost)}{items.map((it) => it + cost).join(',')}</Text>`,
      `export function App(props: { cost: number }) { let count = $state(0); return <Text>{price(count)}</Text> }`,
    ]) {
      const { dir, of } = bindings({ 'App.tsx': `${UI}import { price } from './lib'\n${source}`, 'lib.ts': `export function price(n: number): number { return n * 2 }\n` })
      expect(of('price'), source).toEqual({ kind: 'app', file: join(dir, 'lib.ts'), name: 'price', is: 'function', from: './lib', written: 'price' })
    }
  })

  it('stays in the lines a hook of another file brings along, and so do the paths of its imports', () => {
    const { dir, of } = bindings({
      'App.tsx': `${UI}import { useTotal } from './hooks/total'\nexport function App() {\n  const total = useTotal(2)\n  return <Text>{total}</Text>\n}`,
      'hooks/total.ts': `import { sum } from '../lib/math'\nexport function useTotal(n: number) { const base = sum(n); return base * 2 }\n`,
      'lib/math.ts': `export function sum(n: number): number { return n + 1 }\n`,
    })
    expect(of('sum')).toEqual({ kind: 'app', file: join(dir, 'lib/math.ts'), name: 'sum', is: 'function', from: '../lib/math', written: 'sum' })
    expect(of('base')).toEqual({ kind: 'local', at: expect.any(Number), written: 'base' })
  })
})

describe('a node of the compiler', () => {
  it('says that it is one, and which element of the app it is for', () => {
    expect(bindingOf(madeIdentifier('pyreonDateNow'))).toEqual({ kind: 'made', name: 'pyreonDateNow', written: 'pyreonDateNow' })
    const element = madeElement('Element', [], [])
    expect(bindingOf(madeElement('Stack', [], [], element))).toEqual({ kind: 'made', name: 'Stack', written: 'Element' })
  })

  it('is the only one that does: `undefined` is a mistake of the compiler, not an answer', () => {
    expect(bindingOf({ kind: 'literal', value: 1 })).toBeUndefined()
  })

  it('every name and every element of the golden sources has a binding when the emitters get them', () => {
    const repo = resolve(import.meta.dirname, '../../../../..')
    const files = globSync(['packages/*/*/native-golden/*.tsx', 'packages/native/compiler/src/{fixtures,golden-fixtures}/*.tsx', 'examples/native-*/src/**/*.tsx'], { cwd: repo })
    const missing = new Set<string>()
    const stopped = new Set<string>()
    /** What the emitters get. Nothing, when the build stops before them: the golden file holds the message of such a source. */
    const given = (file: string, target: TargetLanguage): Named[] => {
      try {
        return namedNodes(readFileSync(join(repo, file), 'utf8'), target, join(repo, file))
      } catch (error) {
        if (!String(error).includes('[Pyreon] ')) throw error
        stopped.add(file)

        return []
      }
    }
    let names = 0
    for (const file of files) {
      for (const target of TARGETS) {
        const nodes = given(file, target).filter((n) => n.kind !== 'member')
        names += nodes.length
        for (const node of nodes) if (bindingOf(node) === undefined) missing.add(`${file}: ${node.kind === 'identifier' ? node.name : `<${node.tag}>`}`)
      }
    }
    expect([...missing]).toEqual([])
    expect([...stopped].filter((file) => !file.includes('/native-golden/'))).toEqual([])
    expect(names).toBeGreaterThan(10_000)
  })
})
