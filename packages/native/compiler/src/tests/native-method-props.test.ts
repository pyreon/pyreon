// `{ send(text: string): void }` and `{ send: (text: string) => void }` are one type of props to TypeScript, so they are one
// component natively. The method was left out of it without a message, and its call stayed (#5929).
import { describe, expect, it } from 'vitest'
import { createModuleIndex } from '../module-index'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const TARGETS = ['swift', 'kotlin'] as const
type Target = (typeof TARGETS)[number]

const IMPORTS = `import { useNativeModule } from '@pyreon/hooks'
import { Button, Stack, Text } from '@pyreon/primitives'
import type { VNodeChild } from '@pyreon/core'
`

const SEND = `<Button onPress={() => props.send('a')}>Send</Button>`

/** By name: a file with `METHOD` where the member is, the member as a method, and as a property. */
const SHAPES: Record<string, { file: string; method: string; property: string }> = {
  'a type written in place': {
    file: `export function Form(props: { title: string; METHOD }) { return <Stack><Text>{props.title}</Text>${SEND}</Stack> }`,
    method: 'send(text: string): void',
    property: 'send: (text: string) => void',
  },
  'a type taken apart': {
    file: `export function Form({ title, send }: { title: string; METHOD }) { return <Button onPress={() => send(title)}>Send</Button> }`,
    method: 'send(text: string): void',
    property: 'send: (text: string) => void',
  },
  'an interface': {
    file: `interface FormProps { title: string; METHOD }
export function Form(props: FormProps) { return <Stack><Text>{props.title}</Text>${SEND}</Stack> }`,
    method: 'send(text: string): void',
    property: 'send: (text: string) => void',
  },
  'an interface with nothing else, below its component': {
    file: `export const Form = (props: FormProps) => ${SEND}
export interface FormProps { METHOD }`,
    method: 'send(text: string): void',
    property: 'send: (text: string) => void',
  },
  'a type alias': {
    file: `type FormProps = { METHOD }
export default function Form(props: FormProps) { return ${SEND} }`,
    method: 'send(text: string): void',
    property: 'send: (text: string) => void',
  },
  'an interface by another name, in Readonly': {
    file: `interface FormProps { title: string; METHOD }
type Props = FormProps
export function Form(props: Readonly<Props>) { return <Stack><Text>{props.title}</Text>${SEND}</Stack> }`,
    method: 'send(text: string): void',
    property: 'send: (text: string) => void',
  },
  'one that says what its `this` is': {
    file: `export function Form(props: { METHOD }) { return ${SEND} }`,
    method: 'send(this: void, text: string): void',
    property: 'send: (text: string) => void',
  },
  'an optional one': {
    file: `export function Form(props: { METHOD }) { return <Button onPress={() => props.send?.('a')}>Send</Button> }`,
    method: 'send?(text: string): void',
    property: 'send?: (text: string) => void',
  },
  'a name in quotes': {
    file: `export function Form(props: { METHOD }) { return ${SEND} }`,
    method: `'send'(text: string): void`,
    property: `'send': (text: string) => void`,
  },
  'one that returns a value': {
    file: `export function Price(props: { amount: number; METHOD }) { return <Text>{props.format(props.amount)}</Text> }`,
    method: 'format(amount: number): string',
    property: 'format: (amount: number) => string',
  },
  'one that renders': {
    file: `export function Row(props: { title: string; METHOD }) { return <Stack>{props.children(props.title)}</Stack> }
export function App() { return <Row title="a">{(title: string) => <Text>{title}</Text>}</Row> }`,
    method: 'children(title: string): VNodeChild',
    property: 'children: (title: string) => VNodeChild',
  },
  'one that a parent gives': {
    file: `export function Form(props: { METHOD }) { return ${SEND} }
export function App(props: { title: string }) { return <Form send={(text) => console.log(props.title + text)} /> }`,
    method: 'send(text: string): void',
    property: 'send: (text: string) => void',
  },
}

/** What `App.tsx` with `app` compiles to in an app that has `other.tsx` with `other` too. */
function acrossFiles(other: string, app: string, target: Target): { code: string; warnings: readonly string[] } {
  const files: Record<string, string> = { '/app/other.tsx': IMPORTS + other, '/app/App.tsx': IMPORTS + app }
  const moduleIndex = createModuleIndex({ readModule: (path) => files[path], compiledModules: Object.keys(files) })

  return transform(files['/app/App.tsx']!, { target, filename: '/app/App.tsx', moduleIndex })
}

/** The type of the props in one file and their component in the other. */
const ofAnotherFile = (member: string, target: Target): { code: string; warnings: readonly string[] } =>
  acrossFiles(
    `export interface FormProps { title: string; ${member} }`,
    `import type { FormProps } from './other'
export function Form(props: FormProps) { return <Stack><Text>{props.title}</Text>${SEND}</Stack> }`,
    target,
  )

