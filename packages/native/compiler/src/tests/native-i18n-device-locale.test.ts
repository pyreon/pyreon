// #4966: `preferredLocales()` / `matchLocale()` from `@pyreon/i18n` lower to the co-located `PyreonLocales` runtime on
// both targets, and `createI18n({ locale: matchLocale(…) })` seeds `PyreonI18n` with the device's best match. Before,
// the only spellings an app had (`navigator.language`, `Intl.DateTimeFormat().resolvedOptions().locale`) emitted
// verbatim and failed the native build.
//
// Proof here: the exact emit on both targets, a warning-free compile of it with swiftc and kotlinc against the
// stubs, and (macOS) swiftc against the REAL runtime sources in one module, which is where a name collision or a
// signature drift between the emit and `PyreonLocales.swift` would show. The runtime's BEHAVIOUR is held to the web
// `matchLocale` by the shared case table (`@pyreon/i18n`'s `locale-match.test.ts` + both native suites).

import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable, isSwiftUIAvailable } from '../validate'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'
import { swiftErrorLines, typecheckAgainstRealRuntime } from './real-runtime-swift'

const RECIPE = `
import { createI18n, matchLocale, preferredLocales } from '@pyreon/i18n'
import { Stack, Text, Button } from '@pyreon/primitives'

const SUPPORTED = ['en', 'cs', 'pt-BR']

export function App() {
  const i18n = createI18n({
    locale: matchLocale(preferredLocales(), ['en', 'cs', 'pt-BR'], 'en'),
    messages: { en: { hi: 'Hi' }, cs: { hi: 'Ahoj' }, 'pt-BR': { hi: 'Olá' } },
    fallbackLocale: 'en',
  })
  const tags = preferredLocales()
  const best = matchLocale(tags, SUPPORTED, 'en')
  return (
    <Stack>
      <Text>{i18n.t('hi')}</Text>
      <Text>{preferredLocales().join(', ')}</Text>
      <Text>{best}</Text>
      <Button onPress={() => i18n.locale.set(matchLocale(['cs'], SUPPORTED, 'en'))}>Czech</Button>
    </Stack>
  )
}
`

const swift = () => transform(RECIPE, { target: 'swift' })
const kotlin = () => transform(RECIPE, { target: 'kotlin' })

describe('preferredLocales / matchLocale lowering (#4966)', () => {
  it('Swift: seeds PyreonI18n from PyreonLocales.match and lowers both functions', () => {
    const r = swift()
    expect(r.warnings).toEqual([])
    expect(r.code).toContain(
      '@State private var i18n = PyreonI18n(locale: PyreonLocales.match(PyreonLocales.preferred(), ["en", "cs", "pt-BR"], "en"), messages:',
    )
    expect(r.code).toContain('let tags = PyreonLocales.preferred()')
    expect(r.code).toContain('let best = PyreonLocales.match(tags, SUPPORTED, "en")')
    expect(r.code).toContain('PyreonLocales.preferred().joined(separator: ", ")')
    expect(r.code).toContain('i18n.locale = PyreonLocales.match(["cs"], SUPPORTED, "en")')
    expect(r.code).not.toMatch(/\b(preferredLocales|matchLocale|navigator)\b/)
  })

  it('Kotlin: seeds PyreonI18n from PyreonLocales.match inside remember and lowers both functions', () => {
    const r = kotlin()
    expect(r.warnings).toEqual([])
    expect(r.code).toContain(
      'val i18n = remember { PyreonI18n(initialLocale = PyreonLocales.match(PyreonLocales.preferred(), listOf("en", "cs", "pt-BR"), "en"), messages =',
    )
    expect(r.code).toContain('val tags = PyreonLocales.preferred()')
    expect(r.code).toContain('val best = PyreonLocales.match(tags, SUPPORTED, "en")')
    expect(r.code).toContain('PyreonLocales.preferred().joinToString(", ")')
    expect(r.code).toContain('i18n.locale = PyreonLocales.match(listOf("cs"), SUPPORTED, "en")')
    expect(r.code).not.toMatch(/\b(preferredLocales|matchLocale|navigator)\b/)
  })

  it('an aliased import still lowers; a same-named local function does not', () => {
    const aliased = transform(
      `import { createI18n, matchLocale as pick, preferredLocales as prefs } from '@pyreon/i18n'
import { Text } from '@pyreon/primitives'
export function App() {
  const i18n = createI18n({ locale: pick(prefs(), ['en', 'cs'], 'en'), messages: { en: { hi: 'Hi' } } })
  return <Text>{i18n.t('hi')}</Text>
}`,
      { target: 'swift' },
    )
    expect(aliased.code).toContain('PyreonI18n(locale: PyreonLocales.match(PyreonLocales.preferred(), ["en", "cs"], "en")')

    const local = transform(
      `import { createI18n } from '@pyreon/i18n'
import { Text } from '@pyreon/primitives'
function matchLocale(a: string[], b: string[], c: string): string { return c }
export function App() {
  const i18n = createI18n({ locale: matchLocale([], ['en'], 'en'), messages: { en: { hi: 'Hi' } } })
  return <Text>{i18n.t('hi')}</Text>
}`,
      { target: 'swift' },
    )
    expect(local.code).not.toContain('PyreonLocales')
    expect(local.warnings.some((w) => w.includes('createI18n declaration `i18n`') && w.includes('matchLocale'))).toBe(true)
  })

  it('any other non-literal locale keeps the named decline, unchanged', () => {
    const r = transform(
      `import { createI18n } from '@pyreon/i18n'
import { Text } from '@pyreon/primitives'
export function App(props: { start: string }) {
  const i18n = createI18n({ locale: props.start, messages: { en: { hi: 'Hi' } } })
  return <Text>{i18n.t('hi')}</Text>
}`,
      { target: 'kotlin' },
    )
    expect(r.code).not.toContain('PyreonI18n(')
    expect(r.warnings.some((w) => w.includes('`locale` field is missing or not a string literal'))).toBe(true)
  })

  it.runIf(isSwiftcAvailable())('Swift emit typechecks against the stubs', () => {
    const v = validateSwiftWithStubs(swift().code)
    expect(v.ok, v.error).toBe(true)
  })

  it.runIf(isKotlincAvailable())('Kotlin emit typechecks against the stubs', () => {
    const v = validateKotlin(kotlin().code)
    expect(v.ok, v.error).toBe(true)
  })

  it.runIf(isSwiftUIAvailable())(
    'Swift emit typechecks against the REAL runtime sources and the iOS SDK',
    () => {
      const diagnostics = typecheckAgainstRealRuntime([{ name: 'DeviceLocaleApp.swift', code: swift().code }])
      if (diagnostics !== null) expect.fail(`swiftc -typecheck failed against the real runtime:\n${swiftErrorLines(diagnostics)}`)
    },
    180_000,
  )
})
