// Coverage: effect-deps.ts — the re-run triggers of an `effect(fn)` whose body uses every statement kind
// `forEachBodyExpr` walks: an assignment, `while` / `do…while`, `for…of`, a counted `for` (with a step), `switch`, `throw` and
// `try / catch / finally`. Each statement reads a DIFFERENT signal, so each one's read must reach the trigger list on
// both targets (`.onChange(of:)` on Swift, the `DisposableEffect` keys on Kotlin): a statement kind the walk skipped
// would drop exactly one trigger, and the effect would not re-run when that signal changes, unlike the web.
import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const SRC = `import { signal, effect } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'
export function App() {
  const sAssign = signal(1)
  const sWhile = signal(2)
  const sDo = signal(3)
  const sItems = signal<number[]>([1, 2])
  const sTo = signal(4)
  const sSwitch = signal('a')
  const sCase = signal('b')
  const sThrow = signal('boom')
  const sTry = signal(5)
  const sCatch = signal(6)
  const sFinally = signal(7)
  const out = signal(0)
  effect(() => {
    let acc = 0
    acc = sAssign()
    while (acc < sWhile()) { acc = acc + 1 }
    do { acc = acc + 1 } while (acc < sDo())
    for (const it of sItems()) { acc = acc + it }
    for (let i = 0; i < sTo(); i += 2) { acc = acc + i }
    switch (sSwitch()) {
      case sCase():
        acc = acc + 1
        break
      default:
        acc = acc + 2
    }
    if (acc > 1000) throw new Error(sThrow())
    try { acc = acc + sTry() } catch (e) { acc = acc + sCatch() } finally { out.set(acc + sFinally()) }
  })
  return (<Stack><Text>{String(out())}</Text></Stack>)
}`

const TRIGGERS = ['sAssign', 'sWhile', 'sDo', 'sItems', 'sTo', 'sSwitch', 'sCase', 'sThrow', 'sTry', 'sCatch', 'sFinally']

describe('effect(fn) triggers through every statement kind', () => {
  it('Swift: one .onChange(of:) per signal read anywhere in the body, and none for the written signal', () => {
    const { code } = transform(SRC, { target: 'swift' })
    // Only the TRIGGERS are this file's subject. How a run is called is not: this body can throw, and a throwing run
    // terminates the app natively where the web keeps running (named by a warning; locked as a known gap in
    // cov-helpers2-known-bugs.test.ts, "a throwing effect() keeps the app running").
    for (const name of TRIGGERS) expect(code, name).toMatch(new RegExp(`\\.onChange\\(of: ${name}\\) \\{ (?:try! )?__pyEffect0\\(\\) \\}`))
    expect(code).not.toContain('.onChange(of: out)')
  })

  it('Kotlin: the DisposableEffect is keyed by the same reads, in source order', () => {
    const { code } = transform(SRC, { target: 'kotlin' })
    expect(code).toContain(`DisposableEffect(${TRIGGERS.join(', ')}) {`)
  })
})
