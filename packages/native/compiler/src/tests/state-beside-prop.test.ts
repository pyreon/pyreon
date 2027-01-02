// What a component declares may have the name of one of its props: `const value = signal(props.value)`. On the web the two
// never meet. In Swift both are members of one struct, so the component's own one has another name there
// (`state-beside-prop.ts`). In Kotlin a prop is a parameter that a local hides, so both keep their names.
import { describe, expect, it } from 'vitest'
import { runKotlinComponents, runSwiftComponents, runWebComponents } from './component-run'
import { canRunKotlinLite, canRunSwift } from './differential-harness'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const IMPORTS = `import { effect, signal } from '@pyreon/reactivity'
import { onMount } from '@pyreon/core'
import { Button, Field, Stack, Text } from '@pyreon/primitives'
`

const CASES = `import { computed, signal } from '@pyreon/reactivity'
import { For } from '@pyreon/core'
import { Button, Stack, Text } from '@pyreon/primitives'

function FromProp(props: { value: string }) {
  const value = signal(props.value)
  return <Stack><Text>{value()}</Text><Text>{props.value}</Text><Button onPress={() => value.set(value() + '!' + props.value)}>x</Button></Stack>
}
export function CaseFromProp() { return <FromProp value="p" /> }

function OwnSignal(props: { count: number }) {
  const count = signal(5)
  return <Stack><Text>{String(count())}</Text><Text>{String(props.count)}</Text><Button onPress={() => count.update((n) => n + props.count)}>x</Button></Stack>
}
export function CaseSignal() { return <OwnSignal count={2} /> }

function OwnComputed(props: { count: number }) {
  const more = signal(1)
  const count = computed(() => props.count * 2 + more())
  return <Stack><Text>{String(count())}</Text><Text>{String(props.count)}</Text><Button onPress={() => more.set(count())}>x</Button></Stack>
}
export function CaseComputed() { return <OwnComputed count={2} /> }

function OwnFunction(props: { word: string }) {
  function word(): string { return 'own ' + props.word }
  return <Stack><Text>{word()}</Text><Text>{props.word}</Text></Stack>
}
export function CaseFunction() { return <OwnFunction word="w" /> }

function OwnArrow(props: { word: string }) {
  const word = (word: string): string => word + props.word
  return <Stack><Text>{word('a')}</Text><Text>{props.word}</Text></Stack>
}
export function CaseArrow() { return <OwnArrow word="w" /> }

function Inner(props: { value: string }) {
  const value = signal(props.value + '1')
  const outer = (): string => { const inner = (): string => value() + props.value; return inner() }
  return <Stack><Text>{outer()}</Text><Button onPress={() => value.set(outer())}>x</Button></Stack>
}
export function CaseInner() { return <Inner value="p" /> }

function Handler(props: { value: string }) {
  const value = signal(props.value)
  const last = signal('')
  return <Stack><Text>{value()}</Text><Text>{last()}</Text><Button onPress={() => { const value = 'local'; last.set(value + props.value) }}>x</Button></Stack>
}
export function CaseHandler() { return <Handler value="p" /> }

function Default(props: { value?: string }) {
  const value = signal(props.value ?? 'none')
  return <Stack><Text>{value()}</Text><Text>{props.value ?? '-'}</Text></Stack>
}
export function CaseDefault() { return <Stack><Default /><Default value="p" /></Stack> }

function Renamed({ value: start = 'd' }: { value?: string }) {
  const value = signal(start + '1')
  return <Stack><Text>{value()}</Text><Text>{start}</Text></Stack>
}
export function CaseRenamed() { return <Renamed /> }

function First(props: { value: string }) {
  const value = signal(props.value + '1')
  return <Stack><Text>{value()}</Text><Text>{props.value}</Text></Stack>
}
function Second(props: { value: number }) {
  const value = computed(() => props.value * 2)
  return <Stack><Text>{String(value())}</Text><Text>{String(props.value)}</Text></Stack>
}
export function CaseTwo() { return <Stack><First value="p" /><Second value={4} /></Stack> }

function Taken(props: { value: string; value_: string }) {
  const value = signal(props.value + '1')
  const value__ = 'w'
  return <Stack><Text>{value()}</Text><Text>{props.value + props.value_ + value__}</Text></Stack>
}
export function CaseTaken() { return <Taken value="p" value_="q" /> }

function Rows(props: { items: string[] }) {
  const items = signal<string[]>(['own'])
  return <Stack><For each={items()} by={(x) => x}>{(x) => <Text>{x}</Text>}</For><For each={props.items} by={(x) => x}>{(x) => <Text>{x}</Text>}</For><Button onPress={() => items.set([...items(), 'more'])}>x</Button></Stack>
}
export function CaseRows() { return <Rows items={['a', 'b']} /> }

function Say(props: { value: string }) { return <Text>{props.value}</Text> }
function HandedOn(props: { value: string }) {
  const value = signal(props.value + '1')
  return <Stack><Say value={value()} /><Say value={props.value} /></Stack>
}
export function CaseHandedOn() { return <HandedOn value="p" /> }

function Kept(props: { seen: string[] }) {
  const seen = new Set<string>(props.seen)
  const has = (word: string): boolean => seen.has(word)
  return <Stack><Text>{has('a') ? 'seen' : 'new'}</Text><Text>{has('z') ? 'seen' : 'new'}</Text><Text>{String(props.seen.length)}</Text></Stack>
}
export function CaseKept() { return <Kept seen={['a', 'b']} /> }

function Plain(props: { value: string }) {
  const value = 'own'
  return <Stack><Text>{value}</Text><Text>{props.value}</Text></Stack>
}
export function CasePlain() { return <Plain value="p" /> }
`

