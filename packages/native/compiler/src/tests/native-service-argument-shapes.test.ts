// What a service method of a plugin takes, and how the source may write it: a struct as an object literal, a closure
// that gives one, a function by its name, whole numbers and fractions. What cannot be built stops the compile by name.

import { describe, expect, it } from 'vitest'
import { FIRST_PARTY_PLUGINS } from '../../../../../scripts/native-first-party-plugins'
import { createCompiler } from '../compiler'
import type { CompilerPlugin } from '../plugin-api'
import type { TypeIR } from '../types'

const TARGETS = ['swift', 'kotlin'] as const
type Target = (typeof TARGETS)[number]

const TEXT: TypeIR = { kind: 'string' }
const WHOLE: TypeIR = { kind: 'number' }
const FRACTION: TypeIR = { kind: 'number', float: true }
const NOTHING: TypeIR = { kind: 'undefined' }
const OPTIONS: TypeIR = { kind: 'typeRef', name: 'AcmeOptions', args: [] }
const taking = (params: readonly TypeIR[], returnType: TypeIR): TypeIR => ({ kind: 'function', params: params.map((type) => ({ type })), returnType })

const plugin: CompilerPlugin = {
  name: '@acme/thing',
  apiVersion: 2,
  modules: ['@acme/thing'],
  services: {
    useAcme: {
      swift: 'AcmeClient()',
      kotlin: ['val {id} = remember { AcmeClient() }'],
      methodParams: {
        configure: [{ type: OPTIONS }],
        connect: [{ type: TEXT }, { type: OPTIONS }],
        setRatio: [{ type: FRACTION }],
        provide: [{ type: taking([], OPTIONS) }],
        watch: [{ type: taking([TEXT, WHOLE], NOTHING) }],
      },
      structs: [
        {
          name: 'AcmeOptions',
          fields: [
            { name: 'name', type: TEXT },
            { name: 'size', type: WHOLE },
            { name: 'ratio', type: FRACTION, optional: true },
          ],
        },
      ],
    },
  },
}

const acme = createCompiler({ discovered: FIRST_PARTY_PLUGINS, plugins: [plugin] })

const TOP = `import { signal } from '@pyreon/reactivity'
import { defineStore } from '@pyreon/store'
import { Button } from '@pyreon/primitives'
import { useAcme } from '@acme/thing'
type AcmeOptions = { name: string; size: number }
function next(): number { console.log('n'); return 1 }
function label(): string { console.log('l'); return 'x' }
function loose(a: any, b: number): void { console.log(b) }
const seen = (name: string): void => { console.log(name) }
const untyped = (name) => { console.log(name) }
const wrong = (): string => 'x'
const useLog = defineStore('log', () => { const rows = signal(0); const note = (name: string) => { console.log(name) }; return { rows, note } })
`

/** What the press of a component runs, with `before` in its body. */
const emit = (call: string, target: Target, before = '') =>
  acme.transform(`${TOP}export function Panel() {\n  const acme = useAcme()\n  const n = signal(2)\n${before}\n  return <Button onPress={() => { ${call} }}>x</Button>\n}`, { target })

