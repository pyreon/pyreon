// Enter in a text field: `onKeyDown={(e) => e.key === 'Enter' && send()}`, and the same as an `if`. Neither platform hands
// the keys of its soft keyboard to the app; both have an action for the key that ends the input.
import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const app = (...handlers: string[]) => `import { signal } from '@pyreon/reactivity'
import { Stack, TextField } from '@pyreon/primitives'
export function App() {
  const draft = signal('')
  const ready = signal(true)
  const add = () => { draft.set('') }
  const send = async () => { draft.set('') }
  const log = (key: string) => { draft.set(key) }
  return (<Stack>${handlers.map((h) => `<TextField value={draft} onKeyDown={${h}} />`).join('')}</Stack>)
}`

/** The action of the key, without its line breaks; undefined where the field has none. */
const action = (handler: string, target: 'swift' | 'kotlin'): string | undefined => {
  const { code, warnings } = transform(app(handler), { target })
  expect(warnings).toEqual([])
  const found = target === 'swift' ? /\.onSubmit \{([^]*?)\}\n {4}\}\n/.exec(code) : /onDone = \{([^]*?)\}\)\)\n/.exec(code)

  return found?.[1]?.trim().replace(/\s+/g, ' ')
}

const TAKEN = [
  ["(e) => e.key === 'Enter' && add()", 'add()', 'add()'],
  ["(e) => { if (e.key === 'Enter') add() }", 'add()', 'add()'],
  ["(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }", 'add()', 'add()'],
  ["(e) => { if (e.key === 'Enter') { add(); ready.set(false) } }", 'add() ready = false', 'add() ready = false'],
  ["(e) => e.key === 'Enter' && ready() && add()", 'if ready { add() }', 'if (ready) { add() }'],
  ["async (e) => { if (e.key === 'Enter') { await send(); add() } }", '_Concurrency.Task { await send() add() }', 'pyreonAsyncScope.launch { send() add() }'],
] as const

const LEFT = [
  ["(e) => e.key === 'Escape' && add()", 'another key'],
  ["(e) => { if (e.key === 'Enter') log(e.key) }", 'the event is read'],
  ["(e) => { if (e.key === 'Enter') add(); else log('x') }", 'every other key does something too'],
  ["(e) => { add(); if (e.key === 'Enter') add() }", 'something runs for every key'],
  ["(e) => ready() && e.key === 'Enter' && add()", 'another question comes first'],
] as const

describe('Enter in a text field', () => {
  it.each(TAKEN)('%s', (handler, swift, kotlin) => {
    expect(action(handler, 'swift')).toBe(swift)
    expect(action(handler, 'kotlin')).toBe(kotlin)
  })

  it.each(LEFT)('%s is no such action: %s', (handler) => {
    expect(action(handler, 'swift')).toBeUndefined()
    expect(action(handler, 'kotlin')).toBeUndefined()
  })

  const all = app(...TAKEN.map(([handler]) => handler))
  it.skipIf(!isSwiftcAvailable())('swiftc accepts it', () => {
    const r = validateSwiftWithStubs(transform(all, { target: 'swift' }).code)
    expect(r.ok, String(r.error)).toBe(true)
  }, 180_000)
  it.skipIf(!isKotlincAvailable())('kotlinc accepts it', () => {
    const r = validateKotlin(transform(all, { target: 'kotlin' }).code)
    expect(r.ok, String(r.error)).toBe(true)
  }, 180_000)
})
