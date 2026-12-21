/**
 * #5212 review: a computed over a `@pyreon/validate` result (`const r = Pet.parse(x); return r.ok ? r.value.name : '-'`)
 * is typed through the schema's native struct (`ModuleItemTyping.structs`), so Swift does not type it `Any` (and no
 * warning names correct code). Parse and safeParse, nested fields, a number field, both targets, compiled.
 */
import { describe, expect, it } from 'vitest'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'

const app = (schema: string, body: string, render: string): string => `import { computed } from '@pyreon/reactivity'
import { Text } from '@pyreon/primitives'
import { s } from '@pyreon/validate'
const Pet = ${schema}
export function App() {
  const n = computed(() => { ${body} })
  return <Text>{${render}}</Text>
}
`

const FLAT = `s.object({ name: s.string() })`
const NESTED = `s.object({ name: s.string(), owner: s.object({ city: s.string(), age: s.number(), visits: s.number().int() }) })`
const NESTED_VALUE = `{ name: 'x', owner: { city: 'Brno', age: 3.5, visits: 2 } }`

const cases: { label: string; source: string; swift: string; kotlinRead: string }[] = [
  { label: 'parse, a field', source: app(FLAT, `const r = Pet.parse({ name: 'x' }); return r.ok ? r.value.name : '-'`, 'n()'), swift: 'String', kotlinRead: 'r.value.name' },
  { label: 'safeParse, a field', source: app(FLAT, `const r = Pet.safeParse({ name: 'x' }); return r.ok ? r.value.name : '-'`, 'n()'), swift: 'String', kotlinRead: 'r.value.name' },
  { label: 'parse, a nested field', source: app(NESTED, `const r = Pet.parse(${NESTED_VALUE}); return r.ok ? r.value.owner.city : '-'`, 'n()'), swift: 'String', kotlinRead: 'r.value.owner.city' },
  { label: 'safeParse, a nested number (s.number() is Double)', source: app(NESTED, `const r = Pet.safeParse(${NESTED_VALUE}); return r.ok ? r.value.owner.age : 0`, 'String(n())'), swift: 'Double', kotlinRead: 'r.value.owner.age' },
  { label: 'parse, a nested .int() (an integer)', source: app(NESTED, `const r = Pet.parse(${NESTED_VALUE}); return r.ok ? r.value.owner.visits : 0`, 'String(n())'), swift: 'Int', kotlinRead: 'r.value.owner.visits' },
]

describe('a computed over a validate result is typed from the schema struct', () => {
  for (const c of cases) {
    it(`swift, ${c.label}: n is ${c.swift}, no warning, compiles`, () => {
      const { code, warnings } = transform(c.source, { target: 'swift' })
      expect(warnings).toEqual([])
      expect(code).toContain(`private var n: ${c.swift} {`)
      if (isSwiftcAvailable()) {
        const v = validateSwiftWithStubs(code)
        expect(v.ok, v.error).toBe(true)
      }
    })
    it(`kotlin, ${c.label}: no warning, compiles`, () => {
      const { code, warnings } = transform(c.source, { target: 'kotlin' })
      expect(warnings).toEqual([])
      expect(code).toContain(c.kotlinRead)
      if (isKotlincAvailable()) {
        const v = validateKotlin(code)
        expect(v.ok, v.error).toBe(true)
      }
    })
  }
})
