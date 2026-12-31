// `const fmt = label; fmt(1)`: a function value keeps no default parameters natively, so a call that leaves one out has a
// named error. The name in the call and the name it was given are the ones in scope there, as in TypeScript.
import { describe, expect, it } from 'vitest'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const HEAD = `import { signal } from '@pyreon/reactivity'
import { defineStore } from '@pyreon/store'
import { Button, Text } from '@pyreon/primitives'
function label(n: number, unit = 'kg'): string { return n + unit }
function use(fmt: (n: number) => string): string { return fmt(3) }
`

const FULL = `export function Full() { const fmt = label; return <Text>{fmt(1, 'g')}</Text> }\n`

/** `fmt` and `label` are other functions here than the ones of the file. */
const OTHERS: Readonly<Record<string, string>> = {
  'a constant of another component': "export function Other() { const fmt = (n: number): string => 'n' + n; return <Text>{fmt(2)}</Text> }",
  'a parameter': "export function Param() { return <Text>{use((n) => `x${n}`)}</Text> }",
  'a function of the component, given a name': "export function Local() { const label = (): string => 'own'; const show = label; return <Text>{show()}</Text> }",
  'a function of the component, called': 'export function Own() { const fmt = (): string => use((n) => `${n}`); return <Text>{fmt()}</Text> }',
  'a parameter, given a name': "function shown(label: (n: number) => string, unit = 'kg'): string { const fmt = label; return fmt(1) + unit }\nexport function Given() { return <Text>{shown((n) => `y${n}`)}</Text> }",
  'a loop in a handler': "export function Loop() { return <Button onPress={() => { const all: (() => void)[] = [() => { console.log('a') }]; for (const fmt of all) { fmt() } }}>x</Button> }",
  'a constant of a block': "export function Block() { return <Button onPress={() => { const fmt = label; console.log(fmt(1, 'g')); if (use((n) => `${n}`) === '3') { const fmt = (): string => 'b'; console.log(fmt()) } }}>x</Button> }",
  'an action of a store': "const useA = defineStore('a', () => { const n = signal(0); const label = () => { n.set(1) }; const go = () => { const f = label; f() }; return { n, label, go } })\nexport function Store() { return <Text>{useA().store.n()}{label(1)}</Text> }",
}

/** `label` of the file, by another name. */
const SAME: Readonly<Record<string, string>> = {
  'in a component': 'export function A() { const fmt = label; return <Text>{fmt(1)}</Text> }',
  'in a handler of the component': 'export function A() { const fmt = label; return <Button onPress={() => { console.log(fmt(1)) }}>x</Button> }',
  'in a store action': "const useA = defineStore('a', () => { const n = signal(''); const go = () => { const fmt = label; n.set(fmt(1)) }; return { n, go } })\nexport function A() { return <Text>{useA().store.n()}</Text> }",
  'beside another function of the name': `${OTHERS['a constant of another component']}\nexport function A() { const fmt = label; return <Text>{fmt(1)}</Text> }`,
}

describe('a call through a function value that leaves a default out', () => {
  it.each(Object.entries(SAME))('is named: %s', (_, source) => {
    for (const target of ['swift', 'kotlin'] as const) {
      expect(() => transform(HEAD + source, { target })).toThrow('`fmt(…)` calls `label` through a function value with 1 of its 2 arguments')
    }
  })

  it.each(Object.entries(OTHERS))('is no error for another function: %s', (_, source) => {
    for (const target of ['swift', 'kotlin'] as const) expect(transform(HEAD + FULL + source, { target }).warnings).toEqual([])
  })

  it('a constant of the file is the function itself, so its defaults apply', () => {
    const source = `${HEAD}const fmt = label\nexport function A() { return <Text>{fmt(1)}</Text> }`
    for (const [target, call] of [['swift', 'label(1)'], ['kotlin', 'label(1L)']] as const) {
      const { code, warnings } = transform(source, { target })
      expect(warnings).toEqual([])
      expect(code).toContain(call)
    }
  })

  it('all of the others build', () => {
    const source = HEAD + FULL + Object.values(OTHERS).join('\n')
    expect([validateSwiftWithStubs(transform(source, { target: 'swift' }).code).error ?? '', validateKotlin(transform(source, { target: 'kotlin' }).code).error ?? '']).toEqual(['', ''])
  }, 240_000)
})
