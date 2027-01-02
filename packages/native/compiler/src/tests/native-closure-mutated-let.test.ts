// A component-body `let` that a CLOSURE reassigns (`let hits = 0; const bump = () => { hits++ }`) is component state in
// everything but name. As a value-const it emitted an immutable `let`/`val`: Swift could not see it from the helper
// `func` ("cannot find 'hits' in scope"), Kotlin rejected the write ("'val' cannot be reassigned") — with no warning.
// The component keeps it now, in the box that nothing on the screen follows (kept-values.ts), as a plain variable is on
// the web. A field that shows it and gives it back is the exception: there it is state.

import { describe, expect, it } from 'vitest'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'

const MUTATED = `import { signal } from '@pyreon/reactivity'
export function Counter() {
  let hits = 0
  const bump = () => { hits++ }
  const shown = signal(0)
  return (<VStack><Text>{shown()}</Text><Button onPress={() => { bump(); shown.set(hits) }}>go</Button></VStack>)
}`

// Controls: a `let` never reassigned in a closure, and a `const`, must keep their value-const lowering.
const UNMUTATED = `export function Label() {
  let title = 'hi'
  const other = 2
  return (<VStack><Text>{title}</Text><Text>{other}</Text></VStack>)
}`

describe('closure-mutated component let', () => {
  it('is kept by the component on both targets, with no warnings', () => {
    const sw = transform(MUTATED, { target: 'swift' })
    expect(sw.code).toContain('@PyreonKept private var hits: Int = 0')
    expect(sw.warnings ?? []).toEqual([])
    const kt = transform(MUTATED, { target: 'kotlin' })
    expect(kt.code).toContain('var hits by remember { PyreonKept(0L) }')
    expect(kt.warnings ?? []).toEqual([])
  })

  it('is state when a field shows it and gives it back, however the field reads it', () => {
    const field = (value: string, declared = ''): string => `export function Name() {
  let name = ''
  ${declared}
  return <Field value={${value}} onChangeText={(next) => { name = next }} />
}`
    const fields = [field('name'), field('() => name'), field("name ?? ''"), field('name.trim()'), field('shown()', 'const shown = () => name'), field('shown', "const shown = name + '!'")]
    for (const source of fields) {
      expect(transform(source, { target: 'swift' }).code).toContain('@State private var name: String = ""')
      expect(transform(source, { target: 'kotlin' }).code).toContain('var name by remember { mutableStateOf("") }')
    }
    const written = [
      field('name', "const form = useForm({ initialValues: { city: '' }, onSubmit: () => { name = '' } })").replace('<Field value', "<Stack><Field value={form.values().city} onChangeText={(next) => form.setFieldValue('city', next)} /><Field value").replace('/>\n}', '/></Stack>\n}'),
      field('shown()', "const shown = () => { setTimeout(() => { name = '' }, 5); return name }"),
    ]
    for (const source of written) {
      expect(transform(source, { target: 'swift' }).code).toContain('@State private var name: String = ""')
      expect(transform(source, { target: 'kotlin' }).code).toContain('var name by remember { mutableStateOf("") }')
    }
    const toggle = `export function Dark() {
  let off = false
  return <Toggle checked={!off} onChange={(on) => { off = !on }} />
}`
    expect(transform(toggle, { target: 'swift' }).code).toContain('@State private var off: Bool = false')
    expect(transform(toggle, { target: 'kotlin' }).code).toContain('var off by remember { mutableStateOf(false) }')
  })

  it('is kept when the field only has a property of that name, or changes the variable while it is drawn', () => {
    const kept = [
      `export function Name(props: { user: { runs: string } }) {
  let runs = 0
  return <Stack><Field value={props.user.runs} onChangeText={(next) => { runs++ }} /></Stack>
}`,
      `export function Name() {
  let runs = 0
  const shown = (): string => { runs++; return 'a' }
  return <Field value={shown()} onChangeText={(next) => { runs = 0 }} />
}`,
      `export function Name() {
  let runs = 0
  const shown = computed(() => { runs++; return 'a' })
  return <Field value={shown()} onChangeText={(next) => { runs = 0 }} />
}`,
    ]
    for (const source of kept) expect(transform(source, { target: 'swift' }).code).toContain('@PyreonKept private var runs: Int = 0')
  })

  it('leaves an un-mutated let and a const as plain values', () => {
    const sw = transform(UNMUTATED, { target: 'swift' }).code
    expect(sw).not.toContain('private var title')
    expect(sw).not.toContain('private var other')
  })
})

describe.skipIf(!isSwiftcAvailable())('closure-mutated let compiles (swiftc)', () => {
  it('type-checks', () => {
    const res = validateSwiftWithStubs(transform(MUTATED, { target: 'swift' }).code)
    expect(res.ok, res.error ?? '').toBe(true)
  })
})

describe.skipIf(!isKotlincAvailable())('closure-mutated let compiles (kotlinc)', () => {
  it('type-checks', () => {
    const res = validateKotlin(transform(MUTATED, { target: 'kotlin' }).code)
    expect(res.ok, res.error ?? '').toBe(true)
  })
})