const web = runWebComponents(CASES)

describe('what a component declares beside a prop of its name', () => {
  it('on the web', () => {
    expect(web).toEqual({
      CaseFromProp: ['p|p', 'p!p|p'],
      CaseSignal: ['5|2', '7|2'],
      CaseComputed: ['5|2', '9|2'],
      CaseFunction: ['own w|w'],
      CaseArrow: ['aw|w'],
      CaseInner: ['p1p', 'p1pp'],
      CaseHandler: ['p|', 'p|localp'],
      CaseDefault: ['none|-|p|p'],
      CaseRenamed: ['d1|d'],
      CaseTwo: ['p1|p|8|4'],
      CaseTaken: ['p1|pqw'],
      CaseRows: ['own|a|b', 'own|more|a|b'],
      CaseHandedOn: ['p1|p'],
      CaseKept: ['seen|new|2'],
      CasePlain: ['own|p'],
    })
  })
  it.skipIf(!canRunSwift())('on iOS', () => {
    expect(runSwiftComponents(CASES)).toEqual(web)
  }, 180_000)
  it.skipIf(!canRunKotlinLite())('on Android', () => {
    expect(runKotlinComponents(CASES)).toEqual(web)
  }, 180_000)
})

/** What the runs above cannot press or start: a field, an effect, a mount with its cleanup, and a `let`. */
const PARTS = `${IMPORTS}
export function Entry(props: { value: string }) {
  const value = signal(props.value)
  return <Stack><Field value={value()} onChangeText={(t) => value.set(t)} /><Text>{props.value}</Text></Stack>
}
export function Watch(props: { value: string }) {
  const value = signal(props.value)
  effect(() => { console.log(value() + props.value) })
  onMount(() => { console.log(value()); return () => console.log('gone ' + value() + props.value) })
  return <Text>{value()}</Text>
}
export function Count(props: { word: string }) {
  let word = 'own'
  return <Button onPress={() => { word = word + props.word; console.log(word) }}>x</Button>
}`

