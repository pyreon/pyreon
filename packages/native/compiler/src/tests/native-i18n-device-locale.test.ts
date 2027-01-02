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
import { transform, transformOrRefusal, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'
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

    const local = transformOrRefusal(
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

  it('any other non-literal locale is named, and stops the build', () => {
    const r = transformOrRefusal(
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
        const r = transformOrRefusal(source, { target })
        expect(r.refused, target).toMatch(/`i18n` is read in App, but its declaration/)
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

// `matchLocale` returns a String on every target, as on the web, whatever its arguments are typed as. A string union
// is an enum natively (Swift `enum Lang: String`, Kotlin `enum class Lang`), so a union-typed `supported` list or
// default is read as its member strings (`EmitContext.asString`; executed against the real runtimes in
// `native-i18n-match-union-executes.test.ts`). The result is never retyped as the union: retyped, iOS rendered the
// Swift CASE NAME (`ptBR`) for `<Text>{picked}</Text>` where the web prints `pt-BR`, and `'lang: ' + matchLocale(…)`
// did not compile.
describe('matchLocale over a string-union (enum) list returns a String', () => {
  const unionApp = (pre: string, body: string, jsx: string): string => `
import { signal } from '@pyreon/reactivity'
import { matchLocale, preferredLocales } from '@pyreon/i18n'
import { Button, Stack, Text } from '@pyreon/primitives'

type Lang = 'en' | 'pt-BR' | 'zh-Hant' | 'pt-br.v2'
const LANGS: Lang[] = ['en', 'pt-BR', 'zh-Hant', 'pt-br.v2']
${pre}

export function App() {
${body}
  return <Stack>${jsx}</Stack>
}
`
  const shapes: Array<[string, string]> = [
    [
      'set into a string signal',
      unionApp('', "  const lang = signal<string>('en')", "<Text>{lang()}</Text><Button onPress={() => lang.set(matchLocale(preferredLocales(), LANGS, 'pt-BR'))}>auto</Button>"),
    ],
    [
      'a component const rendered as a text child and in a template',
      unionApp("const DEF: Lang = 'zh-Hant'", '  const picked = matchLocale(preferredLocales(), LANGS, DEF)', '<Text>{picked}</Text><Text>{`now ${picked}`}</Text>'),
    ],
    [
      'concatenated with a string',
      unionApp('', "  const label = signal('')", "<Text>{label()}</Text><Button onPress={() => label.set('lang: ' + matchLocale(preferredLocales(), LANGS, 'en'))}>auto</Button>"),
    ],
    [
      'an as-const list',
      unionApp("const CONST_LANGS = ['en', 'pt-BR', 'zh-Hant'] as const", "  const lang = signal('en')", "<Text>{lang()}</Text><Button onPress={() => lang.set(matchLocale(preferredLocales(), CONST_LANGS, 'en'))}>auto</Button>"),
    ],
    [
      'an inline literal list',
      unionApp('', "  const lang = signal('en')", "<Text>{lang()}</Text><Button onPress={() => lang.set(matchLocale(preferredLocales(), ['en', 'pt-BR'], 'en'))}>auto</Button>"),
    ],
    [
      'a union list and default read at run time (a signal)',
      unionApp('', "  const langs = signal<Lang[]>(['en', 'pt-br.v2'])\n  const fallback = signal<Lang>('en')", '<Text>{matchLocale(preferredLocales(), langs(), fallback())}</Text>'),
    ],
  ]

  it.each(shapes)('%s: lowered on both targets with no warning', (_name, source) => {
    for (const target of ['swift', 'kotlin'] as const) {
      const r = transform(source, { target })
      expect(r.warnings, target).toEqual([])
      expect(r.code, target).toContain('PyreonLocales.match(PyreonLocales.preferred(), ')
    }
  })

  it('the result is the String the web renders: text child and template read the String, never an enum case', () => {
    const source = shapes[1]![1]
    const swift = transform(source, { target: 'swift' }).code
    expect(swift).toContain('let picked = PyreonLocales.match(PyreonLocales.preferred(), ["en", "pt-BR", "zh-Hant", "pt-br.v2"], "zh-Hant")')
    expect(swift).toContain('Text(verbatim: "\\(picked)")')
    expect(swift).toContain('Text(verbatim: "now \\(picked)")')
    const kotlin = transform(source, { target: 'kotlin' }).code
    expect(kotlin).toContain('val picked = PyreonLocales.match(PyreonLocales.preferred(), listOf("en", "pt-BR", "zh-Hant", "pt-br.v2"), "zh-Hant")')
  })

  it('a literal default inside a union signal .set is a string, not the case the signal context would make it', () => {
    const source = unionApp('', "  const lang = signal<Lang>('en')", "<Button onPress={() => lang.set(matchLocale(preferredLocales(), ['en'], 'pt-BR'))}>auto</Button>")
    expect(transform(source, { target: 'swift' }).code).toContain('PyreonLocales.match(PyreonLocales.preferred(), ["en"], "pt-BR")')
    expect(transform(source, { target: 'kotlin' }).code).toContain('PyreonLocales.match(PyreonLocales.preferred(), listOf("en"), "pt-BR")')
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
      // One module: each file's own names (`Lang`, `LANGS`, `DEF`, `CONST_LANGS`, `App`) are made distinct.
      const files = shapes.map(([, source], i) => ({
        name: `UnionLocaleApp${i}.swift`,
        code: transform(source.replace(/\b(Lang|LANGS|DEF|CONST_LANGS|App)\b/g, `$1${i}`), { target: 'swift' }).code,
      }))
      const diagnostics = typecheckAgainstRealRuntime(files)
      if (diagnostics !== null) expect.fail(`swiftc -typecheck failed against the real runtime:\n${swiftErrorLines(diagnostics)}`)
    },
    180_000,
  )

  // The String result written INTO a union-typed signal. On the web the string is a `Lang`; natively `Lang` is an enum,
  // and the String goes through the compiler's String-to-enum funnel at that enum-typed position (`emitSwiftAgainst` /
  // `emitKotlinAgainst`): looked up by its raw value, a String that is no member giving the union's FIRST member
  // (`enum-string.ts`). `matchLocale` returns a member of `supported` or the default, so with a member default the
  // lookup always hits. The executed check is `native-i18n-match-union-executes.test.ts` (`pickLang`).
  describe('written into a signal typed as the union', () => {
    const intoUnion: Array<[string, string]> = [
      ['.set', unionApp('', "  const lang = signal<Lang>('en')", "<Text>{lang()}</Text><Button onPress={() => lang.set(matchLocale(preferredLocales(), LANGS, 'en'))}>auto</Button>")],
      ['the seed', unionApp('', "  const lang = signal<Lang>(matchLocale(preferredLocales(), LANGS, 'en'))", '<Text>{lang()}</Text>')],
      // A run-time String that may be no member (`'de'` is not a `Lang`): the same lookup, its miss the first member;
      // the build names only a non-member known at compile time at the enum position itself, not a call's result.
      ['a possible non-member', unionApp('', "  const lang = signal<Lang>('zh-Hant')", "<Text>{lang()}</Text><Button onPress={() => lang.set(matchLocale(preferredLocales(), ['de', 'en'], 'de') as Lang)}>auto</Button>")],
    ]
    const call = {
      swift: 'PyreonLocales.match(PyreonLocales.preferred(), ["en", "pt-BR", "zh-Hant", "pt-br.v2"], "en")',
      kotlin: 'PyreonLocales.match(PyreonLocales.preferred(), listOf("en", "pt-BR", "zh-Hant", "pt-br.v2"), "en")',
    }

    it.each(intoUnion)('%s: the String is looked up by its raw value, with no warning', (_name, source) => {
      for (const target of ['swift', 'kotlin'] as const) {
        const r = transform(source, { target })
        expect(r.warnings, target).toEqual([])
      }
    })

    it('.set and the seed: Swift Lang(rawValue:) ?? first member, Kotlin entries.firstOrNull by rawValue', () => {
      const swiftLookup = `(Lang(rawValue: ${call.swift}) ?? Lang.en)`
      const kotlinLookup = `(${call.kotlin}).let { pyreonRaw -> Lang.entries.firstOrNull { it.rawValue == pyreonRaw } ?: Lang.en }`
      expect(transform(intoUnion[0]![1], { target: 'swift' }).code).toContain(`lang = ${swiftLookup}`)
      expect(transform(intoUnion[0]![1], { target: 'kotlin' }).code).toContain(`lang = ${kotlinLookup}`)
      expect(transform(intoUnion[1]![1], { target: 'swift' }).code).toContain(`@State private var lang: Lang = ${swiftLookup}`)
      expect(transform(intoUnion[1]![1], { target: 'kotlin' }).code).toContain(`mutableStateOf(${kotlinLookup})`)
    })

    it('a possible non-member: the same lookup, its miss the first member (Lang.en), not the signal seed', () => {
      expect(transform(intoUnion[2]![1], { target: 'swift' }).code).toContain(
        'lang = (Lang(rawValue: PyreonLocales.match(PyreonLocales.preferred(), ["de", "en"], "de")) ?? Lang.en)',
      )
      expect(transform(intoUnion[2]![1], { target: 'kotlin' }).code).toContain(
        'Lang.entries.firstOrNull { it.rawValue == pyreonRaw } ?: Lang.en',
      )
    })

    it.runIf(isSwiftcAvailable()).each(intoUnion)('%s: Swift emit typechecks against the stubs', (_name, source) => {
      const v = validateSwiftWithStubs(transform(source, { target: 'swift' }).code)
      expect(v.ok, v.error).toBe(true)
    })

    it.runIf(isKotlincAvailable()).each(intoUnion)('%s: Kotlin emit typechecks against the stubs', (_name, source) => {
      const v = validateKotlin(transform(source, { target: 'kotlin' }).code)
      expect(v.ok, v.error).toBe(true)
    })
  })
})
