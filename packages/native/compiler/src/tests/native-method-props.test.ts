// `{ send(text: string): void }` and `{ send: (text: string) => void }` are one type of props to TypeScript, so they are one
// component natively. The method was left out of it without a message, and its call stayed (#5929).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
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
  'an optional one': {
    file: `export function Form(props: { METHOD }) { return <Button onPress={() => props.send?.('a')}>Send</Button> }`,
    method: 'send?(text: string): void',
    property: 'send?: (text: string) => void',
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

const root = mkdtempSync(join(tmpdir(), 'pyreon-method-props-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

/** A component whose type of props is in another file, with `member` in it. */
function acrossFiles(member: string, target: Target): { code: string; warnings: readonly string[] } {
  const dir = mkdtempSync(join(root, 'app-'))
  mkdirSync(join(dir, 'src'))
  writeFileSync(join(dir, 'src/types.ts'), `export interface FormProps { title: string; ${member} }\n`)
  const file = join(dir, 'src/Form.tsx')
  const source = `${IMPORTS}import type { FormProps } from './types'
export function Form(props: FormProps) { return <Stack><Text>{props.title}</Text>${SEND}</Stack> }`
  writeFileSync(file, source)

  return transform(source, { target, filename: file })
}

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
    const { code, warnings } = acrossFiles('send(text: string): void', target)
    expect(code).toBe(acrossFiles('send: (text: string) => void', target).code)
    expect(warnings).toEqual([])
    expect(code).toContain(target === 'swift' ? 'send: (String) -> Void' : 'send: (String) -> Unit')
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
    const { code, warnings } = transform(`${IMPORTS}export function Form(props: { send(text: string): void; send(text: number): void }) { return ${SEND} }`, { target })
    expect(warnings).toEqual([expect.stringContaining('`send(…)` is declared more than once in one type.')])
    expect(code).toContain(target === 'swift' ? 'send: (String) -> Void' : 'send: (String) -> Unit')
    expect(code).not.toMatch(/send: \((?:Int|Double|Long)\)/)
  })
})
