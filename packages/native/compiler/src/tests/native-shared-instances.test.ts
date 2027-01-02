// `createI18n` and `createMachine` at the top level of a file make ONE object that the whole app reads: every component
// that shows a text follows a language switch, whichever file it is in and whatever part of the object it was given.
//
// Each project below is written to disk and compiled the way `pyreon-native build` does it. The functions of one are then
// RUN with the real `PyreonI18n` and `PyreonMachine` runtimes, and answer what the web's functions answer.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createI18n } from '../../../../fundamentals/i18n/src/create-i18n'
import { createMachine } from '../../../../fundamentals/machine/src/machine'
import { resolveJava } from '../../../runtime-kotlin/scripts/java-runtime'
import { createModuleIndex } from '../module-index'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { transform, validateKotlinFiles, validateSwiftFilesWithStubs } from './first-party-plugins'

const root = mkdtempSync(join(tmpdir(), 'pyreon-shared-instances-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

type Target = 'swift' | 'kotlin'
type Files = Record<string, string>

const TARGETS = ['swift', 'kotlin'] as const
let count = 0

/** The code of each `.tsx` file of an app, and everything the build said. */
function build(files: Files, target: Target): { code: Files; warnings: string[] } {
  const dir = join(root, `app${count++}`)
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  const sources = Object.keys(files).filter((name) => name.endsWith('.tsx'))
  const moduleIndex = createModuleIndex({ compiledModules: sources.map((name) => join(dir, name)) })
  const results = sources.map((name) => [name, transform(files[name]!, { target, filename: join(dir, name), moduleIndex })] as const)

  return { code: Object.fromEntries(results.map(([name, { code }]) => [name, code])), warnings: results.flatMap(([, { warnings }]) => warnings) }
}

/** The lines of `code` that name one of `words`. */
const linesWith = (code: string, ...words: string[]): string[] => code.split('\n').flatMap((line) => (words.some((word) => line.includes(word)) ? [line.trim()] : []))

const I18N = `import { createI18n } from '@pyreon/i18n'
`

const MESSAGES = `{ locale: 'en', messages: { en: { hello: 'Hello' }, cs: { hello: 'Ahoj' } } }`

const PAGE = (imports: string, text: string): string => `import { Text } from '@pyreon/primitives'
${imports}
export function Page() {
  return <Text>{${text}}</Text>
}
`

/** The object's declaration and the read of its text, whichever way the page was given it. */
const DECLARED = {
  swift: /^let (\w+) = PyreonI18n\(locale: "en", messages: \["en": \["hello": "Hello"\], "cs": \["hello": "Ahoj"\]\]\)$/m,
  kotlin: /^internal val (\w+) = PyreonI18n\(initialLocale = "en", messages = mapOf\("en" to mapOf\("hello" to "Hello"\), "cs" to mapOf\("hello" to "Ahoj"\)\)\)$/m,
}

const GIVEN: Record<string, Files> = {
  'by its name': {
    'i18n.tsx': `${I18N}export const i18n = createI18n(${MESSAGES})`,
    'Page.tsx': PAGE(`import { i18n } from './i18n'`, `i18n.t('hello')`),
  },
  'taken apart where it is made': {
    'i18n.tsx': `${I18N}export const { t, locale } = createI18n(${MESSAGES})`,
    'Page.tsx': PAGE(`import { t } from './i18n'`, `t('hello')`),
  },
  'a part by a name of its own': {
    'i18n.tsx': `${I18N}const i18n = createI18n(${MESSAGES})\nexport const say = i18n.t`,
    'Page.tsx': PAGE(`import { say } from './i18n'`, `say('hello')`),
  },
  'a part exported below': {
    'i18n.tsx': `${I18N}const i18n = createI18n(${MESSAGES})\nconst { t: translate } = i18n\nexport { translate as t }`,
    'Page.tsx': PAGE(`import { t as say } from './i18n'`, `say('hello')`),
  },
  'as the default export': {
    'i18n.tsx': `${I18N}export default createI18n(${MESSAGES})`,
    'Page.tsx': PAGE(`import texts from './i18n'`, `texts.t('hello')`),
  },
  'through a barrel': {
    'i18n.tsx': `${I18N}export const i18n = createI18n(${MESSAGES})`,
    'index.ts': `export { i18n as texts } from './i18n'`,
    'Page.tsx': PAGE(`import { texts } from './index'`, `texts.t('hello')`),
  },
  'taken apart where it is made, through a barrel of everything': {
    'i18n.tsx': `${I18N}export const { t, locale } = createI18n(${MESSAGES})`,
    'index.ts': `export * from './i18n'`,
    'Page.tsx': PAGE(`import { t } from './index'`, `t('hello')`),
  },
  'a part named in a file that is not compiled': {
    'i18n.tsx': `${I18N}export const i18n = createI18n(${MESSAGES})`,
    'words.ts': `import { i18n } from './i18n'\nexport const say = i18n.t`,
    'Page.tsx': PAGE(`import { say } from './words'`, `say('hello')`),
  },
  'taken apart in the page': {
    'i18n.tsx': `${I18N}export const i18n = createI18n(${MESSAGES})`,
    'Page.tsx': `import { Text } from '@pyreon/primitives'
import { i18n } from './i18n'
export function Page() {
  const { t } = i18n
  return <Text>{t('hello')}</Text>
}
`,
  },
}

describe('one object for the app', () => {
  for (const target of TARGETS) {
    it.each(Object.entries(GIVEN))(`${target}: a page is given it %s`, (_, files) => {
      const { code, warnings } = build(files, target)
      const [, name] = DECLARED[target].exec(code['i18n.tsx']!) ?? []
      expect(name, code['i18n.tsx']).toBeDefined()
      expect(code['Page.tsx']).toContain(`${name}.t("hello")`)
      expect(code['Page.tsx']).not.toContain('PyreonI18n(')
      expect(warnings).toEqual([])
    })

    it(`${target}: in one file, read by two components`, () => {
      const { code, warnings } = build(
        {
          'App.tsx': `import { Button, Stack, Text } from '@pyreon/primitives'
${I18N}const { t, locale } = createI18n(${MESSAGES})
function Title() { return <Text>{t('hello')}</Text> }
export function App() {
  return <Stack><Title /><Button onPress={() => locale.set('cs')}>{locale()}</Button></Stack>
}
`,
        },
        target,
      )
      const [, name] = DECLARED[target].exec(code['App.tsx']!) ?? []
      expect(name).toMatch(/^pyreonShared_\w+$/)
      expect(code['App.tsx']!.match(/PyreonI18n\(/g)).toHaveLength(1)
      expect(code['App.tsx']).toContain(`${name}.locale = "cs"`)
      expect(code['App.tsx']).not.toMatch(/@State[^\n]*PyreonI18n|remember \{ PyreonI18n/)
      expect(warnings).toEqual([])
    })

    it(`${target}: a machine is shared the same way`, () => {
      const door = `import { createMachine } from '@pyreon/machine'
const DOOR = { initial: 'closed', states: { closed: { on: { PRESS: 'open' } }, open: { on: { PRESS: 'closed' } } } } as const
export const door = createMachine(DOOR)`
      const { code, warnings } = build({ 'door.tsx': door, 'Page.tsx': PAGE(`import { door } from './door'`, `door()`) }, target)
      expect(linesWith(code['door.tsx']!, 'PyreonMachine(', 'DOOR')).toEqual([
        target === 'swift'
          ? 'let door = PyreonMachine(initial: "closed", transitions: ["closed": ["PRESS": "open"], "open": ["PRESS": "closed"]])'
          : 'internal val door = PyreonMachine(initial = "closed", transitions = mapOf("closed" to mapOf("PRESS" to "open"), "open" to mapOf("PRESS" to "closed")))',
      ])
      expect(code['Page.tsx']).toContain('door()')
      expect(warnings).toEqual([])
    })
  }
})

/** `code` with the kind of its declarations left out: `private let door` and `let door` are both `let door`. */
const declares = (code: string, name: string): boolean => new RegExp(`^(?:internal )?(?:let|val) ${name} = `, 'm').test(code)

describe('an instance that another file reads through a function', () => {
  const machine = (initial: string): string => `import { createMachine } from '@pyreon/machine'
const machine = createMachine({ initial: '${initial}', states: { on: { on: { PRESS: 'off' } }, off: { on: { PRESS: 'on' } } } })`
  const files: Files = {
    'door.tsx': `${machine('on')}\nexport function isOpen(): boolean { return machine.matches('on') }`,
    'light.tsx': `${machine('off')}\nexport function isLit(): boolean { return machine() === 'on' }`,
    'Page.tsx': `import { Text } from '@pyreon/primitives'
import { effect, signal } from '@pyreon/reactivity'
import { isOpen } from './door'
import { isLit } from './light'
export function Page() {
  const count = signal(0)
  effect(() => { if (isOpen() && isLit()) count.set(1) })
  return <Text>{count()}</Text>
}
`,
  }

  for (const target of TARGETS) {
    it(`${target}: has a name that the effect of that file finds`, () => {
      const { code, warnings } = build(files, target)
      const triggers = [...new Set([...code['Page.tsx']!.matchAll(/(\w+)\.state\b/g)].map(([, name]) => name!))]
      expect(triggers).toHaveLength(2)
      expect(declares(code['door.tsx']!, triggers[0]!), code['door.tsx']).toBe(true)
      expect(declares(code['light.tsx']!, triggers[1]!), code['light.tsx']).toBe(true)
      expect(warnings).toEqual([])
    })

    it(`${target}: a component is no such function, so the name of the author stays`, () => {
      const { code } = build({ ...files, 'door.tsx': `import { Text } from '@pyreon/primitives'\n${machine('on')}\nexport function Door() { return <Text>{machine()}</Text> }`, 'Page.tsx': `import { Door } from './door'\nexport function Page() { return <Door /> }` }, target)
      expect(code['door.tsx']).toMatch(/^private (?:let|val) machine = PyreonMachine\(/m)
    })
  }

  it('its pages compile', () => {
    const swift = validateSwiftFilesWithStubs(Object.values(build(files, 'swift').code))
    expect(swift.ok, swift.error).toBe(true)
    const kotlin = validateKotlinFiles(Object.values(build(files, 'kotlin').code))
    expect(kotlin.ok, kotlin.error).toBe(true)
  })
})

describe('two folders with the same i18n file, and texts of their own beside it', () => {
  const feature = (name: string, hello: string): Files => ({
    [`${name}/en.json`]: JSON.stringify({ hello }),
    [`${name}/i18n.tsx`]: `${I18N}import en from './en.json'\nexport const { t } = createI18n({ locale: 'en', messages: { en } })`,
    [`${name}/${name}Page.tsx`]: `import { Text } from '@pyreon/primitives'\nimport { t } from './i18n'\nexport function ${name}Page() { return <Text>{t('hello')}</Text> }`,
  })
  const files = { ...feature('Cart', 'Your cart'), ...feature('Orders', 'Your orders') }

  for (const target of TARGETS) {
    it(`${target}: each page reads the object of its folder, and a second build gives the same names`, () => {
      const [{ code, warnings }, again] = [build(files, target), build(files, target)]
      const names = ['Cart', 'Orders'].map((name) => /^(?:internal )?(?:let|val) (\w+) = PyreonI18n\(/m.exec(code[`${name}/i18n.tsx`]!)?.[1])
      expect(new Set(names).size).toBe(2)
      expect(code['Cart/i18n.tsx']).toContain('"Your cart"')
      expect(code['Cart/CartPage.tsx']).toContain(`${names[0]}.t("hello")`)
      expect(code['Orders/OrdersPage.tsx']).toContain(`${names[1]}.t("hello")`)
      expect(again.code).toEqual(code)
      expect(warnings).toEqual([])
    })
  }

  it('both compile in one app', () => {
    const swift = validateSwiftFilesWithStubs(Object.values(build(files, 'swift').code))
    expect(swift.ok, swift.error).toBe(true)
    const kotlin = validateKotlinFiles(Object.values(build(files, 'kotlin').code))
    expect(kotlin.ok, kotlin.error).toBe(true)
  })
})

const LIBRARY: Files = {
  'texts/en.json': JSON.stringify({ title: 'Library', nav: { home: 'Home', back: 'Back' }, items_one: '{{count}} book', items_other: '{{count}} books' }),
  'texts/cs.ts': `const nav = { home: 'Domů' }
export const cs = { title: 'Knihovna', nav, items_one: '{{count}} kniha', items_few: '{{count}} knihy', items_other: '{{count}} knih' }`,
  'i18n.tsx': `import { createI18n } from '@pyreon/i18n'
import en from './texts/en.json'
import { cs } from './texts/cs'
export const { t, locale } = createI18n({ locale: 'en', fallbackLocale: 'en', messages: { en, cs } })`,
  'title.tsx': `import { t } from './i18n'
export function title(): string { return t('title') + ' / ' + t('nav.home') + ' / ' + t('nav.back') }
export function books(count: number): string { return t('items', { count }) }`,
  'language.tsx': `import { locale } from './i18n'
export function speak(language: string): void { locale.set(language) }
export function spoken(): string { return locale() }`,
  'door.tsx': `import { createMachine } from '@pyreon/machine'
const machine = createMachine({ initial: 'closed', states: { closed: { on: { PRESS: 'open' } }, open: { on: { PRESS: 'closed' } } } })
export function pressDoor(): void { machine.send('PRESS') }
export function doorState(): string { return machine() }`,
  'light.tsx': `import { createMachine } from '@pyreon/machine'
const machine = createMachine({ initial: 'off', states: { off: { on: { PRESS: 'on' } }, on: { on: { PRESS: 'off' } } } })
export function pressLight(): void { machine.send('PRESS') }
export function lightState(): string { return machine() }`,
}

const TOLD = ['title()', 'spoken()', 'books(1)', 'books(3)', 'books(5)', 'doorState()', 'lightState()']

/** What the web says before and after `speak('cs')` and a press of the door. */
function webAnswers(): string[] {
  const { cs, en } = {
    en: JSON.parse(LIBRARY['texts/en.json']!) as Record<string, string>,
    cs: { title: 'Knihovna', nav: { home: 'Domů' }, items_one: '{{count}} kniha', items_few: '{{count}} knihy', items_other: '{{count}} knih' },
  }
  const { t, locale } = createI18n({ locale: 'en', fallbackLocale: 'en', messages: { en, cs } })
  const door = createMachine({ initial: 'closed', states: { closed: { on: { PRESS: 'open' } }, open: { on: { PRESS: 'closed' } } } })
  const light = createMachine({ initial: 'off', states: { off: { on: { PRESS: 'on' } }, on: { on: { PRESS: 'off' } } } })
  const answers = (): string[] => [
    `${t('title')} / ${t('nav.home')} / ${t('nav.back')}`,
    locale(),
    ...[1, 3, 5].map((n) => t('items', { count: n })),
    door(),
    light(),
  ]
  const before = answers()
  locale.set('cs')
  door.send('PRESS')

  return [...before, ...answers()]
}

const FUNDAMENTALS = resolve(import.meta.dirname, '../../../../fundamentals')
const NATIVE = resolve(import.meta.dirname, '../../..')

/** The runtime files of a target that the functions above need. */
function runtimeFiles(target: Target): Files {
  const [folder, ext] = target === 'swift' ? ['swift', 'swift'] : ['kotlin/com/pyreon/runtime', 'kt']
  const base = target === 'swift' ? 'runtime-swift/Sources/PyreonRuntime' : 'runtime-kotlin/src/main/kotlin/com/pyreon/runtime'
  const baseNames = target === 'swift' ? ['PyreonJSON', 'PyreonNumber', 'PyreonDate', 'PyreonCollections'] : ['PyreonNumber', 'PyreonDate']
  const files = [
    ...['i18n/native/PyreonI18n', 'machine/native/PyreonMachine'].map((path) => {
      const [library, , name] = path.split('/')

      return [`${name}.${ext}`, join(FUNDAMENTALS, library!, 'native', folder!, `${name}.${ext}`)] as const
    }),
    ...baseNames.map((name) => [`${name}.${ext}`, join(NATIVE, base, `${name}.${ext}`)] as const),
  ]

  return Object.fromEntries(files.map(([name, path]) => [name, readFileSync(path, 'utf8')]))
}

/** Compile the library's files with a program that asks every function twice, and run it. */
function run(target: Target): string[] {
  const { code, warnings } = build(LIBRARY, target)
  expect(warnings).toEqual([])
  const dir = mkdtempSync(join(root, `${target}-`))
  const [ext, print] = target === 'swift' ? ['swift', 'print'] : ['kt', 'println']
  const steps = [...TOLD.map((call) => `${print}(${call})`), 'speak("cs")', 'pressDoor()', ...TOLD.map((call) => `${print}(${call})`)].join('\n')
  // One module here, so nothing imports the runtime.
  const app = Object.entries(code).map(([name, text]) => [name.replace('.tsx', `.${ext}`), target === 'swift' ? text : `package com.pyreon.runtime\n${text.replaceAll(/^(?:package|import) .*$/gm, '')}`] as const)
  const main = target === 'swift' ? ['main.swift', steps] : ['Main.kt', `package com.pyreon.runtime\nfun main() {\n${steps}\n}`]
  const state = ['State.kt', 'package androidx.compose.runtime\ninterface MutableState<T> { var value: T }\nfun <T> mutableStateOf(initial: T): MutableState<T> = object : MutableState<T> { override var value: T = initial }\n']
  const files = [...app, ...Object.entries(runtimeFiles(target)), main, ...(target === 'kotlin' ? [state] : [])].map(([name, text]) => {
    writeFileSync(join(dir, name!), text!.replaceAll(/^import Pyreon\w+$/gm, ''))

    return join(dir, name!)
  })
  const out = join(dir, target === 'swift' ? 'run' : 'run.jar')
  if (target === 'swift') execFileSync('swiftc', [...files, '-o', out], { stdio: 'pipe' })
  else execFileSync('kotlinc', [...files, '-include-runtime', '-d', out], { stdio: 'pipe' })
  const answer = target === 'swift' ? execFileSync(out, { encoding: 'utf8' }) : execFileSync(resolveJava() ?? 'java', ['-cp', out, 'com.pyreon.runtime.MainKt'], { encoding: 'utf8' })

  return answer.trim().split('\n')
}

describe('an app of six files, run', () => {
  it('what the web answers', () => {
    expect(webAnswers()).toEqual([
      ...['Library / Home / Back', 'en', '1 book', '3 books', '5 books', 'closed', 'off'],
      ...['Knihovna / Domů / Back', 'cs', '1 kniha', '3 knihy', '5 knih', 'open', 'off'],
    ])
  })

  it.runIf(isSwiftcAvailable())('Swift answers the same', () => expect(run('swift')).toEqual(webAnswers()), 600_000)

  it.runIf(isKotlincAvailable())('Kotlin answers the same', () => expect(run('kotlin')).toEqual(webAnswers()), 600_000)

  it('its pages compile', () => {
    const pages: Files = {
      ...LIBRARY,
      'App.tsx': `import { Button, Stack, Text } from '@pyreon/primitives'
import { locale, t } from './i18n'
export function App() {
  return <Stack><Text>{t('title')}</Text><Text>{t('items', { count: 2 })}</Text><Button onPress={() => locale.set(locale() === 'en' ? 'cs' : 'en')}>{locale()}</Button></Stack>
}
`,
    }
    const swift = validateSwiftFilesWithStubs(Object.values(build(pages, 'swift').code))
    expect(swift.ok, swift.error).toBe(true)
    const kotlin = validateKotlinFiles(Object.values(build(pages, 'kotlin').code))
    expect(kotlin.ok, kotlin.error).toBe(true)
  })
})

describe('the names of a constant that is taken apart', () => {
  const SETTINGS = `const settings = { currency: 'CZK', tax: { rate: 21 }, sizes: ['S', 'M'] }
export const { currency, tax: { rate }, sizes: [smallest] } = settings`

  for (const target of TARGETS) {
    it(`${target}: are constants of the file, and of the files that import them`, () => {
      const { code, warnings } = build(
        { 'settings.tsx': SETTINGS, 'Page.tsx': PAGE(`import { currency, rate, smallest } from './settings'`, "`${currency} ${rate} ${smallest}`") },
        target,
      )
      // The native runtimes have a `currency`, so the app's is `currency_` in both files.
      for (const name of ['currency_', 'rate', 'smallest']) {
        expect(code['settings.tsx']).toMatch(new RegExp(`^(?:public |internal )?(?:let|val) ${name}\\b`, 'm'))
        expect(code['Page.tsx']).toContain(name)
      }
      expect(warnings).toEqual([])
    })

    it(`${target}: what no component reads is left out`, () => {
      const { code } = build({ 'App.tsx': PAGE(`const [first, second] = ['one', 'two']`, 'first') }, target)
      expect(code['App.tsx']).toMatch(/(?:let|val) first\b/)
      expect(code['App.tsx']).not.toMatch(/\bsecond\b/)
    })

    it.each([
      ['a default value', `const { currency = 'EUR' } = SETTINGS`],
      ['an object rest', `const { tax, ...currency } = SETTINGS`],
      ['a computed key', `const { [KEY]: currency } = SETTINGS`],
    ])(`${target}: %s stops the build where the name is read`, (_, pattern) => {
      const files = { 'App.tsx': PAGE(`const KEY = 'currency'\nconst SETTINGS = { currency: 'CZK', tax: 21 }\n${pattern}`, '`${currency}`') }
      expect(() => build(files, target)).toThrow(/`currency` is read here, and nothing declares it natively/)
    })
  }
})

describe('data of a `.json` file', () => {
  const PRICES = JSON.stringify({ basic: { name: 'Basic', price: 9 }, plans: ['a', 'b'] })

  for (const target of TARGETS) {
    it.each([
      ['its default', `import prices from './prices.json'`, 'prices.basic.name'],
      ['one key', `import { basic } from './prices.json'`, 'basic.name'],
      ['all of it', `import * as prices from './prices.json'`, 'prices.basic.name'],
    ])(`${target}: a page reads %s`, (_, imported, read) => {
      const { code, warnings } = build({ 'prices.json': PRICES, 'Page.tsx': PAGE(imported, read) }, target)
      expect(code['Page.tsx']).toContain('"Basic"')
      expect(code['Page.tsx']).toContain(read)
      expect(warnings).toEqual([])
    })

    it(`${target}: a file that is no JSON is named`, () => {
      expect(() => build({ 'prices.json': '{ "a": }', 'Page.tsx': PAGE(`import prices from './prices.json'`, 'prices.a') }, target)).toThrow(/prices\.json is imported, and it is no valid JSON/)
    })
  }
})

const REFUSED: Record<string, [files: Files, message: RegExp]> = {
  'a message `loader`': [
    { 'i18n.tsx': `${I18N}export const i18n = createI18n({ locale: 'en', loader: async (locale: string) => ({}) })`, 'Page.tsx': PAGE(`import { i18n } from './i18n'`, `i18n.t('hello')`) },
    /a message `loader` has no form on iOS and Android, where every text ships with the app/,
  ],
  'a language that is known only when the app runs': [
    { 'App.tsx': PAGE(`${I18N}const texts = (): Record<string, string> => ({ hello: 'x' })\nconst i18n = createI18n({ locale: 'en', messages: { en: texts() } })`, `i18n.t('hello')`) },
    /the messages of `en` \(`texts\(…\)`\) are not known when the app is built/,
  ],
  'a member that only the web has': [
    { 'App.tsx': PAGE(`${I18N}const { n } = createI18n(${MESSAGES})`, `n(5)`) },
    /`n` of what `createI18n` returns has no form on iOS and Android, which have `t`, `locale`/,
  ],
  'a listener of a machine': [
    { 'App.tsx': PAGE(`import { createMachine } from '@pyreon/machine'\nconst door = createMachine({ initial: 'a', states: { a: {} } })`, `String(door.isFinal())`) },
    /`isFinal` of what `createMachine` returns has no form on iOS and Android/,
  ],
}

describe('what has no native form stops the build', () => {
  for (const target of TARGETS) {
    it.each(Object.entries(REFUSED))(`${target}: %s`, (_, [files, message]) => {
      expect(() => build(files, target)).toThrow(message)
    })

    it(`${target}: an instance in a file that is not compiled is named, with what to do`, () => {
      const files = { 'i18n.ts': `${I18N}export const { t } = createI18n(${MESSAGES})`, 'Page.tsx': PAGE(`import { t } from './i18n'`, `t('hello')`) }
      expect(() => build(files, target)).toThrow(/Move it into a `\.tsx` module the build compiles/)
    })
  }
})
