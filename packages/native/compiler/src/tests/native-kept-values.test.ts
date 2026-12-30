// A `Map`, a `Set`, a list or an object that a component declares and one of its functions changes in place is one value
// for as long as the component is on the screen (kept-values.ts). The web runs the component once. SwiftUI and Compose run
// it again after every change, and there the value was made anew: a cache never held anything.
import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { jvmPath } from './differential-harness'
import { transform } from './first-party-plugins'
import { componentNames, pressInKotlin, pressInSwift, pressOnWeb } from './press-harness'

const SRC = `
import { computed, signal } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'

type Person = { name: string; age: number }

export function AMap() {
  const seen = new Map<string, number>()
  return <Button onPress={() => { seen.set('k' + String(seen.size), 1); console.log(seen.size) }}>x</Button>
}
export function AMapWithEntries() {
  const seen = new Map<string, number>([['a', 5]])
  return <Button onPress={() => { seen.set('a', (seen.get('a') ?? 0) + 1); console.log(seen.get('a') ?? 0) }}>x</Button>
}
export function ASetInAFunction() {
  const seen = new Set<string>()
  function first(key: string): boolean { if (seen.has(key)) return false; seen.add(key); return true }
  return <Button onPress={() => { console.log(first('a') ? 'new' : 'known') }}>x</Button>
}
export function AMapEmptied() {
  const seen = new Map<string, number>()
  return <Button onPress={() => { seen.set('a', 1); seen.set('k' + String(seen.size), 1); if (seen.size > 2) seen.clear(); console.log(seen.size) }}>x</Button>
}
export function ARecord() {
  const counts: Record<string, number> = {}
  return <Button onPress={() => { counts['a'] = (counts['a'] ?? 0) + 2; console.log(counts['a'] ?? 0) }}>x</Button>
}
export function AList() {
  const log: string[] = []
  return <Button onPress={() => { log.push('a'); console.log(log.length) }}>x</Button>
}
export function AListWithEntries() {
  const log = [3, 4]
  return <Button onPress={() => { log[0] = log[0] + 1; log.push(9); console.log(log[0] + log.length) }}>x</Button>
}
export function AListFromACall() {
  const log = 'a,b'.split(',')
  return <Button onPress={() => { console.log(log.pop() ?? 'none'); log.unshift('c'); log.reverse(); console.log(log[0]); console.log(log.length) }}>x</Button>
}
export function AListWithASpread() {
  const base = ['a']
  const log = [...base, 'b']
  return <Button onPress={() => { log.push('c'); console.log(base.length + log.length) }}>x</Button>
}
export function AListGivenANewValue() {
  let log: string[] = []
  return <Button onPress={() => { log.push('a'); log = [...log, 'b']; log.push('c'); console.log(log.length) }}>x</Button>
}
export function AnObject() {
  const box = { n: 0 }
  return <Button onPress={() => { box.n = box.n + 1; console.log(box.n) }}>x</Button>
}
export function AnObjectOfAType() {
  const user: Person = { name: 'ann', age: 30 }
  const birthday = () => { user.age++ }
  return <Button onPress={() => { birthday(); console.log(user.age) }}>x</Button>
}
export function ReadByASignal() {
  const box = { n: 3 }
  const start = signal(box.n)
  return <Button onPress={() => { box.n = box.n + 1; console.log(start() + box.n) }}>x</Button>
}
export function ReadByAComputed() {
  const seen = new Map<string, number>()
  const n = signal(10)
  const total = computed(() => n() + seen.size)
  return <Button onPress={() => { seen.set('a', 1); n.set(n() + 1); console.log(n()); if (total() < 0) console.log('never') }}>x</Button>
}
export function StartsEmpty() {
  let last: Person | null = null
  let names: string[] = []
  return <Button onPress={() => { names = [...names, 'x']; last = { name: 'b', age: names.length }; console.log(last?.age ?? 0) }}>x</Button>
}
`

const emit = (target: 'swift' | 'kotlin', [declarations, press, before = '']: readonly string[]): string =>
  transform(
    `import { signal } from '@pyreon/reactivity'
import { onMount } from '@pyreon/core'
import { Button, Text } from '@pyreon/primitives'
type Person = { name: string; age: number }
${before}
export function App(props: { start: number }) {
  ${declarations}
  return <Button onPress={() => { ${press} }}>x</Button>
}`,
    { target },
  ).code!

describe('a value that a component changes in place is kept', () => {
  it('on the web: every press sees what the one before left', () => {
    const ran = pressOnWeb(SRC, 3)

    expect(Object.keys(ran)).toEqual(componentNames(SRC))
    expect(ran).toMatchObject({ AMap: '1,2,3', AMapWithEntries: '6,7,8', ASetInAFunction: 'new,known,known', AList: '1,2,3', AnObject: '1,2,3' })
  })

  it.skipIf(!isSwiftcAvailable())('in Swift, as on the web', () => {
    expect(pressInSwift(SRC, 3)).toEqual(pressOnWeb(SRC, 3))
  })

  it.skipIf(!isKotlincAvailable() || jvmPath() === undefined)('in Kotlin, as on the web', () => {
    expect(pressInKotlin(SRC, 3)).toEqual(pressOnWeb(SRC, 3))
  })

  it('is state of the view in Swift and remembered in Kotlin', () => {
    const map = ['const seen = new Map<string, number>()', "seen.set('a', 1)"]

    expect(emit('swift', map)).toContain('@State private var seen: PyreonMap<String, Int> = PyreonMap<String, Int>()')
    expect(emit('kotlin', map)).toContain('val seen = remember { mutableMapOf<String, Long>() }')
  })

  it('takes its first value from a prop, in the init of the view', () => {
    const user = ["const user: Person = { name: 'a', age: props.start }", 'user.age++']

    expect(emit('swift', user)).toContain('_user = State(initialValue: Person(name: "a", age: start))')
    expect(emit('kotlin', user)).toContain('val user: Person = remember { Person(name = "a", age = start) }')
  })

  it('is kept when a mount callback or a hook of the file changes it', () => {
    const mount = ["const seen = new Set<string>()\n  onMount(() => { seen.add('m') })", 'console.log(seen.size)']
    const hook = ['const { go } = useSeen()', 'go()', "function useSeen() {\n  const seen = new Set<string>()\n  const go = () => { seen.add('a') }\n  return { go }\n}"]
    for (const source of [mount, hook]) {
      expect(emit('swift', source)).toMatch(/@State private var \w*seen\w*: PyreonSet<String>/)
      expect(emit('kotlin', source)).toMatch(/val \w*seen\w* = remember \{ mutableSetOf<String>\(\) \}/)
    }
  })

  it('stays a plain local when nothing changes it, or when the changed one is another of the same name', () => {
    const read = ["const names = ['a', 'b']", 'console.log(names.length)']
    const other = ["const names = ['a', 'b']\n  const add = (names: string[]) => { names.push('c') }", "add(['x']); console.log(names.length)"]
    const inner = ["const names = ['a', 'b']", "const names = ['c']; names.push('d'); console.log(names.length)"]
    for (const source of [read, other, inner]) {
      expect(emit('swift', source)).not.toContain('@State private var names')
      expect(emit('kotlin', source)).not.toContain('remember')
    }
  })
})
