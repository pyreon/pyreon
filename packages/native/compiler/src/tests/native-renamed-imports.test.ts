// A primitive imported from @pyreon/primitives under another name (`import { Video as Clip }`) lowers as the exported
// component (#5268). Every element lowering and the emitters' dispatch key on the exported name, so `<Clip>` was
// emitted as an unresolved `Clip(…)`, `<Label>` (Text) as the chart-only Label, and `<Col>` (Stack) as a grid column.
import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const APP = `import { Video as Clip, Text as Label, Stack as Col } from '@pyreon/primitives'
export function App() {
  return <Col><Clip src="https://example.com/a.mp4" /><Label>hi</Label></Col>
}`

const PLAIN = `import { Video, Text, Stack } from '@pyreon/primitives'
export function App() {
  return <Stack><Video src="https://example.com/a.mp4" /><Text>hi</Text></Stack>
}`

describe('a renamed Pyreon component import lowers as the exported component (#5268)', () => {
  for (const target of ['swift', 'kotlin'] as const) {
    it(`${target}: the same emit as the unrenamed import, with no warning`, () => {
      const renamed = transform(APP, { target })
      expect(renamed.warnings).toEqual([])
      expect(renamed.code).toBe(transform(PLAIN, { target }).code)
    })
  }
  // The SDK lane links the runtime's free helpers, not its views (`PyreonVideoPlayer`), so it takes the stub lane, which
  // declares them.
  it.runIf(isSwiftcAvailable())('swiftc accepts it', () => {
    const r = validateSwiftWithStubs(transform(APP, { target: 'swift' }).code ?? '')
    expect(r.ok, r.error).toBe(true)
  }, 180_000)
  it.runIf(isKotlincAvailable())('kotlinc compiles it', () => {
    const r = validateKotlin(transform(APP, { target: 'kotlin' }).code ?? '')
    expect(r.ok, r.error).toBe(true)
  }, 180_000)
  it('a component of @pyreon/core, and one imported under both names', () => {
    const app = (imports: string, show: string, each: string, text: string) => `import { signal } from '@pyreon/reactivity'
${imports}
export function App() {
  const on = signal(true)
  const xs = signal([1, 2])
  return <Stack><${show} when={() => on()}><Text>on</Text></${show}><${each} each={xs} by={(x) => x}>{(x) => <${text}>{String(x)}</${text}>}</${each}></Stack>
}`
    const renamed = app("import { Show as When, For as Each } from '@pyreon/core'\nimport { Stack, Text, Text as Label } from '@pyreon/primitives'", 'When', 'Each', 'Label')
    const plain = app("import { Show, For } from '@pyreon/core'\nimport { Stack, Text } from '@pyreon/primitives'", 'Show', 'For', 'Text')
    for (const target of ['swift', 'kotlin'] as const) {
      const r = transform(renamed, { target })
      expect(r.warnings, target).toEqual([])
      expect(r.code, target).toBe(transform(plain, { target }).code)
    }
  })
  // Swift renames a file binding that shadows a runtime name (`Text` → `Text_`, swift-reserved-rename.ts) before the
  // parse, so the alias lowers. Kotlin has no such rename: the build stops at the element.
  it('a rename whose exported name the file binds to something else: lowered on Swift, refused on Kotlin', () => {
    const src = `import { Text as Label } from '@pyreon/primitives'
function Text() { return <Label>x</Label> }
export function App() { return <Text /> }`
    const swift = transform(src, { target: 'swift' })
    expect(swift.warnings).toEqual([])
    expect(swift.code).toContain('struct Text_: View {\n  var body: some View {\n    Text("x")')
    // The output would call the file's own `Text(text: String)` for the label, also where no element uses it.
    const besides = src.replace('<Text />', '<Label>y</Label>')
    for (const text of [src, besides]) {
      expect(() => transform(text, { target: 'kotlin' })).toThrow('`<Label>` is the built-in `Text`, and a component of this app is named `Text` too: a native build for Android would call that one in its place. Give the component another name, for example `AppText`.')
    }
    expect(transform(besides, { target: 'swift' }).code).toContain('struct App: View {\n  var body: some View {\n    Text("y")')
  })
})

it('an element of another package under a built-in name: the message says where the built-in one is from', () => {
  const app = (tag: string): string => `import { ${tag} as Mine } from '@pyreon/ui-components'\nexport function App() { return <Mine /> }`
  expect(() => transform(app('Show'), { target: 'swift' })).toThrow('`<Mine>` is `Show` of @pyreon/ui-components, which has no native lowering, and a native build would show the built-in `Show` in its place. Import `Show` from @pyreon/core for iOS and Android')
  expect(() => transform(app('Button'), { target: 'swift' })).toThrow('would show the built-in `Button` in its place. Import `Button` from @pyreon/primitives for iOS and Android')
})
