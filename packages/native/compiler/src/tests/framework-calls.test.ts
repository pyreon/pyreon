// Every framework call a first-party lowering recognizes is classified by what its RESULT lowers to natively
// (`framework-calls.ts`): the ownership check exempts writes only through a runtime class. A plugin that adds a call
// without classifying it fails here, so the exemption can never widen by a package prefix again.
import { describe, expect, it } from 'vitest'
import { FIRST_PARTY_PLUGINS } from '../../../../../scripts/native-first-party-plugins'
import { BUILT_IN_PLUGINS } from '../built-in-plugins'
import { FRAMEWORK_CALL_RESULTS } from '../framework-calls'
import { transform } from './first-party-plugins'

/** The reactivity calls the compiler lowers itself (not through a plugin's `calls`). */
const COMPILER_LOWERED = ['signal', 'computed', 'untrack', 'batch']

function recognizedCalls(): string[] {
  const names = new Set<string>(COMPILER_LOWERED)
  for (const p of [...FIRST_PARTY_PLUGINS, ...BUILT_IN_PLUGINS]) {
    for (const n of Object.keys(p.calls ?? {})) names.add(n)
    for (const n of Object.keys(p.statementCalls ?? {})) names.add(n)
  }

  return [...names].sort()
}

describe('framework call results, by what they lower to', () => {
  it('classifies every call a lowering recognizes, and nothing else', () => {
    const recognized = recognizedCalls()
    expect(recognized.filter((n) => !(n in FRAMEWORK_CALL_RESULTS))).toEqual([])
    expect(Object.keys(FRAMEWORK_CALL_RESULTS).filter((n) => !recognized.includes(n)).sort()).toEqual([])
  })

  it('names a write through untrack(() => v) / batch(() => v): they lower to the value (a struct copy on iOS)', () => {
    for (const call of ['untrack', 'batch']) {
      const src = `import { signal, ${call} } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
let state = ${call}(() => ({ count: 0 }))
export function App() {
  const label = signal('')
  const go = () => { const snap = state; state.count = state.count + 1; label.set(String(snap.count)) }
  return <Stack><Text>{label()}</Text><Button onPress={go}>go</Button></Stack>
}`
      for (const target of ['swift', 'kotlin'] as const) {
        const { warnings } = transform(src, { target })
        expect(warnings.some((w) => w.includes('The write to `state.count` is not proven')), `${call} ${target}`).toBe(true)
      }
    }
  })

  it('does not name a write through a runtime class handle (useLatest)', () => {
    const src = `import { signal } from '@pyreon/reactivity'
import { useLatest } from '@pyreon/hooks'
import { Button, Stack, Text } from '@pyreon/primitives'
export function App() {
  const last = useLatest(0)
  const taps = signal(0)
  return <Stack><Text>{String(last.current)}</Text><Button onPress={() => { last.current = taps() }}>go</Button></Stack>
}`
    for (const target of ['swift', 'kotlin'] as const) {
      expect(transform(src, { target }).warnings.filter((w) => w.includes('not proven')), target).toEqual([])
    }
  })
})