/** A component that renders through a prop, and a file that gives it a function without types. */
const renderedByAnotherFile = (member: string, target: Target): { code: string; warnings: readonly string[] } =>
  acrossFiles(
    `export interface Row { title: string; isDone: boolean }
export function First(props: { row: Row; ${member} }) { return <Stack>{props.children(props.row)}</Stack> }`,
    `import { First } from './other'
export function App() { return <First row={{ title: 'a', isDone: true }}>{(row) => <Text>{row.isDone ? row.title : '-'}</Text>}</First> }`,
    target,
  )

/** A component that calls a function prop `pick` with a row, and a file that gives it one without types. */
const pickedInAnotherFile = (member: string, target: Target): { code: string; warnings: readonly string[] } =>
  acrossFiles(
    `export interface Row { n: number }
export function List(props: { row: Row; ${member} }) { return <Button onPress={() => props.pick(props.row)}>Pick</Button> }`,
    `import { signal } from '@pyreon/reactivity'
import { List } from './other'
export function App() { const sum = signal(0); return <Stack><Text>{sum()}</Text><List row={{ n: 1 }} pick={(row) => sum.set(sum() + row.n)} /></Stack> }`,
    target,
  )

const compile = (file: string, member: string, target: Target): { code: string; warnings: readonly string[] } => transform(IMPORTS + file.replace('METHOD', member), { target })

describe.each(TARGETS)('%s: a method in the props is a function property', (target) => {
  it.each(Object.keys(SHAPES))('%s', (name) => {
    const { file, method, property } = SHAPES[name]!
    const { code, warnings } = compile(file, method, target)
    expect(code).toBe(compile(file, property, target).code)
    expect(warnings).toEqual([])
    expect(code).toMatch(target === 'swift' ? /(?:let|var) (?:send|format|children): / : /\b(?:send|format|children): /)
  })

  it.runIf(target === 'swift' ? isSwiftcAvailable() : isKotlincAvailable())('all of them compile', () => {
    for (const [name, { file, method }] of Object.entries(SHAPES)) {
      const { code } = compile(file, method, target)
      const verdict = target === 'swift' ? validateSwiftWithStubs(code) : validateKotlin(code)
      expect(verdict.error ?? '', name).toBe('')
    }
  }, 300_000)

  it('a type of another file', () => {
    const { code, warnings } = ofAnotherFile('send(text: string): void', target)
    expect(code).toBe(ofAnotherFile('send: (text: string) => void', target).code)
    expect(warnings).toEqual([])
    expect(code).toContain(target === 'swift' ? 'send: (String) -> Void' : 'send: (String) -> Unit')
  })

  it('a component of another file that renders through one', () => {
    const { code, warnings } = renderedByAnotherFile('children(row: Row): VNodeChild', target)
    expect(code).toBe(renderedByAnotherFile('children: (row: Row) => VNodeChild', target).code)
    expect(warnings).toEqual([])
    expect(code).toContain('row.isDone')
  })

  it.each([
    ['the first of two signatures', 'pick(row: Row): void; pick(row: string): void'],
    ['a name in quotes', `'pick'(row: Row): void`],
    ['a name in quotes, as a property', `'pick': (row: Row) => void`],
    ['what its `this` is', 'pick(this: void, row: Row): void'],
  ])('the file that gives the function reads %s', (_label, member) => {
    const { code, warnings } = pickedInAnotherFile(member, target)
    expect(code).toBe(pickedInAnotherFile('pick: (row: Row) => void', target).code)
    expect(warnings).toEqual([])
    expect(code).toContain('pyreonAdd(sum, row.n)')
  })

  it('a type that names itself is no endless one', () => {
    expect(() => transform(`${IMPORTS}type Props = Readonly<Props>\nexport function Form(props: Props) { return ${SEND} }`, { target })).not.toThrow()
  })

  it('the methods of the app’s own native class are not props', () => {
    const file = `interface Sdk { ping(): void }
export function Scan() {
  const sdk = useNativeModule<Sdk>('Sdk')
  return <Button onPress={() => sdk.ping()}>Ping</Button>
}`
    const { code, warnings } = transform(IMPORTS + file, { target })
    expect(warnings).toEqual([])
    expect(code).not.toMatch(/(?:struct|class) Sdk/)
  })

  it('of two signatures with one name the first is used, and a warning says so', () => {
    const { code, warnings } = transform(`${IMPORTS}export function Form(props: { send(text: string): void; send(text: number): void; send(text: boolean): void }) { return ${SEND} }`, { target })
    expect(warnings).toEqual([expect.stringContaining('`send(…)` is declared more than once in one type.')])
    expect(code).toContain(target === 'swift' ? 'send: (String) -> Void' : 'send: (String) -> Unit')
    expect(code).not.toMatch(/send: \((?:Int|Double|Long)\)/)
  })
})
