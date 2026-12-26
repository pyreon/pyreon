// Coverage: parse.ts `parseThrow` / `errorConstructionMessage` / `parseTry` — the throw and catch shapes the throw
// suites do not write, each asserted on the emit or on the named warning, on both targets:
//
//   - `throw new Error()` with no message throws an empty message;
//   - `new Error(m, { cause })` (two arguments), a constructor whose name does not end in `Error`, and a call through
//     a member (`errors.make('x')`) throw some other value: each is named and dropped in a handler, and stops the
//     build in a function that the page calls, which would show what comes after it;
//   - a destructured catch binding (`catch ({ message })`) is named; the catch body is kept (Kotlin).
import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const app = (body: string) => `import { signal } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
class Oops { constructor(public m: string) {} }
const errors = { make: (m: string) => new Error(m) }
export function App() {
  const out = signal('')
  const go = () => {
    ${body}
  }
  return <Stack><Text>{out()}</Text><Button onPress={go}>go</Button></Stack>
}`

const DROPPED = 'this one throws some other value, so it was dropped and the code after it would keep running'

describe('throw shapes', () => {
  it('`throw new Error()` throws an empty message', () => {
    const src = app("if (out() === '') throw new Error()\n    out.set('ok')")
    expect(transform(src, { target: 'swift' }).code).toContain('throw PyreonThrown(message: "")')
    expect(transform(src, { target: 'kotlin' }).code).toContain('throw PyreonThrown("")')
  })

  it.each([
    ['an Error with a second (options) argument', "throw new Error('x', { cause: 'y' })"],
    ['a constructor not named …Error', "throw new Oops('x')"],
    ['a call through a member', "throw errors.make('x')"],
  ])('%s is named and dropped', (_label, stmt) => {
    for (const target of ['swift', 'kotlin'] as const) {
      expect(transform(app(stmt), { target }).warnings.join('\n'), target).toContain(DROPPED)
    }
  })

  it.each(['swift', 'kotlin'] as const)('one that has no native form stops the build where the page runs it (%s)', (target) => {
    const page = (run: string, thrown: string) => `import { Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'
const errors = { make: (m: string) => new Error(m) }
const open = signal(true)
function check(): string { if (!open()) throw ${thrown}; return 'x' }
export function App() { ${run} }`
    for (const run of ['return <Text>{check()}</Text>', 'const x = check(); return <Text>{x}</Text>', 'const x = check(); return <Text>x</Text>']) {
      expect(() => transform(page(run, "errors.make('no')"), { target }), run).toThrow(/`throw` in a component's body .* Or throw an `Error` with a message, which lowers\./)
      expect(() => transform(page(run, "new Error('no')"), { target }), run).not.toThrow()
    }
  })

  it('a destructured catch binding is named, and the catch body is kept', () => {
    const src = app("try { out.set('a') } catch ({ message }) { out.set('caught') }")
    for (const target of ['swift', 'kotlin'] as const) {
      expect(transform(src, { target }).warnings.join('\n'), target).toContain('A destructured `catch` binding (`catch ({ message })`) is not lowered to native')
    }
    // Kotlin keeps the catch (Swift drops a `catch` whose `do` cannot throw, which swiftc would flag as unreachable).
    expect(transform(src, { target: 'kotlin' }).code).toMatch(/\} catch \(pyreonCaught: Exception\) \{\n\s+out = "caught"/)
  })
})
