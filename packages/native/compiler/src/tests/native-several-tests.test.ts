// `if (a && b) { … }` and `if (!a || !b) return`: the code behind the tests reads what each of them found, as TypeScript
// has it. Natively one test binds one value, so each stands alone (several-tests.ts).
//
// `fixtures/several-tests-cases.ts.txt` is one module of pure logic: it runs on the web, in Swift and in Kotlin, and every
// case must give the web's text. The components below have such tests in every place a component has for them.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable, validateKotlin, validateSwiftWithStubs } from '../validate'
import { canRunKotlin, canRunSwift, caseNames, emitCorpus, mismatches, runKotlin, runSwift, runWeb } from './differential-harness'
import { transform } from './first-party-plugins'

const TARGETS = ['swift', 'kotlin'] as const

const CASES = readFileSync(join(__dirname, 'fixtures/several-tests-cases.ts.txt'), 'utf8')
const NAMES = caseNames(CASES)

const emit = (source: string, target: (typeof TARGETS)[number]): string => {
  const { code, warnings } = transform(source, { target })
  expect(warnings, target).toEqual([])

  return code
}

describe('a condition of several tests', () => {
  it('the web gives the answers this table is about', () => {
    const web = runWeb(CASES)
    const at = (name: string): string | undefined => web[NAMES.indexOf(name)]
    expect(at('c_present')).toBe('abxx')
    expect(at('c_guard')).toBe('ab1xxx')
    expect(at('c_mixed_guard')).toBe('4bxxx')
    expect(at('c_tests_in_order')).toBe('01ab3')
  })

  it('every case lowers without a warning', () => {
    for (const target of TARGETS) expect(emitCorpus(CASES, target).warnings, target).toEqual([])
  })

  it.runIf(canRunSwift())('Swift gives the web answers', () => {
    expect(mismatches(NAMES, runWeb(CASES), runSwift(CASES))).toEqual([])
  }, 900_000)

  it.runIf(canRunKotlin())('Kotlin gives the web answers', () => {
    expect(mismatches(NAMES, runWeb(CASES), runKotlin(CASES))).toEqual([])
  }, 900_000)
})

describe('a view behind several tests', () => {
  const SOURCE = `
import { signal } from '@pyreon/reactivity'
import { Show } from '@pyreon/core'
import { Button, Stack, Text } from '@pyreon/primitives'
type User = { name: string; tag?: string }
export function Names(props: { user?: User; team?: User }) {
  if (!props.user || !props.team) return <Text>none</Text>
  return <Text>{props.user.name + props.team.name}</Text>
}
export function Pair() {
  const user = signal<User | null>(null)
  const team = signal<User | null>(null)
  const title = signal('')
  const last = signal('')
  const save = () => {
    const u = user()
    if (u && title()) last.set(u.name + title())
    if (user() && team()) last.set(user().name + team().name)
  }

  return (
    <Stack>
      {user() && team() && <Text>{user().name + team().name}</Text>}
      {user() && team() ? <Text>{user().name + team().name}</Text> : <Text>none</Text>}
      {!user() || !team() ? <Text>none</Text> : <Text>{user().name + team().name}</Text>}
      {title() && user() && <Button onPress={save}>{user().name}</Button>}
      <Show when={() => user() && title()}><Text>{title() + last()}</Text></Show>
    </Stack>
  )
}
export function Later() {
  const user = signal<User | null>(null)
  const team = signal<User | null>(null)
  return () => {
    if (!user() || !team()) return <Text>none</Text>
    return <Text>{user().name + team().name}</Text>
  }
}`

  it('reads the values that the tests found', () => {
    const swift = emit(SOURCE, 'swift')
    expect(swift).toContain('if let user {')
    expect(swift).toContain('if let team {')
    expect(swift).not.toMatch(/user != nil\) && \(team/)
    const kotlin = emit(SOURCE, 'kotlin')
    expect(kotlin).not.toMatch(/user != null\) && \(team/)
  })

  it('a long branch is not written twice: the value that no test binds is named', () => {
    const long = Array.from({ length: 30 }, (_, i) => `b.push('${i}' + b.length)`).join('; ')
    const source = `export function f(a?: string, c?: string): string { const b: string[] = []; if (a && c) { return a + c } else { ${long} } return b.join() }`
    expect(transform(source, { target: 'swift' }).warnings.join('\n')).toContain('PMTC could not narrow it')
    // kotlinc sees by itself what the tests of a parameter found.
    expect(transform(source, { target: 'kotlin' }).warnings).toEqual([])
  })

  it('a choice stays whole where what a test finds is read by the next test only', () => {
    const source = `type Cfg = { title?: string }
export function f(on: boolean, cfg: Cfg): number { return on && cfg.title !== undefined && cfg.title !== '' ? 12 : 34 }`
    for (const target of TARGETS) expect(emit(source, target).match(/34/g), target).toHaveLength(1)
  })

  it.runIf(isSwiftcAvailable())('compiles for iOS', () => {
    expect(validateSwiftWithStubs(emit(SOURCE, 'swift'))).toMatchObject({ ok: true })
  }, 600_000)

  it.runIf(isKotlincAvailable())('compiles for Android', () => {
    expect(validateKotlin(emit(SOURCE, 'kotlin'))).toMatchObject({ ok: true })
  }, 600_000)
})
