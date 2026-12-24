// A type that reads a constant (`typeof X`, `(typeof X)[number]`, `keyof typeof X`) is the type of what the constant
// holds, in this file and in another one. The enum of a list of texts is in native-const-list-union.test.ts.

import { describe, expect, it } from 'vitest'
import { createModuleIndex } from '../module-index'
import { transform } from './first-party-plugins'

// A type that reads any other constant is the type of what the constant holds, as wide as a native type is.
describe('a type that reads a constant', () => {
  const lowered = (constant: string, type: string, init: string, target: 'swift' | 'kotlin') => {
    const { code, warnings } = transform(
      `import { Text } from '@pyreon/primitives'\nimport { signal } from '@pyreon/reactivity'\n${constant}\nexport function App() {\n  const now = signal<${type}>(${init})\n  return <Text>{String(now())}</Text>\n}`,
      { target },
    )

    return { state: code.split('\n').find((line) => /\bvar now\b/.test(line))?.trim(), warnings }
  }

  it.each([
    ['a text', "const A = 'x'", 'typeof A', "'y'", ['String', '"y"']],
    ['a boolean', 'const A = true', 'typeof A', 'false', ['Bool', 'false']],
    ['a whole number', 'const A = 3', 'typeof A', '4', ['Int', '4L']],
    ['a fraction', 'const A = 1.5', 'typeof A', '2.5', ['Double', '2.5']],
    ['a list', "const A = ['a', 'b']", 'typeof A', "['a']", ['[String]', 'listOf("a")']],
    ['an element of whole numbers', 'const A = [1, 2]', '(typeof A)[number]', '1', ['Int', '1L']],
    ['an element of whole numbers and fractions', 'const A = [1, 2.5]', '(typeof A)[number]', '1', ['Double', '1.0']],
    ['the first of fractions', 'const A = [1.5, 2]', '(typeof A)[0]', '1', ['Double', '1.0']],
    ['an element of booleans', 'const A = [true, false]', '(typeof A)[number]', 'true', ['Bool', 'true']],
    ['the second of texts', "const A = ['a', 'b']", '(typeof A)[1]', "'a'", ['String', '"a"']],
    ['a key of an object', 'const A = { a: 1, b: 2 } as const', 'keyof typeof A', "'a'", ['String', '"a"']],
    ['a key of a frozen object', 'const A = Object.freeze({ a: 1, b: 2 })', 'keyof typeof A', "'a'", ['String', '"a"']],
  ])('%s', (_name, constant, type, init, [swift, kotlin]) => {
    expect(lowered(constant, type, init, 'swift')).toEqual({ state: expect.stringContaining(`var now: ${swift} = `), warnings: [] })
    expect(lowered(constant, type, init, 'kotlin')).toEqual({ state: `var now by remember { mutableStateOf(${kotlin}) }`, warnings: [] })
  })

  it.each([
    ['elements of several types', "const A = ['a', 1]", '(typeof A)[number]', "'a'"],
    ['a list with a hole', "const A = [, 'a']", '(typeof A)[number]', "'a'"],
    ['an empty list', 'const A: string[] = []', '(typeof A)[number]', "'a'"],
    ['lists in a list', "const A = [['a']]", '(typeof A)[number]', "['a']"],
    ['a member by its name', 'const A = { a: 1 }', "(typeof A)['a']", '1'],
    ['what a function makes', "const make = (): string[] => ['a']\nconst A = make()", '(typeof A)[number]', "'a'"],
    ['no value at all', 'const A = null', 'typeof A', "'a'"],
    ['a key of a list', "const A = ['a']", 'keyof typeof A', '0'],
    ['a key of something that no constant is', 'const B = 1', 'keyof typeof A', "'a'"],
  ])('%s has no native type, and that is said', (_name, constant, type, init) => {
    for (const target of ['swift', 'kotlin'] as const) {
      expect(lowered(constant, type, init, target).warnings, target).toContainEqual(expect.stringMatching(/^(?:\[\d+:\d+\] )?(?:Unknown type annotation: TS(?:TypeQuery|IndexedAccessType)|`keyof` types have no native form)/))
    }
  })
})

// A name whose list cannot be read is no enum: the type stays what the value says, and the import is what it was.
describe('a constant list of another file that cannot be read', () => {
  const uses = (from: string, name = 'LANGS'): string => `import { signal } from '@pyreon/reactivity'\nimport { Text } from '@pyreon/primitives'\nimport { ${name} } from '${from}'\ntype Mine = (typeof ${name.split(' as ').at(-1)!})[number]\nexport function App() { const a = signal<Mine>('en'); return <Text>{a()}</Text> }`
  const code = (source: string, more: Record<string, string>, target: 'swift' | 'kotlin'): string => {
    const files: Record<string, string> = { ...more, '/app/App.tsx': source }
    const moduleIndex = createModuleIndex({ readModule: (path) => files[path], compiledModules: Object.keys(files) })

    return transform(source, { target, filename: '/app/App.tsx', moduleIndex }).code
  }
  const LIST = "export const LANGS = ['en', 'cs'] as const"

  it.each(['swift', 'kotlin'] as const)('is no enum (%s)', (target) => {
    const isEnum = /enum (?:class )?Mine\b/
    expect(code(uses('./langs'), { '/app/langs.tsx': LIST }, target)).toMatch(isEnum)
    expect(code(uses('./langs', 'LANGS as Own'), { '/app/langs.tsx': LIST }, target)).toMatch(isEnum)
    expect(code(uses('./langs', "'LANGS' as Own"), { '/app/langs.tsx': LIST }, target)).toMatch(isEnum)
    const NONE: Record<string, readonly [source: string, more: Record<string, string>]> = {
      'a file that is not there': [uses('./nowhere'), {}],
      'a name that the file does not have': [uses('./langs', 'OTHER'), { '/app/langs.tsx': LIST }],
      'a file with a syntax error': [uses('./langs'), { '/app/langs.tsx': `${LIST}\nexport const = 1` }],
      'a list with something else in it': [uses('./langs'), { '/app/langs.tsx': "export const LANGS = ['en', 1] as const" }],
      'an empty list': [uses('./langs'), { '/app/langs.tsx': 'export const LANGS = [] as const' }],
      'a value of a package': [uses('langs'), {}],
    }
    for (const [label, [source, more]] of Object.entries(NONE)) expect(code(source, more, target), label).not.toMatch(isEnum)
  })
})