describe('its name in native code', () => {
  const swift = transform(PARTS, { target: 'swift', filename: 'App.tsx' })
  const kotlin = transform(PARTS, { target: 'kotlin', filename: 'App.tsx' })

  it('has a `_` in Swift, and the prop keeps the name that other files pass', () => {
    expect(swift.code).toMatch(/\bvar value_: String\b/)
    expect(swift.code).toMatch(/\bvar word_\b/)
    expect(swift.code).toMatch(/\blet value: String\b/)
  })
  it('is the one of the author in Kotlin', () => {
    expect(kotlin.code).toMatch(/\bvar value by remember\b/)
    expect(kotlin.code).not.toMatch(/\b(value|word)_\b/)
  })
  it('builds, in a field, an effect, a mount and a cleanup, and nobody has to rename it', () => {
    expect([...swift.warnings, ...kotlin.warnings]).toEqual([])
    expect(validateSwiftWithStubs(swift.code).error ?? '').toBe('')
    expect(validateKotlin(kotlin.code).error ?? '').toBe('')
  }, 180_000)
  it('is its own for a collection too, which a component can keep and change', () => {
    const source = `${IMPORTS}
export function A(props: { seen: string[] }) {
  const seen = new Set<string>(props.seen)
  return <Text>{seen.has('a') ? 'seen' : 'new'}</Text>
}`
    const { code } = transform(source, { target: 'swift', filename: 'App.tsx' })
    expect(code).toMatch(/\bseen_\.contains\("a"\)/)
  })
  it('takes one more `_` where the component has that name too', () => {
    const source = `${IMPORTS}
export function A(props: { value: string; value_: string }) {
  const value = signal(props.value)
  return <Text>{value() + props.value_}</Text>
}`
    const { code, warnings } = transform(source, { target: 'swift', filename: 'App.tsx' })
    expect(warnings).toEqual([])
    expect(code).toMatch(/\bvar value__: String\b/)
  })
  it('is its own for a part of the route too, and `props.id` stays the prop', () => {
    const source = `import { useParams } from '@pyreon/router'
import { Text } from '@pyreon/primitives'
export function Page(props: { id: string }) {
  const { id } = useParams<{ id: string }>()
  const both = (): string => id + props.id
  return <Text>{both()}</Text>
}`
    const own = { swift: transform(source, { target: 'swift', filename: 'App.tsx' }), kotlin: transform(source, { target: 'kotlin', filename: 'App.tsx' }) }
    expect([...own.swift.warnings, ...own.kotlin.warnings]).toEqual([])
    expect(own.swift.code).toContain('func both() -> String { id_ + id }')
    expect(own.kotlin.code).toMatch(/val (__pyreonProp_id) = id\n {2}val id = useParams\(\)\["id"\] \?: ""\n {2}fun both\(\): String = id \+ \1\n/)
    expect(validateSwiftWithStubs(own.swift.code).error ?? '').toBe('')
    expect(validateKotlin(own.kotlin.code).error ?? '').toBe('')
  }, 180_000)
  it('has its own type, not the one of the prop', () => {
    const source = `import { useParams } from '@pyreon/router'
import { Text } from '@pyreon/primitives'
export function Page(props: { id: number }) {
  const { id } = useParams<{ id: string }>()
  return <Text>{id + '!' + String(props.id + 1)}</Text>
}`
    // A number would be `(id).toString()`.
    for (const [target, validate, written] of [['swift', validateSwiftWithStubs, 'id_ + "!"'], ['kotlin', validateKotlin, '{id + "!"']] as const) {
      const { code, warnings } = transform(source, { target, filename: 'App.tsx' })
      expect(warnings).toEqual([])
      expect(code).toContain(written)
      expect(validate(code).error ?? '', code).toBe('')
    }
  }, 180_000)
  it('stays as it is where no prop has it', () => {
    const source = `${IMPORTS}
export function A(props: { text: string }) {
  const value = signal(props.text)
  return <Text>{value()}</Text>
}`
    expect(transform(source, { target: 'swift', filename: 'App.tsx' }).code).not.toMatch(/value_/)
  })
})
