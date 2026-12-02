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

  // The seed is a Swift @State STORED-PROPERTY initializer, which cannot see the component (its props, signals, body
  // locals or helpers); Compose's remember {} can. A component-local list used to pass straight through: Kotlin
  // compiled, swiftc failed with "cannot find 'supported' in scope", and nothing warned. Every argument is now read
  // at compile time, and what cannot be read is named and declined on both targets.
  describe('the arguments a stored-property initializer can hold', () => {
    const app = (setup: string, call: string, params = '') => `
import { createI18n, matchLocale, preferredLocales } from '@pyreon/i18n'
import { signal } from '@pyreon/reactivity'
import { Text } from '@pyreon/primitives'

const MODULE_SUPPORTED = ['en', 'cs']
const MODULE_DEFAULT = 'en'
function supportedLocales(): string[] { return ['en', 'cs'] }

export function App(${params}) {
  ${setup}
  const i18n = createI18n({ locale: ${call}, messages: { en: { hi: 'Hi' }, cs: { hi: 'Ahoj' } } })
  return <Text>{i18n.t('hi')}</Text>
}`
    const SEED_SWIFT = '@State private var i18n = PyreonI18n(locale: PyreonLocales.match(PyreonLocales.preferred(), ["en", "cs"], "en"), messages:'
    const SEED_KOTLIN =
      'val i18n = remember { PyreonI18n(initialLocale = PyreonLocales.match(PyreonLocales.preferred(), listOf("en", "cs"), "en"), messages ='

    const lowered: Array<[string, string]> = [
      ['a literal list', app('', "matchLocale(preferredLocales(), ['en', 'cs'], 'en')")],
      ['a module-level const', app('', 'matchLocale(preferredLocales(), MODULE_SUPPORTED, MODULE_DEFAULT)')],
      [
        'a component-local const (the iOS build failure)',
        app("const supported = ['en', 'cs']\n  const fallback = 'en'\n  const tags = preferredLocales()", 'matchLocale(tags, supported, fallback)'),
      ],
    ]
    it.each(lowered)('%s: read at compile time, the seed is identical on both targets', (_name, source) => {
      const swift = transform(source, { target: 'swift' })
      const kotlin = transform(source, { target: 'kotlin' })
      expect(swift.warnings).toEqual([])
      expect(kotlin.warnings).toEqual([])
      expect(swift.code).toContain(SEED_SWIFT)
      expect(kotlin.code).toContain(SEED_KOTLIN)
    })

    it.runIf(isSwiftcAvailable()).each(lowered)('%s: Swift emit typechecks against the stubs', (_name, source) => {
      const v = validateSwiftWithStubs(transform(source, { target: 'swift' }).code)
      expect(v.ok, v.error).toBe(true)
    })

    it.runIf(isKotlincAvailable()).each(lowered)('%s: Kotlin emit typechecks against the stubs', (_name, source) => {
      const v = validateKotlin(transform(source, { target: 'kotlin' }).code)
      expect(v.ok, v.error).toBe(true)
    })

    const declined: Array<[string, string, string]> = [
      ['a prop', app('', "matchLocale(preferredLocales(), props.supported, 'en')", 'props: { supported: string[] }'), '`props.supported`'],
      ['a signal read', app("const supported = signal(['en', 'cs'])", "matchLocale(preferredLocales(), supported(), 'en')"), '`supported(…)`'],
      ['a function call', app('', "matchLocale(preferredLocales(), supportedLocales(), 'en')"), '`supportedLocales(…)`'],
      ['a non-literal default', app('', "matchLocale(preferredLocales(), ['en'], props.fallback)", 'props: { fallback: string }'), '`props.fallback`'],
    ]
    it.each(declined)('%s: named and declined on BOTH targets, never emitted into the initializer', (_name, source, named) => {
      for (const target of ['swift', 'kotlin'] as const) {
        const r = transform(source, { target })
        expect(r.code, target).not.toContain('PyreonI18n(')
        const warning = r.warnings.find((w) => w.includes('`locale: matchLocale(…)` needs'))
        expect(warning, `${target}: ${r.warnings.join('\n')}`).toBeDefined()
        expect(warning).toContain(named)
        expect(warning).toContain('stored-property initializer')
        // The specific reason replaces the generic one, not added to it.
        expect(r.warnings.some((w) => w.includes('`locale` field is missing or not a string literal'))).toBe(false)
      }
    })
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

// `matchLocale<T extends string>` returns the union its `supported` list is typed as. A string union is an enum
// natively (Swift `enum Lang: String`, Kotlin `enum class Lang`), so the typed use the API advertises,
// `lang.set(matchLocale(preferredLocales(), LANGS, 'en'))` with `LANGS: Lang[]`, passed a `[Lang]` / `List<Lang>`
// to a `[String]` / `List<String>` parameter and assigned a String to a `Lang`: neither target built, and no warning
// said so. The runtimes have an enum overload (matched by raw value, mapped back to the case).
describe('matchLocale over a string-union (enum) list', () => {
  const unionApp = (union: string, list: string, body: string, jsx: string): string => `
import { signal } from '@pyreon/reactivity'
import { matchLocale, preferredLocales } from '@pyreon/i18n'
import { Button, Stack, Text } from '@pyreon/primitives'

type Lang = ${union}
const LANGS: Lang[] = [${list}]

export function App() {
${body}
  return <Stack>${jsx}</Stack>
}
`
  const EN_CS = ["'en' | 'cs'", "'en', 'cs'"] as const
  const shapes: Array<[string, string]> = [
    [
      'set from a handler (the advertised typed use)',
      unionApp(...EN_CS, "  const lang = signal<Lang>('en')", "<Text>{lang()}</Text><Button onPress={() => lang.set(matchLocale(preferredLocales(), LANGS, 'en'))}>auto</Button>"),
    ],
    [
      'a component const, then read and set',
      unionApp(...EN_CS, "  const lang = signal<Lang>('en')\n  const picked = matchLocale(preferredLocales(), LANGS, 'cs')", '<Text>{picked}</Text><Button onPress={() => lang.set(picked)}>auto</Button>'),
    ],
    [
      'a signal seed',
      unionApp(...EN_CS, "  const lang = signal<Lang>(matchLocale(preferredLocales(), LANGS, 'en'))", '<Text>{lang()}</Text>'),
    ],
    [
      'members that are no identifier (pt-BR, zh-Hant)',
      unionApp("'en' | 'pt-BR' | 'zh-Hant'", "'en', 'pt-BR', 'zh-Hant'", "  const lang = signal<Lang>('en')", "<Text>{lang()}</Text><Button onPress={() => lang.set(matchLocale(preferredLocales(), LANGS, 'pt-BR'))}>auto</Button>"),
    ],
    [
      'an inline literal list set into a union signal',
      unionApp(...EN_CS, "  const lang = signal<Lang>('en')", "<Text>{lang()}</Text><Button onPress={() => lang.set(matchLocale(preferredLocales(), ['en', 'cs'], 'en'))}>auto</Button>"),
    ],
  ]

  it.each(shapes)('%s: lowered on both targets with no warning', (_name, source) => {
    for (const target of ['swift', 'kotlin'] as const) {
      const r = transform(source, { target })
      expect(r.warnings, target).toEqual([])
      expect(r.code, target).toContain('PyreonLocales.match(PyreonLocales.preferred(), ')
    }
  })

  it('a const over the union is the union (its default emitted as the case), on both targets', () => {
    const source = shapes[1]![1]
    expect(transform(source, { target: 'swift' }).code).toContain('let picked = PyreonLocales.match(PyreonLocales.preferred(), LANGS, .cs)')
    expect(transform(source, { target: 'kotlin' }).code).toContain('val picked = PyreonLocales.match(PyreonLocales.preferred(), LANGS, Lang.cs)')
  })

  it.runIf(isSwiftcAvailable()).each(shapes)('%s: Swift emit typechecks against the stubs', (_name, source) => {
    const v = validateSwiftWithStubs(transform(source, { target: 'swift' }).code)
    expect(v.ok, v.error).toBe(true)
  })

  it.runIf(isKotlincAvailable()).each(shapes)('%s: Kotlin emit typechecks against the stubs', (_name, source) => {
    const v = validateKotlin(transform(source, { target: 'kotlin' }).code)
    expect(v.ok, v.error).toBe(true)
  })

  it.runIf(isSwiftUIAvailable())(
    'Swift emit typechecks against the REAL runtime sources and the iOS SDK',
    () => {
      // One module: each file's own names (`Lang`, `LANGS`, `App`) are made distinct.
      const files = shapes.map(([, source], i) => ({
        name: `UnionLocaleApp${i}.swift`,
        code: transform(source.replace(/\b(Lang|LANGS|App)\b/g, `$1${i}`), { target: 'swift' }).code,
      }))
      const diagnostics = typecheckAgainstRealRuntime(files)
      if (diagnostics !== null) expect.fail(`swiftc -typecheck failed against the real runtime:\n${swiftErrorLines(diagnostics)}`)
    },
    180_000,
  )
})
