// `type Double = number` picks a native type by its name, so the name has to stay in every file that declares it. Since
// 0.63.0 two such files had each an alias of its own (`Double_cities`), and the numbers of both became whole ones: an answer
// with a fraction in such a field cannot be read (#5931).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createModuleIndex } from '../module-index'
import { NATIVE_SCALARS } from '../native-scalars'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { transform, validateKotlinFiles, validateSwiftFilesWithStubs } from './first-party-plugins'

const root = mkdtempSync(join(tmpdir(), 'pyreon-scalar-aliases-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const TARGETS = ['swift', 'kotlin'] as const
type Target = (typeof TARGETS)[number]
type Files = Record<string, string>

let seq = 0

/** What each `.tsx` file of an app compiles to, by its path. */
function compile(files: Files, target: Target): Record<string, string> {
  const dir = join(root, `app${seq++}`)
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  const names = Object.keys(files).filter((name) => name.endsWith('.tsx'))
  const compiledModules = names.map((name) => join(dir, name))
  const moduleIndex = createModuleIndex({ compiledModules })

  return Object.fromEntries(names.map((name) => [name, transform(files[name]!, { target, filename: join(dir, name), moduleIndex, compiledModules }).code]))
}

const HEAD = `import { signal } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'
`

/** A file with a type `name`, whose fields are a `type`, and a component that shows one of its `values`. */
const view = (name: string, type: string, value: string, before = ''): string => `${HEAD}${before}
export interface ${name} { id: string; one: ${type}; none: ${type} | null; all: ${type}[] }
export function ${name}View() { const r = signal<${name}>({ id: 'a', one: ${value}, none: null, all: [${value}] }); return <Text>{r().one}</Text> }
`

/** The types of the fields of `name` in the code. */
function fieldsOf(code: string, name: string): string[] {
  const from = code.search(new RegExp(`(struct|data class) ${name}\\b`))
  const text = code.slice(from, code.indexOf('\n\n', from))

  return ['one', 'none', 'all'].map((field) => new RegExp(`var ${field}: ([^\\s,)]+)`).exec(text)?.[1] ?? 'missing')
}

const fieldsWith = (type: string, target: Target): string[] => [type, `${type}?`, target === 'swift' ? `[${type}]` : `List<${type}>`]

const ALIASES: Record<string, { declared: string; value: string; types: Record<Target, string> }> = {
  Double: { declared: 'number', value: '1.5', types: { swift: 'Double', kotlin: 'Double' } },
  // 32 bits are fewer than a number of TypeScript has.
  Float: { declared: 'number', value: '1.5', types: { swift: 'Double', kotlin: 'Double' } },
  Int: { declared: 'number', value: '2', types: { swift: 'Int', kotlin: 'Long' } },
  Long: { declared: 'number', value: '2', types: { swift: 'Int', kotlin: 'Long' } },
  Bool: { declared: 'boolean', value: 'true', types: { swift: 'Bool', kotlin: 'Boolean' } },
  Boolean: { declared: 'boolean', value: 'true', types: { swift: 'Bool', kotlin: 'Boolean' } },
  String: { declared: 'string', value: `'x'`, types: { swift: 'String', kotlin: 'String' } },
}

const DOUBLE = 'type Double = number\n'

/** Each app, with the types that the fields of its interfaces have: a name of `ALIASES`, or one word for both targets. */

const APPS: Record<string, { files: Files; types: Record<string, string> }> = {
  'the two files of #5931': {
    files: {
      'client/cities.native.tsx': view('City', 'Double', '1.5', DOUBLE),
      'client/venues.native.tsx': view('Venue', 'Double', '2.5', DOUBLE),
    },
    types: { City: 'Double', Venue: 'Double' },
  },
  'one file that exports it, and others that import it': {
    files: {
      'units.ts': `export ${DOUBLE}`,
      'cities.tsx': view('City', 'Double', '1.5', `import type { Double } from './units'`),
      'venues.tsx': view('Venue', 'Double', '2.5', `import type { Double } from './units'`),
    },
    types: { City: 'Double', Venue: 'Double' },
  },
  'an import under another name': {
    files: {
      'units.ts': `export ${DOUBLE}`,
      'cities.tsx': view('City', 'Km', '1.5', `import type { Double as Km } from './units'`),
      'venues.tsx': view('Venue', 'Double', '2.5', DOUBLE),
    },
    types: { City: 'Double', Venue: 'Double' },
  },
  'an export under another name, and a namespace import': {
    files: {
      'units.ts': `${DOUBLE}export type { Double as Km, Double }`,
      'cities.tsx': view('City', 'Km', '1.5', `import type { Km } from './units'`),
      'venues.tsx': view('Venue', 'units.Double', '2.5', `import type * as units from './units'`),
      'places.tsx': view('Place', 'Double', '3.5', DOUBLE),
    },
    types: { City: 'Double', Venue: 'Double', Place: 'Double' },
  },
  'an alias of the alias': {
    files: {
      'cities.tsx': view('City', 'Km', '1.5', `${DOUBLE}type Km = Double`),
      'venues.tsx': view('Venue', 'Km', '2.5', `${DOUBLE}type Km = Double`),
    },
    types: { City: 'Double', Venue: 'Double' },
  },
  'a number with a mark': {
    files: {
      'cities.tsx': view('City', 'Double', '1.5', `type Double = number & { readonly unit?: 'km' }`),
      'venues.tsx': view('Venue', 'Double', '2.5', DOUBLE),
    },
    types: { City: 'Double', Venue: 'Double' },
  },
  'some of the numbers, a group, and an alias of another name': {
    files: {
      'cities.tsx': view('City', 'Int', '1', 'type Int = 0 | 1 | -1'),
      'venues.tsx': view('Venue', 'Int', '1', 'type Int = (number)'),
      'places.tsx': view('Place', 'Double', '1.5', 'type Meters = number\ntype Double = Meters'),
      'routes.tsx': view('Route', 'Double', '1.5', DOUBLE),
    },
    types: { City: 'Int', Venue: 'Int', Place: 'Double', Route: 'Double' },
  },
  'a constant of the same name': {
    files: {
      'cities.tsx': view('City', 'Double', '1.5', `${DOUBLE}export const Double = 2.5`),
      'venues.tsx': view('Venue', 'Double', 'Double', `import { Double } from './cities'`),
    },
    types: { City: 'Double', Venue: 'Double' },
  },
  'a component of the same name': {
    files: {
      'Float.tsx': `${HEAD}type Float = number
export function Float(props: { x: Float }) { return <Text>{props.x}</Text> }`,
      'App.tsx': `${HEAD}import { Float } from './Float'
export function App() { return <Stack><Float x={1.5} /></Stack> }`,
      'venues.tsx': view('Venue', 'Float', '2.5', 'type Float = number'),
    },
    types: { Venue: 'Double' },
  },
  'an interface of the same name': {
    files: {
      'cities.tsx': view('City', 'Double', '{ x: 1 }', 'export interface Double { x: number }').replace('r().one', 'r().one.x'),
      'venues.tsx': view('Venue', 'Double', '2.5', DOUBLE),
      'places.tsx': view('Place', 'Double', '{ x: 2 }', `import type { Double } from './cities'`).replace('r().one', 'r().one.x'),
    },
    types: { City: 'Double_', Venue: 'Double', Place: 'Double_' },
  },
  'an interface of the same name, with no alias in the app': {
    files: {
      'cities.tsx': view('City', 'Double', '{ x: 1 }', 'interface Double { x: number }\nexport const half: number = 0.5').replace('r().one', 'r().one.x'),
    },
    types: { City: 'Double_' },
  },
  'an interface with the name of a type of TypeScript': {
    files: {
      'records.ts': `export interface Record { x: number }
export interface Date { x: number }`,
      'cities.tsx': view('City', 'Record', '{ x: 1 }', `import type { Record } from './records'`).replace('r().one', 'r().one.x'),
      'venues.tsx': view('Venue', 'Pick', '{ x: 2 }', 'interface Pick { x: number }').replace('r().one', 'r().one.x'),
      'places.tsx': view('Place', 'Date', '{ x: 3 }', `import type { Date } from './records'`).replace('r().one', 'r().one.x'),
    },
    types: { City: 'Record_', Venue: 'Pick_', Place: 'Date_' },
  },
  'a type of two words with such a name': {
    files: {
      'cities.tsx': view('City', 'Float', `'a'`, `export type Float = 'a' | 'b'`),
      'venues.tsx': view('Venue', 'Float', '2.5', 'type Float = number'),
    },
    types: { City: 'Float_', Venue: 'Double' },
  },
}

const AVAILABLE = { swift: isSwiftcAvailable, kotlin: isKotlincAvailable }

async function expectToCompile(codes: Record<string, string>, target: Target): Promise<void> {
  const verdict = await (target === 'swift' ? validateSwiftFilesWithStubs : validateKotlinFiles)(Object.values(codes))
  expect(verdict.error ?? '').toBe('')
}

describe.each(TARGETS)('%s: an alias with the name of a native type is that type in every file', (target) => {
  it.each(Object.keys(ALIASES))('%s', (name) => {
    const { declared, value, types } = ALIASES[name]!
    const city = view('City', name, value, `type ${name} = ${declared}`)
    const alone = compile({ 'cities.tsx': city }, target)['cities.tsx']!
    const both = compile({ 'cities.tsx': city, 'venues.tsx': view('Venue', name, value, `type ${name} = ${declared}`) }, target)
    expect(fieldsOf(alone, 'City')).toEqual(fieldsWith(types[target], target))
    expect(fieldsOf(both['venues.tsx']!, 'Venue')).toEqual(fieldsWith(types[target], target))
    // A second file changes nothing in the first one.
    expect(both['cities.tsx']).toBe(alone)
  })

  it.each(Object.keys(APPS))('%s', (label) => {
    const { files, types } = APPS[label]!
    const codes = compile(files, target)
    const all = Object.values(codes).join('\n\n')
    expect(Object.fromEntries(Object.keys(types).map((name) => [name, fieldsOf(all, name)]))).toEqual(
      Object.fromEntries(Object.entries(types).map(([name, type]) => [name, fieldsWith(ALIASES[type]?.types[target] ?? type, target)])),
    )
  })

  it.runIf(AVAILABLE[target]())('all of them compile', async () => {
    for (const { files } of Object.values(APPS)) await expectToCompile(compile(files, target), target)
    for (const [name, { declared, value }] of Object.entries(ALIASES)) {
      await expectToCompile(compile({ 'cities.tsx': view('City', name, value, `type ${name} = ${declared}`), 'venues.tsx': view('Venue', name, value, `type ${name} = ${declared}`) }, target), target)
    }
  }, 600_000)
})

it('every name that stands for a native type is among them', () => {
  expect(Object.keys(ALIASES).sort()).toEqual([...NATIVE_SCALARS.keys()].sort())
})
