// A zero-argument call of a handler-local binding that holds a FUNCTION was emitted without its call: `cb()` became
// `cb`, the same bare read a signal's `count()` lowers to. Only a closure LITERAL (`const f = () => …`) was known to be
// callable, so `const cb = f` and `let g: () => string` (assigned later) were read as values: `f() + cb + g` did not
// compile on Swift ("binary operator '+' cannot be applied to … '() -> String'") and on Kotlin it is
// `String + Function0`, which COMPILES and shows the lambda's debug text on Android. Both targets, compiled.
import { describe, expect, it } from 'vitest'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const SRC = `import { signal } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
export function App() {
  const out = signal('')
  const n = signal(1)
  const go = () => {
    const f = () => 'x' + String(n())
    const cb = f
    let g: () => string
    g = f
    out.set(f() + cb() + g() + String(n()))
  }
  return <Stack><Text>{out()}</Text><Button onPress={go}>go</Button></Stack>
}`

describe('a local bound to a function is called, not read', () => {
  for (const target of ['swift', 'kotlin'] as const) {
    it(target, () => {
      const { code, warnings } = transform(SRC, { target })
      expect(warnings).toEqual([])
      expect(code).toContain('out = f() + cb() + g() + ')
      // The signal is still a bare read.
      expect(code).not.toContain('n()')
      const r = target === 'swift' ? validateSwiftWithStubs(code) : validateKotlin(code)
      expect(r.ok, r.error).toBe(true)
    })
  }
})
