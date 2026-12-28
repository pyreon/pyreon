// The parts of a store by name: `const { store } = useApp()`, `const { inc } = app.store`, `const inc = app.store.inc`.
//
// A store is one native object. Each name is read from it where it is used, so a signal stays live and an action keeps
// its call; a pattern no part can be read by (a default, a `...rest`) is named.

import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const app = (body: string) =>
  `import { defineStore } from '@pyreon/store'
import { signal } from '@pyreon/reactivity'
import { Stack, Text, Button } from '@pyreon/primitives'
const useCounter = defineStore('counter', () => {
  const n = signal(0)
  const inc = () => n.set(n() + 1)
  const by = (step: number) => n.set(n() + step)
  return { n, inc, by }
})
export function C(){ ${body} }`

const view = (n: string, inc: string) => `return (<Stack><Text>{${n}}</Text><Button onPress={${inc}}>+</Button></Stack>)`

/** The same component, its store read in every form a name can be given. */
const FORMS: ReadonlyArray<readonly [label: string, body: string]> = [
  ['inline', view('useCounter().store.n()', 'useCounter().store.inc')],
  ['the api', `const api = useCounter(); ${view('api.store.n()', 'api.store.inc')}`],
  ['`{ store }`', `const { store } = useCounter(); ${view('store.n()', 'store.inc')}`],
  ['`{ store: s }`', `const { store: s } = useCounter(); ${view('s.n()', 's.inc')}`],
  ['`{ store: { n, inc } }`', `const { store: { n, inc } } = useCounter(); ${view('n()', 'inc')}`],
  ['`{ n, inc }` of the store', `const api = useCounter(); const { n, inc } = api.store; ${view('n()', 'inc')}`],
  ['a const for the store', `const s = useCounter().store; ${view('s.n()', 's.inc')}`],
  ['a const for each member', `const api = useCounter(); const n = api.store.n; const inc = api.store.inc; ${view('n()', 'inc')}`],
  ['a const of a const', `const api = useCounter(); const s = api.store; const { inc } = s; ${view('s.n()', 'inc')}`],
]

const IN_A_HANDLER = app(
  `const api = useCounter(); const inc = () => { api.store.by(5) }
  return (<Stack><Button onPress={() => { const { inc, n } = api.store; inc(); n.set(n() + 2) }}>a</Button><Button onPress={() => inc()}>b</Button></Stack>)`,
)

const TARGETS = ['swift', 'kotlin'] as const

describe.each(TARGETS)('the parts of a store by name, %s', (target) => {
  const inline = transform(app(FORMS[0]![1]), { target }).code

  it.each(FORMS)('%s reads and calls the native store', (_, body) => {
    const { code, warnings } = transform(app(body), { target })

    expect(warnings).toEqual([])
    expect(code).toBe(inline)
  })

  it('a name taken inside a handler is that name there and nowhere else', () => {
    const { code, warnings } = transform(IN_A_HANDLER, { target })
    const store = target === 'swift' ? 'PyreonStore_counter.shared' : 'PyreonStore_counter'

    expect(warnings).toEqual([])
    expect(code).toMatch(new RegExp(`\\{\\s*${store.replace('.', '\\.')}\\.inc\\(\\)\\s+${store.replace('.', '\\.')}\\.n = `))
    expect(code).toContain('{ inc() }')
  })

  it.each([
    ['a default', 'const { store = undefined } = useCounter()'],
    ['a rest', 'const { store, ...others } = useCounter()'],
  ])('%s is named, with the form that works', (_, pattern) => {
    const { warnings } = transform(app(`${pattern}; return (<Text>{store.n()}</Text>)`), { target })

    expect(warnings).toEqual([expect.stringContaining('Name each part instead: `const { store } = useCounter()`')])
  })
})

describe('the output compiles', () => {
  const sources = [app(FORMS[0]![1]), IN_A_HANDLER]

  it.skipIf(!isSwiftcAvailable())('with swiftc', () => {
    for (const src of sources) expect(validateSwiftWithStubs(transform(src, { target: 'swift' }).code).error ?? '').toBe('')
  })

  it.skipIf(!isKotlincAvailable())('with kotlinc', () => {
    for (const src of sources) expect(validateKotlin(transform(src, { target: 'kotlin' }).code).error ?? '').toBe('')
  })
})
