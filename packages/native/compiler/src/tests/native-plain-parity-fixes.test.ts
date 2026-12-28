import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { transform } from './first-party-plugins'

// Anonymous record names include a stable hash of their source location, so
// that detail differs even when the emitted programs are equal.
const normalizeAnonymousRecordNames = (code: string): string => code.replace(/__Obj\d+_[a-z0-9]+/g, '__Obj')

// Two PMTC defects surfaced by migrating the native examples to Plain Mode.

// A real app that exercises the counters (timeline strips + host-state
// renames) — a small synthetic fixture did not reach them and passed against
// the broken build.
const TASKS_APP = fileURLToPath(new URL('../../../../../examples/native-tasks/src/TasksApp.tsx', import.meta.url))

describe('PMTC emit is a pure function of its source', () => {
  it.each(['swift', 'kotlin'] as const)('%s: compiling the same file twice yields identical output', (target) => {
    // Module-level name counters (timeline strips, host-state renames) were
    // never reset between transform() calls, so generated names depended on
    // what else the process had compiled first — CLI builds, watchers, tests.
    const src = readFileSync(TASKS_APP, 'utf8')
    const a = transform(src, { target, filename: TASKS_APP }).code
    const b = transform(src, { target, filename: TASKS_APP }).code
    expect(b).toBe(a)
  })
})

// SwiftUI and Compose are told what an effect depends on by the names in its
// body, so Plain Mode writes no tracking prologue for them: a guarded read is a
// trigger all the same.
describe('a Plain Mode effect or derived with a guarded read', () => {
  // [params, effect body, triggers on iOS, triggers on Android]
  const SHAPES: Record<string, [string, string, string[], string]> = {
    state: ['{ shown }: { shown: boolean }', 'if (shown) save(count)', ['shown', 'count'], 'shown, count'],
    'deep state': ['{ shown }: { shown: boolean }', 'if (shown) save(form.title)', ['shown', 'String(describing: form)'], 'shown, form'],
    'a prop': ['{ shown, label }: { shown: boolean; label: string }', 'if (shown) save(label)', ['shown', 'label'], 'shown, label'],
    'a renamed prop': ['{ shown, label: text }: { shown: boolean; label: string }', 'if (shown) save(text)', ['shown', 'label'], 'shown, label'],
    'a prop with a default': ['{ shown, size = 3 }: { shown: boolean; size?: number }', 'if (shown) save(size)', ['shown', 'size'], 'shown, size'],
    'a prop whose default reads another': [
      '{ shown, label, text = label }: { shown: boolean; label: string; text?: string }',
      'if (shown) save(text)',
      ['shown', 'text', 'label'],
      'shown, text, label',
    ],
    '&&': ['{ shown, label }: { shown: boolean; label: string }', 'shown && save(label)', ['shown', 'label'], 'shown, label'],
    'a ternary': ['{ shown, label }: { shown: boolean; label: string }', "save(shown ? label : 'off')", ['shown', 'label'], 'shown, label'],
    'an early return': ['{ shown, label }: { shown: boolean; label: string }', 'if (!shown) return; save(label); save(count)', ['shown', 'label', 'count'], 'shown, label, count'],
  }

  describe.each(Object.entries(SHAPES))('%s', (_label, [params, body, swift, kotlin]) => {
    const src = `import { state, effect } from '@pyreon/core/plain'
import { Text } from '@pyreon/primitives'
export function D(${params}) {
  let count = state(0)
  let form = state({ title: 'a' })
  effect(() => { ${body} })
  return <Text>{count}</Text>
}`

    it('runs again on every name it reads', () => {
      const ios = transform(src, { target: 'swift', filename: 'd.tsx' })
      const android = transform(src, { target: 'kotlin', filename: 'd.tsx' })
      expect([...ios.code.matchAll(/\.onChange\(of: (.*?)\) \{ __pyEffect0/g)].map((m) => m[1])).toEqual(swift)
      expect(android.code).toContain(`DisposableEffect(${kotlin}) {`)
    })

    it('has nothing else in it and warns about nothing', () => {
      const ios = transform(src, { target: 'swift', filename: 'd.tsx' })
      const android = transform(src, { target: 'kotlin', filename: 'd.tsx' })
      expect([ios.warnings, android.warnings]).toEqual([[], []])
      expect(`${ios.code}\n${android.code}`.split('\n').filter((line) => line.trim() === '""')).toEqual([])
    })
  })


  const plain = `import { state, derived } from '@pyreon/core/plain'
import { Text } from '@pyreon/primitives'
export function D() {
  let pick = state(-1)
  let items = state.raw([{ name: 'a' }])
  const label = derived(() => (pick < 0 ? 'none' : items[pick]!.name))
  return <Text>{label}</Text>
}`
  const classic = `import { signal, computed } from '@pyreon/reactivity'
import { Text } from '@pyreon/primitives'
export function D() {
  const pick = signal(-1)
  const items = signal([{ name: 'a' }])
  const label = computed(() => (pick() < 0 ? 'none' : items()[pick()]!.name))
  return <Text>{label()}</Text>
}`
  it.each(['swift', 'kotlin'] as const)('%s: a derived emits exactly like the classic twin', (target) => {
    const p = transform(plain, { target, filename: 'd.tsx' })
    const c = transform(classic, { target, filename: 'd.tsx' })
    expect(normalizeAnonymousRecordNames(p.code)).toBe(normalizeAnonymousRecordNames(c.code))
    expect(p.warnings).toEqual(c.warnings)
  })

  it('a real comma expression with side effects still warns', () => {
    const src = `import { signal, computed } from '@pyreon/reactivity'
import { Text } from '@pyreon/primitives'
export function E() {
  const a = signal(1)
  const v = computed(() => (log(a()), a() + 1))
  return <Text>{v()}</Text>
}`
    const r = transform(src, { target: 'swift', filename: 'e.tsx' })
    expect(r.warnings.some((w) => w.includes('SequenceExpression'))).toBe(true)
  })
})