describe('an argument is built as the type that the method declares', () => {
  it.each<[name: string, call: string, before: string, swift: string, kotlin: string]>([
    ['an object', "acme.configure({ size: 1, name: 'a' })", '', 'acme.configure(AcmeOptions(name: "a", size: 1))', 'acme.configure(AcmeOptions(size = 1L, name = "a"))'],
    ['an object whose values run in the order written', 'acme.configure({ size: next(), name: label() })', '', 'let __arg0 = next(); let __arg1 = label(); return AcmeOptions(name: __arg1, size: __arg0) }()', 'AcmeOptions(size = next(), name = label())'],
    ['one value that runs, beside one that does not', "acme.configure({ size: next(), name: 'a' })", '', 'AcmeOptions(name: "a", size: next())', 'AcmeOptions(size = next(), name = "a")'],
    ['a constant with an object', 'acme.configure(options)', "  const options = { name: 'a', size: 1 }", 'acme.configure(options)', 'acme.configure(options)'],
    ['a fraction that is written out', "acme.configure({ name: 'a', size: 1, ratio: 1.5 })", '', 'ratio: 1.5', 'ratio = 1.5'],
    ['a whole number where a fraction is taken', 'acme.setRatio(2)', '', 'acme.setRatio(2.0)', 'acme.setRatio(2.0)'],
    ['a fraction where one is taken', 'acme.setRatio(2.5)', '', 'acme.setRatio(2.5)', 'acme.setRatio(2.5)'],
    ['a function that gives an object', "acme.provide(() => ({ name: 'a', size: 1 }))", '', 'acme.provide({ AcmeOptions(name: "a", size: 1) })', 'acme.provide({ AcmeOptions(name = "a", size = 1L) })'],
    ['a function that returns one', "acme.provide(() => { return { name: 'a', size: 1 } })", '', 'acme.provide({ AcmeOptions(name: "a", size: 1) })', 'acme.provide({ AcmeOptions(name = "a", size = 1L) })'],
    ['a function with fewer parameters', 'acme.watch((name) => { console.log(name) })', '', 'name, _ in', 'name, _ ->'],
    ['a function of the file', 'acme.watch(seen)', '', '{ __p0, __p1 in seen(__p0) }', '{ __p0, __p1 -> seen(__p0) }'],
    ['an action of a store', 'acme.watch(log.store.note)', '  const log = useLog()', 'note(__p0) }', 'note(__p0) }'],
    ['a function of the component, whose parameter gets its type', 'acme.watch(show)', '  const show = (name) => { console.log(name) }', '{ __p0, __p1 in show(__p0) }', '{ __p0, __p1 -> show(__p0) }'],
  ])('%s', (_name, call, before, swift, kotlin) => {
    const got = { swift: emit(call, 'swift', before), kotlin: emit(call, 'kotlin', before) }
    expect(got.swift.code).toContain(swift)
    expect(got.kotlin.code).toContain(kotlin)
  })
})

describe('what cannot be built stops the compile, and says how to write it', () => {
  it.each<[name: string, call: string, before: string, says: RegExp]>([
    ['a list spread out', 'acme.configure(...all)', "  const all = [{ name: 'a', size: 1 }]", /`acme\.configure\(…\)`: an argument is spread, .*Pass each argument on its own/],
    ['one argument too few', "acme.connect('x')", '', /it is passed 1 argument and declares 2/],
    ['one too many', "acme.setRatio(1, 2)", '', /it is passed 2 arguments and declares 1/],
    ['an object with another spread in it', "acme.configure({ ...{ size: 1 }, name: 'a' })", '', /the object literal has a spread, .*Write each field/],
    ['a function that does nothing, for one that gives an object', 'acme.provide(() => { console.log(1) })', '', /`AcmeOptions` is given a value the compiler cannot type as `AcmeOptions`/],
    ['a function that does something before', "acme.provide(() => { console.log(1); return { name: 'a', size: 1 } })", '', /a closure for `AcmeOptions` does more than return it.*Return the value directly/],
    ['a function of the file that gives something else', 'acme.provide(wrong)', '', /is not typed to return `AcmeOptions`.*Annotate its return type as `AcmeOptions`/],
    ['a function of the file without a type for its parameter', 'acme.watch(loose)', '', /has an untyped \(`any` \/ `unknown`\) parameter 1.*Annotate it as `string`, or write the closure at the call/],
    ['a value that is no function', 'acme.watch(n())', '', /a function is expected, and the value is not one the compiler can type as a function/],
  ])('%s', (_name, call, before, says) => {
    for (const target of TARGETS) expect(() => emit(call, target, before), target).toThrow(says)
  })
})
