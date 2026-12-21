/**
 * `toast()` returns the toast's id on the web, and `PyreonToast.add` returns it as a `String` on both targets: a value
 * read of the call (`const id = computed(() => toast('hi'))`) is typed `String`, not Swift `Any` (#5212 review).
 */
import { describe, expect, it } from 'vitest'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'

const SRC = `import { Text } from '@pyreon/primitives'
import { computed } from '@pyreon/reactivity'
import { toast } from '@pyreon/toast'
export function App() {
  const id = computed(() => toast('hi'))
  return <Text>{id()}</Text>
}
`

describe('the value of toast() is its id, a String', () => {
  it('swift: typed String, no warning, compiles', () => {
    const { code, warnings } = transform(SRC, { target: 'swift' })
    expect(warnings).toEqual([])
    expect(code).toContain('private var id: String {')
    if (isSwiftcAvailable()) {
      const v = validateSwiftWithStubs(code)
      expect(v.ok, v.error).toBe(true)
    }
  })
  it('kotlin: no warning, compiles', () => {
    const { code, warnings } = transform(SRC, { target: 'kotlin' })
    expect(warnings).toEqual([])
    if (isKotlincAvailable()) {
      const v = validateKotlin(code)
      expect(v.ok, v.error).toBe(true)
    }
  })
})
