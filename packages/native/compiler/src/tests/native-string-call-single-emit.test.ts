/**
 * `String(x)` emits `x` once. The enum raw-value read (#4989) emitted the argument to ask whether it is an enum, then
 * emitted it again for the spelling it returned, so every warning recorded while emitting `x` was recorded twice:
 * `String(strict(n()))` over a throwing helper named the uncaught call twice on both targets.
 */
import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const SOURCE = (child: string): string => `import { signal } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'

function strict(n: number): number {
  if (n < 0) throw new Error('negative')
  return n
}

export function Screen() {
  const n = signal(4)
  return <Stack><Text>{${child}}</Text></Stack>
}
`

describe('String(x) emits its argument once', () => {
  for (const target of ['swift', 'kotlin'] as const) {
    it(`${target}: a throwing call inside String() is named once, as without String()`, () => {
      const bare = transform(SOURCE('strict(n())'), { target, filename: 'Screen.tsx' }).warnings
      const wrapped = transform(SOURCE('String(strict(n()))'), { target, filename: 'Screen.tsx' }).warnings
      expect(bare.length).toBe(1)
      expect(wrapped).toEqual(bare)
    })
  }
})
