// M3.2b — `const linking = useLinking()` platform-API hook lowering.
//
// The third imperative platform-API hook (after haptics + share), reusing
// the same recognition → emit → runtime pipeline. Analog = useShare:
// decl-recognition only, member method call flows through unchanged, string
// arg passes straight through (no arg rewriting).
//
// Swift:  `@State private var linking = PyreonLinking()` — no ctor arg;
//         `linking.openUrl("...")` flows through to `UIApplication.shared.open`.
// Kotlin: `val linkingCtx = LocalContext.current` + `remember { PyreonLinking(linkingCtx) }`
//         (Android needs a Context for `startActivity(ACTION_VIEW)`).
//
// Behaviour is device-proven in examples/native-counter/ios's XCUITest
// (tapping Open backgrounds the app / foregrounds Safari — an observable
// proof). This spec locks the EMIT SHAPE + is the bisect target.

import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const SRC = `import { useLinking } from '@pyreon/hooks'
export function App() {
  const linking = useLinking()
  return <Button onClick={() => linking.openUrl('https://pyreon.dev')}>Open</Button>
}`

describe('M3.2b useLinking platform-API hook emit', () => {
  it('Swift emits an @State PyreonLinking + passes openUrl through', () => {
    const out = transform(SRC, { target: 'swift' })
    expect(out.code).toContain('@State private var linking = PyreonLinking()')
    expect(out.code).toContain('linking.openUrl("https://pyreon.dev")')
    expect(out.warnings).toEqual([])
  })

  it('Kotlin hoists LocalContext + remembers PyreonLinking', () => {
    const out = transform(SRC, { target: 'kotlin' })
    expect(out.code).toContain('val linkingCtx = LocalContext.current')
    expect(out.code).toContain('val linking = remember { PyreonLinking(linkingCtx) }')
    expect(out.code).toContain('linking.openUrl("https://pyreon.dev")')
    expect(out.warnings).toEqual([])
  })

  it('useLinking + useShare + useHaptics coexist (three imperative hooks, one component)', () => {
    const src = `import { useLinking, useShare, useHaptics } from '@pyreon/hooks'
export function App() {
  const l = useLinking()
  const s = useShare()
  const h = useHaptics()
  return <Button onClick={() => { h.impact('light'); s.url('https://x.dev'); l.openUrl('https://x.dev') }}>x</Button>
}`
    const sw = transform(src, { target: 'swift' })
    expect(sw.code).toContain('@State private var l = PyreonLinking()')
    expect(sw.code).toContain('@State private var s = PyreonShare()')
    expect(sw.code).toContain('@State private var h = PyreonHaptics()')
    expect(sw.warnings).toEqual([])
    const kt = transform(src, { target: 'kotlin' })
    expect(kt.code).toContain('val l = remember { PyreonLinking(lCtx) }')
    expect(kt.code).toContain('val s = remember { PyreonShare(sCtx) }')
    expect(kt.warnings).toEqual([])
  })
})

// `openUrl(url, { schemes: ['myapp'] })`: the options object is the runtime's own type on both targets.
const OPTIONS = `import { useLinking, type PyreonOpenUrlOptions } from '@pyreon/hooks'
import { signal } from '@pyreon/reactivity'
import { Button, Stack } from '@pyreon/primitives'
const SCHEMES = ['myapp', 'other']
interface Row { schemes?: string[]; title: string }
function LinkButton(props: { onOpen: (url: string) => void }) {
  return <Button onPress={() => props.onOpen('https://pyreon.dev')}>go</Button>
}
export function Links(props: { row: Row }) {
  const linking = useLinking()
  const { openUrl } = useLinking()
  const order = signal(42)
  const options = { schemes: ['myapp'] }
  const typed: PyreonOpenUrlOptions = { schemes: SCHEMES }
  return (
    <Stack>
      <Button onPress={() => linking.openUrl('myapp://orders/42', { schemes: ['myapp'] })}>literal</Button>
      <Button onPress={() => openUrl(\`myapp://orders/\${order()}\`, { schemes: SCHEMES })}>destructured</Button>
      <Button onPress={() => linking.openUrl('myapp://orders/42', { schemes: props.row.schemes })}>may be missing</Button>
      <Button onPress={() => linking.openUrl('myapp://orders/42', options)}>bound</Button>
      <Button onPress={() => linking.openUrl('myapp://orders/42', typed)}>typed</Button>
      <Button onPress={() => linking.openUrl('https://pyreon.dev')}>none</Button>
      <LinkButton onOpen={linking.openUrl} />
      <LinkButton onOpen={openUrl} />
    </Stack>
  )
}`

describe('openUrl with the schemes option', () => {
  it.each([
    ['swift', [
      'linking.openUrl("myapp://orders/42", PyreonOpenUrlOptions(schemes: ["myapp"]))',
      '__pyDestr0.openUrl("myapp://orders/\\(order)", PyreonOpenUrlOptions(schemes: SCHEMES))',
      'linking.openUrl("myapp://orders/42", PyreonOpenUrlOptions(schemes: row.schemes))',
      'linking.openUrl("myapp://orders/42", options)',
      'linking.openUrl("myapp://orders/42", typed)',
      'linking.openUrl("https://pyreon.dev")',
    ]],
    ['kotlin', [
      'linking.openUrl("myapp://orders/42", PyreonOpenUrlOptions(schemes = listOf("myapp")))',
      '__pyDestr0.openUrl("myapp://orders/${order}", PyreonOpenUrlOptions(schemes = SCHEMES))',
      'linking.openUrl("myapp://orders/42", PyreonOpenUrlOptions(schemes = row.schemes))',
      'linking.openUrl("myapp://orders/42", options)',
      'linking.openUrl("myapp://orders/42", typed)',
      'linking.openUrl("https://pyreon.dev")',
    ]],
  ] as const)('%s: every way to write it reaches the runtime type, with no warning', (target, lines) => {
    const out = transform(OPTIONS, { target })
    expect(out.warnings).toEqual([])
    for (const line of lines) expect(out.code).toContain(line)
  })

  it.each([
    ['an option it does not have', `linking.openUrl('https://pyreon.dev', { target: '_blank' })`, /`target`, which `PyreonOpenUrlOptions` does not declare/],
    ['no URL', `linking.openUrl()`, /it is passed 0 arguments and declares 1 to 2/],
    ['a third argument', `linking.openUrl('https://pyreon.dev', {}, 1)`, /it is passed 3 arguments and declares 1 to 2/],
  ])('%s is a compile error', (_, call, message) => {
    const src = SRC.replace(`linking.openUrl('https://pyreon.dev')`, call)
    for (const target of ['swift', 'kotlin'] as const) expect(() => transform(src, { target })).toThrow(message)
  })

  it.runIf(isSwiftcAvailable())('swiftc accepts it', () => {
    const v = validateSwiftWithStubs(transform(OPTIONS, { target: 'swift' }).code)
    expect(v.ok, v.ok ? '' : String(v.error)).toBe(true)
  }, 180_000)

  it.runIf(isKotlincAvailable())('kotlinc accepts it', () => {
    const v = validateKotlin(transform(OPTIONS, { target: 'kotlin' }).code)
    expect(v.ok, v.ok ? '' : String(v.error)).toBe(true)
  }, 180_000)
})
