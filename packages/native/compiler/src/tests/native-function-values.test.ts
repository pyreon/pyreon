// A function in a list or a set. What each target has no type for is named, where it was a compiler message about code that
// nobody wrote. (That the functions which do lower are called: `native-handlers-execute.test.ts`.)
import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const app = (body: string): string => `import { Button } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'
export function App() {
  const count = signal(0)
  function save() { count.set(count() + 1) }
  function close() { count.set(0) }
  ${body}
  return <Button onPress={run}>go</Button>
}
`

const LIST = 'const run = () => { for (const step of STEPS) step() }'

describe('a list of functions', () => {
  it.each(['swift', 'kotlin'] as const)('%s: with other values in it stops the build', (target) => {
    for (const steps of ['[save, 3]', "['x', close]", '[() => save(), count()]']) {
      expect(() => transform(app(LIST.replace('STEPS', steps)), { target }), steps).toThrow(/This list holds functions and other values/)
    }
  })

  it.each(['swift', 'kotlin'] as const)('%s: with a missing one builds', (target) => {
    for (const steps of ['[save, close]', '[save, count() > 0 ? close : null]']) {
      expect(transform(app(`const run = () => { for (const step of ${steps}) step?.() }`), { target }).warnings, steps).toEqual([])
    }
  })
})

describe('a set of functions', () => {
  const source = app(LIST.replace('STEPS', 'new Set([save, close])'))

  it('stops an iOS build, which cannot compare two functions', () => {
    expect(() => transform(source, { target: 'swift' })).toThrow(/A `Set` of functions cannot be built on iOS.*Keep them in a list/)
  })

  it('builds for Android', () => {
    const { code, warnings } = transform(source, { target: 'kotlin' })
    expect(warnings).toEqual([])
    expect(code).toContain('for (step_ in (listOf(::save, ::close)).toMutableSet())')
    expect(code).toContain('step_()')
  })
})
