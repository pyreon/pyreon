/**
 * A closure of a store or a model that reads one of its members. Both are classes in Swift, where a closure that can
 * be kept has to name the class it keeps: "reference to property 'n' in closure requires explicit use of 'self'".
 */
import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const SOURCE = `import { computed, signal } from '@pyreon/reactivity'
import { defineStore } from '@pyreon/store'
import { model } from '@pyreon/state-tree'
import { Button, Stack, Text } from '@pyreon/primitives'
function each(ns: number[], f: (n: number) => string): string { return ns.map(f).join() }
function later(f: () => void): void { f() }
export const useCount = defineStore('count', () => {
  const n = signal(1)
  const names = computed(() => each([1], (k) => 'a' + k + n()))
  const text = (k: number): string => 'h' + k + n()
  const texts = computed(() => each([1], (k) => text(k)))
  const reset = () => { n.set(9) }
  const run = () => { later(() => { n.set(2) }); setTimeout(() => { n.set(3) }, 10); setTimeout(reset, 10); later(reset) }
  const nested = () => { later(() => { later(() => { n.set(4) }) }) }
  const held = () => { const f = () => n(); const g = (k: number) => k + n(); return f() + g(1) }
  const given = (n: number): string => each([1], (k) => 'g' + k + n)
  const own = (): string => each([1], (k) => 'o' + k)
  return { n, names, text, texts, reset, run, nested, held, given, own }
})
export const steps = model({ state: { count: 0 } })
  .views((self) => ({ label: () => each([1], (n) => 'm' + n + self.count()) }))
  .actions((self) => ({ up: () => { self.count.set(1) }, soon: () => { setTimeout(() => self.up(), 5); setTimeout(self.up, 5); later(() => { self.count.set(self.count() + 1) }) } }))
  .create()
export function Page() {
  const { store } = useCount()

  return (
    <Stack>
      <Button onPress={() => { store.run(); store.nested(); steps.soon() }}>run</Button>
      <Text>{store.names()}{store.texts()}{store.held()}{store.given(1)}{store.own()}{steps.label()}</Text>
    </Stack>
  )
}`

describe('a closure of a store or a model that reads one of its members', () => {
  it('names the class it keeps', () => {
    const { code, warnings } = transform(SOURCE, { target: 'swift' })
    expect(warnings).toEqual([])
    for (const text of [
      '{ [self] k in "a" + String(k) + String(n) }', '{ [self] k in text(k) }', 'later({ [self] in n = 2 })', 'setTimeout(10, { [self] in n = 3 })', 'setTimeout(10, { [self] in reset() })',
      'later({ [self] in later({ [self] in n = 4 }) })', 'let f = { [self] in n }', 'let g = { [self] (k: Int) in',
      '{ [self] n in "m" + String(n) + String(count) }', 'setTimeout(5, { [self] in up() })', 'later({ [self] in count = ',
    ]) expect(code).toContain(text)
    // One that reads none is written as before, also where a parameter has the name of a member.
    for (const text of ['later(reset)', '{ k in "g" + String(k) + String(n) }', '{ k in "o" + String(k) }']) expect(code).toContain(text)
  })

  it.runIf(isSwiftcAvailable())('builds for iOS', () => {
    expect(validateSwiftWithStubs(transform(SOURCE, { target: 'swift' }).code)).toMatchObject({ ok: true })
  }, 600_000)

  it.runIf(isKotlincAvailable())('builds for Android', () => {
    expect(validateKotlin(transform(SOURCE, { target: 'kotlin' }).code)).toMatchObject({ ok: true })
  }, 600_000)
})
