// Coverage: parse.ts `onMountCleanup` / `collectPatternNames` — an `onMount` whose teardown reads a local the
// mount body bound by DESTRUCTURING (`const { tag } = …`, `const [first, second] = …`). The mount and unmount hooks
// are separate closures natively, so such a teardown is lowered as an untracked effect whose one function keeps the
// local in the closure it returns.
import { describe, expect, it } from 'vitest'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const SRC = `import { signal } from '@pyreon/reactivity'
import { onMount } from '@pyreon/core'
import { Stack, Text } from '@pyreon/primitives'
const CONF = { tag: 'x', parts: ['a', 'b'] }
function release(s: string) {}
export function App() {
  const out = signal('')
  onMount(() => {
    const { tag } = CONF
    const [first, second] = CONF.parts
    out.set(tag + first + second)
    return () => release(first)
  })
  return <Stack><Text>{out()}</Text></Stack>
}`

describe('a teardown that reads a destructured mount local', () => {
  it('Swift: one effect function returning the teardown, run on appear and on disappear; compiles', () => {
    const { code, warnings } = transform(SRC, { target: 'swift' })
    expect(warnings).toEqual([])
    expect(code).toMatch(/private func __pyEffect0\(\) -> \(\(\) -> Void\)\? \{[\s\S]*let first = __pyDestr\d+\[0\][\s\S]*return \{ release\(first\) \}/)
    expect(code).toContain('.onDisappear { __pyEffect0Cleanup?(); __pyEffect0Cleanup = nil }')
    const r = validateSwiftWithStubs(code)
    expect(r.ok, r.error).toBe(true)
  })

  it('Kotlin: the teardown is the DisposableEffect`s onDispose; compiles', () => {
    const { code, warnings } = transform(SRC, { target: 'kotlin' })
    expect(warnings).toEqual([])
    expect(code).toContain('val cleanup = __pyEffect0()')
    expect(code).toContain('onDispose { cleanup?.invoke() }')
    const r = validateKotlin(code)
    expect(r.ok, r.error).toBe(true)
  })

  it('the rest of a list, and a hole, are read as mount locals too', () => {
    const src = SRC.replace('const [first, second] = CONF.parts', 'const [first, ...others] = CONF.parts\n    const [, second] = CONF.parts')
    expect(src).not.toBe(SRC)
    const { code, warnings } = transform(src, { target: 'kotlin' })
    expect(warnings).toEqual([])
    expect(code).toContain('return { release(first) }')
    expect(code).toContain('onDispose { cleanup?.invoke() }')
  })

  it.each([
    ['the rest of an object', (src: string) => src.replace('const { tag } = CONF', 'const { tag, ...restConf } = CONF')],
    ['a default of a pattern', (src: string) => src.replace('const { tag } = CONF', "const { tag, extra: { more } = { more: 'z' } } = CONF")],
  ])('%s stops the build', (_name, change) => {
    for (const target of ['swift', 'kotlin'] as const) expect(() => transform(change(SRC), { target })).toThrow(/have no form in a pattern there/)
  })
})
