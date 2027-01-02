// A function whose result is written `void` may return a value in the source (`const reset = (): void => n.set(0)`).
// Natively it gives nothing: what it returns only runs. Which functions are such is asked of the place that a name is
// declared at, as another function of the file can have the same name.
import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable, validateKotlin, validateSwiftWithStubs } from '../validate'
import { canRunKotlin, canRunSwift, caseNames, emitCorpus, mismatches, runKotlin, runSwift, runWeb } from './differential-harness'
import { transform } from './first-party-plugins'

const TARGETS = ['swift', 'kotlin'] as const

const CASES = `let total = 0
function keep(n: number): void { total = n }
const clear = (): void => keep(0)
const put = (n: number): void => keep(n)
const putSome = (n: number): void => n > 2 ? keep(n) : clear()
const putTyped: (n: number) => void = (n) => keep(n + 1)
function told(n: number): void { return keep(n) }
export function c_without_braces(): string { put(4); const a = total; clear(); const b = total; putSome(3); const c = total; putSome(1); const d = total; putTyped(5); const e = total; told(9); return [a, b, c, d, e, total].join() }

function elsewhere(n: number): number { const check = (x: number): void => { total = x }; check(n); return total }
export function c_same_name_in_a_list(): string { const check = (n: number): boolean => n > 2; return [1, 2, 3].map((n) => n > 1 && check(n)).join() + elsewhere(7) }
function kept(xs: number[], check: (n: number) => boolean): string { return xs.filter((x) => x > 1 && check(x)).join() }
export function c_same_name_of_a_parameter(): string { return kept([1, 2, 3], (n) => n !== 2) }
`

const NAMES = caseNames(CASES)

describe('a function that gives nothing', () => {
  it('the web gives the answers these cases are about', () => {
    expect(runWeb(CASES)).toEqual(['4,0,3,0,6,9', 'false,false,true7', '3'])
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

describe('in a file with components', () => {
  const SOURCE = `
import { computed, signal } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
type Mode = 'grid' | 'list'
const n = signal(1)
const rows = signal<number[]>([])
export const reset = (): void => n.set(0)
const again: () => void = () => n.set(1)
const more = (): void => n.update((v) => v + 1)
const empty = (): void => rows.set([])
const log = (): void => console.log('x')
const put = (v: number): void => n.set(v)
const turn = (): void => n() > 0 ? n.set(0) : n.set(1)
export function Other() {
  const ready = (): void => n.set(2)
  const open = signal(false)

  return <Button onPress={() => { ready(); open.set(true) }}>{open() ? 'open' : 'closed'}</Button>
}
export function Page() {
  const ready = (): boolean => n() > 2
  const both = computed(() => n() > 1 && ready())
  const twice = function (s: string) { return s + s }
  const modes: Mode[] = ['grid', 'list']
  const mode = signal<Mode>('grid')
  const change = () => { const next = modes[(modes.indexOf(mode()) + 1) % modes.length]; if (next !== undefined) mode.set(next) }

  return (
    <Stack>
      <Button onPress={reset}>{both() ? 'yes' : 'no'}</Button>
      <Button onPress={() => { again(); more(); empty(); log(); put(4); turn() }}>{twice('a')}</Button>
      <Button onPress={change}>{modes.includes('list') ? modes.join() : mode()}</Button>
    </Stack>
  )
}`
  const emit = (target: (typeof TARGETS)[number]): string => {
    const { code, warnings } = transform(SOURCE, { target })
    expect(warnings, target).toEqual([])

    return code
  }

  it('a function without braces is written, and a name means what it is declared as', () => {
    const swift = emit('swift')
    expect(swift).toMatch(/func reset\(\)( -> Void)? \{/)
    expect(swift).toContain('n > 1 && ready()')
    expect(swift).toContain('let modes: [Mode] = [.grid, .list]')
    const kotlin = emit('kotlin')
    expect(kotlin).toMatch(/fun reset\(\)(: Unit)? \{/)
    expect(kotlin).toContain('n > 1L && ready()')
    expect(kotlin).toContain('val modes: List<Mode> = listOf(Mode.grid, Mode.list)')
  })

  it.runIf(isSwiftcAvailable())('compiles for iOS', () => {
    expect(validateSwiftWithStubs(emit('swift'))).toMatchObject({ ok: true })
  }, 600_000)

  it.runIf(isKotlincAvailable())('compiles for Android', () => {
    expect(validateKotlin(emit('kotlin'))).toMatchObject({ ok: true })
  }, 600_000)
})
