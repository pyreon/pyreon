import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { transformJSX } from '@pyreon/compiler'
import { parseSync } from 'oxc-parser'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { allRules } from '../rules/index'
import { applyFileFixes, applyFixes, lintFile } from '../runner'

/**
 * An autofix keeps what the code does, apart from the one thing its rule is
 * about. Where it cannot, the rule reports without a fix (#5453).
 */

let dir: string

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'pyreon-lint-fix-'))
  mkdirSync(join(dir, 'src'))
  const packages = ['core', 'reactivity', 'query', 'storage'].map((name) => [`@pyreon/${name}`, '*'])
  const manifest = { name: '@pyreon/sample', exports: './src/index.ts', dependencies: Object.fromEntries(packages) }
  writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest))
})

afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** Apply the fixes of one rule until none is left. The rule has to report, and the result has to parse. */
function fix(rule: string, source: string): string {
  const findings = (text: string) =>
    lintFile(join(dir, 'src/a.tsx'), text, allRules, { rules: { [`pyreon/${rule}`]: 'error' } }).diagnostics
  expect(findings(source), source).not.toEqual([])
  let fixed = source
  // Two fixes that overlap, like two that add an import, take one pass each.
  for (let pass = 0; pass < 3; pass++) fixed = applyFixes(fixed, findings(fixed))
  expect(parseSync('a.tsx', fixed, { sourceType: 'module' }).errors, fixed).toEqual([])
  expect(findings(fixed).filter((finding) => finding.fix), fixed).toEqual([])

  return fixed
}

/** Run the module in `source` and return what its function `run` gives back. */
async function run(source: string, scope: Record<string, unknown>): Promise<unknown> {
  const script = source
    .replace(/^import .*$/gm, '')
    .replaceAll('import.meta', 'meta')
    .replace(/ (?:as|satisfies) \w+/g, '')
  const load = new Function(...Object.keys(scope), `${script}\nreturn run`)

  return load(...Object.values(scope))()
}

/** Every place where an expression can be a part of a larger one. */
const POSITIONS: ((expression: string) => string)[] = [
  (e) => e,
  (e) => `!${e}`,
  (e) => `!!${e}`,
  (e) => `-${e}`,
  (e) => `typeof ${e}`,
  (e) => `await ${e}`,
  (e) => `${e} === true`,
  (e) => `true === ${e}`,
  (e) => `${e} + 1`,
  (e) => `${e} in { true: 1 }`,
  (e) => `${e}.toString()`,
  (e) => `${e}['constructor'].name`,
  (e) => `\`is \${${e}}\``,
  (e) => `${e} ? 'yes' : 'no'`,
  (e) => `${e} && 'yes'`,
  (e) => `${e} || 'no'`,
  (e) => `${e} ?? 'none'`,
  (e) => `[${e}, { is: ${e} }]`,
  (e) => `String(${e})`,
  (e) => `(${e} as boolean) === false`,
  (e) => `!(${e} satisfies boolean)`,
]

describe('a fixed expression has the same value in every position', () => {
  const inBrowser = { document: {}, window: {}, isServer: false, isClient: true }
  const onServer = { document: undefined, window: undefined, isServer: true, isClient: false }

  it.each([
    ['no-process-dev-gate', 'import.meta.env.DEV'],
    ['no-process-dev-gate', 'import.meta.env?.DEV'],
    ['no-process-dev-gate', '(import.meta as any).env.DEV'],
    ['no-process-dev-gate', "(typeof process !== 'undefined' && process.env.NODE_ENV !== 'production')"],
    ['prefer-isserver', "(typeof document === 'undefined')"],
    ['prefer-isserver', "('undefined' !== typeof window)"],
  ])('%s: %s', async (rule, expression) => {
    for (const position of POSITIONS) {
      for (const keyword of ['return ', ...(expression.startsWith('(') ? ['return'] : [])]) {
        const source = `async function run() { ${keyword}${position(expression)} }\n`
        // `returntypeof x` is not the expression after `return`.
        if (keyword === 'return' && !position(expression).startsWith('(')) continue
        const fixed = fix(rule, source)
        expect(fixed).not.toContain(expression)
        for (const mode of ['development', 'production']) {
          for (const side of [inBrowser, onServer]) {
            const scope = {
              ...side,
              meta: { env: { DEV: mode === 'development' } },
              process: { env: { NODE_ENV: mode } },
            }
            expect(await run(fixed, scope), fixed).toEqual(await run(source, scope))
          }
        }
      }
    }
  })

  it('consistent-signal-read compiles to the same code', () => {
    for (const position of POSITIONS) {
      // `count.toString` is a member of the signal itself, `typeof count` its type.
      if (/^typeof|^count[.[]/.test(position('count'))) continue
      const source = `import { signal } from '@pyreon/reactivity'\nconst count = signal(1)\nconst a = <p title={${position('count')}}>{${position('count')}}</p>\n`
      const fixed = fix('consistent-signal-read', source)
      expect(fixed).not.toBe(source)
      expect(transformJSX(fixed, 'a.tsx').code).toBe(transformJSX(source, 'a.tsx').code)
    }
  })
})

describe('prefer-isserver', () => {
  const check = "export const a = typeof document === 'undefined'"

  it.each([
    'enum isServer { Yes }',
    'namespace isServer { export const yes = 1 }',
    "import isServer = require('./env')",
    'const f = function isServer() {}',
    'const f = class isServer {}',
  ])('leaves a file that binds the name itself: %j', (binding) => {
    expect(fix('prefer-isserver', `${binding}\n${check}\n`)).toBe(`${binding}\n${check}\n`)
    const other = binding.replace('isServer', 'other')
    expect(fix('prefer-isserver', `${other}\n${check}\n`)).toContain('export const a = isServer')
  })
})

describe('no-process-dev-gate', () => {
  it.each([
    // Without a semicolon before it, a `(` calls the end of the line above.
    'const a = load\nimport.meta.env.DEV === true && start()',
    'const a = load\nimport.meta.env.DEV.toString()',
    "(typeof process !== 'undefined' && /* the server */ process.env.NODE_ENV !== 'production') && start()",
    "if (typeof process !== 'undefined' &&\n  // the server\n  process.env.NODE_ENV !== 'production') start()",
  ])('reports without a fix: %j', (source) => {
    expect(fix('no-process-dev-gate', source)).toBe(source)
  })

  it('fixes a statement that starts with the gate itself', () => {
    expect(fix('no-process-dev-gate', 'const a = load\nimport.meta.env.DEV && start()')).toBe(
      "const a = load\nprocess.env.NODE_ENV !== 'production' && start()",
    )
  })

  it.each([
    'import.meta.env.DEV = true',
    '(import.meta as any).env.DEV = true',
    '(import.meta.env.DEV as any) = true',
    'import.meta.env.DEV ||= true',
    'import.meta.env.DEV++',
    'delete import.meta.env.DEV',
    'delete import.meta.env?.DEV',
    ';[import.meta.env.DEV] = [true]',
    ';[...import.meta.env.DEV] = [true]',
    ';({ a: import.meta.env.DEV } = b)',
    ';({ a: import.meta.env.DEV = 1 } = b)',
    'for (import.meta.env.DEV of b);',
  ])('does not report code that sets the value: %s', (source) => {
    const rules = { rules: { 'pyreon/no-process-dev-gate': 'error' } } as const
    expect(lintFile(join(dir, 'src/a.tsx'), source, allRules, rules).diagnostics).toEqual([])
  })

  it('reports a read beside a write', () => {
    expect(fix('no-process-dev-gate', 'a = import.meta.env.DEV')).toBe("a = process.env.NODE_ENV !== 'production'")
    expect(fix('no-process-dev-gate', 'const { b = import.meta.env.DEV } = c')).toBe(
      "const { b = process.env.NODE_ENV !== 'production' } = c",
    )
  })
})

describe('a call that should write', () => {
  const RULES = [
    ['no-signal-call-write', 'signal(0)', "import { signal } from '@pyreon/reactivity'\n"],
    ['no-storage-write-as-call', "useStorage('count', 0)", "import { useStorage } from '@pyreon/storage'\n"],
  ] as const
  const createSignal = () => {
    let value = 0
    return Object.assign(() => value, { set: (next: number) => void (value = next) })
  }

  it.each(RULES)('%s: writes where nobody reads the result', async (rule, init, head) => {
    for (const statement of [
      'count(5)',
      'if (yes) count(5)',
      'yes && count(5)',
      'yes ? count(5) : count(6)',
      '(count(5))',
    ]) {
      const source = `${head}const count = ${init}\nasync function run() { ${statement}; return count() }\n`
      const scope = { signal: createSignal, useStorage: createSignal, yes: true }
      expect(await run(source, scope), source).toBe(0)
      expect(await run(fix(rule, source), scope), source).toBe(5)
    }
  })

  it.each(RULES)('%s: writes in an event handler', (rule, init, head) => {
    const source = `${head}const count = ${init}\nconst a = <button onClick={() => count(5)} />\n`
    expect(fix(rule, source)).toBe(source.replace('count(5)', 'count.set(5)'))
  })

  it.each(RULES)('%s: leaves the call alone where the edit does something else', (rule, init, head) => {
    for (const use of [
      ...POSITIONS.map((position) => `const next = async () => (${position('count(5)')})`),
      'const next = count(5)',
      'items.map(() => count(5))',
      'const a = <Row render={() => count(5)} />',
      'count(5) && next()',
      'count(5) ? a() : b()',
      'count((n) => n + 1)',
      'count(function (n) { return n + 1 })',
      'count(...values)',
      'count(1, 2)',
      'function run(count) { count(5) }',
      'count(((n) => n + 1) as any)',
      'count(up ? (n) => n + 1 : 5)',
      'count(next ?? ((n) => n + 1))',
      'const inc = (n) => n + 1\ncount(inc)',
      'const inc = (n) => n + 1\nconst alias = inc\ncount(alias as any)',
      'count(dec)\nfunction dec(n) { return n - 1 }',
      'class Step {}\ncount(Step)',
      "import { inc } from './inc'\ncount(inc)",
      "import inc from './inc'\ncount(up ? inc : 5)",
      'count(global)',
      'const set = (next: number | ((n: number) => number)) => { count(next) }',
      'const set = (next: Update) => { count(next) }',
      'const set = (next: typeof global) => { count(next) }',
      'const set = () => { const next: Update<number> = given; count(next) }',
      'const set = (next = (n) => n) => { count(next) }',
      'const set = ({ next = (n) => n }) => { count(next) }',
      'const set = () => { const [next = (n) => n] = given; count(next) }',
      'const set: Dispatch<SetStateAction<number>> = (next) => { count(next) }',
      'const set: (next: number) => void = (next) => { count(next) }',
      'const set = ((next) => { count(next) }) as Update',
      'const set = ((next) => { count(next) }) satisfies Update',
      'const api: Api = { set(next) { count(next) } }',
      'const api: Api = { on: [(next) => { count(next) }] }',
      'const set: Update = useCallback((next) => { count(next) }, [])',
      'const make = (): Update => (next) => { count(next) }',
      'function make(): Update { if (up) return function (next) { count(next) } }',
      'const run = (set: Update = (next) => { count(next) }) => set',
      'class Store { set: Update = (next) => { count(next) } }',
      'const set: Update = ({ next }) => { count(next) }',
      'const set = ({ next }: Props) => { count(next) }',
      'const set = ({ next = 5 }: Props) => { count(next) }',
      'const set = ({ next }: Props = {}) => { count(next) }',
      'const set = ({ next }: { next: () => void }) => { count(next) }',
      'const set = ({ next }: { next(): void }) => { count(next) }',
      'const set = useCallback<Setter>((next) => { count(next) }, [])',
      'const set = useCallback<(next: number) => void>((next) => { count(next) }, [])',
      'const Api = createContext<Api>({ set(next) { count(next) } })',
      'const store = new Store<number, Setter>((next) => { count(next) })',
      'const set = (next: { (): void }) => { count(next) }',
      'const set = (next: { new (): object }) => { count(next) }',
      'const set = (next: new () => object) => { count(next) }',
      'const set = (next: { [name: string]: number }) => { count(next) }',
      'const set = ({ next = (n) => n }: { next: number }) => { count(next) }',
      "const set = ({ next }: import('./props').Props) => { count(next) }",
      'const set = () => { const { next }: Props = given; count(next) }',
      'const set = () => { let next = 5; next = given; count(next) }',
      'const set = () => { var next; count(next) }',
      'const set = () => { let { next } = given; count(next) }',
    ]) {
      const source = `${head}const count = ${init}\n${use}\n`
      expect(fix(rule, source), use).toBe(source)
    }
  })

  it.each(RULES)('%s: writes a value that nothing in the file calls a function', (rule, init, head) => {
    for (const use of [
      'void count(5)',
      'const set = (next) => { count(next) }',
      'const set = (next: number) => { count(next) }',
      'const set = (next = 5) => { count(next) }',
      'const set = ({ next }) => { count(next) }',
      'const set = ({ next }: { next: number }) => { count(next) }',
      'const all = list.map<number>((next) => { count(next); return next })',
      'const set: Update = ({ next }: { next: number }) => { count(next) }',
      'const set = ({ next = 5 }: { next?: number | undefined }) => { count(next) }',
      'const all: number[] = list.map((next) => { count(next); return next })',
      'const Page: Page = () => { const set = (next) => { count(next) }; return set }',
      'const Page: Page = () => { function set(next) { count(next) } return set }',
      'const Page: Page = () => { list.forEach((next) => { count(next) }) }',
      'const Page: Page = () => <Field onPick={(next) => { count(next) }} />',
      'const Page: Page = () => class { set(next) { count(next) } }',
      'const run: Run = () => { try { given() } catch (error) { count(error) } }',
      'const set = ({ next, by = (n) => n }) => { count(next) }',
      'const set = () => { const next = 5; count(next) }',
      "const set = () => { let next: number | string = 5; next = '6'; count(next) }",
      'const set = () => { const { next } = given; count(next) }',
      'const set = () => { for (const next of given) count(next) }',
      'const set = () => { try { given() } catch (error) { count(error) } }',
      'const a = b, b = a\nconst set = () => { count(a) }',
      'count(undefined)',
      'const set = (e) => { count(e.target.value) }',
    ]) {
      const source = `${head}const count = ${init}\n${use}\n`
      expect(fix(rule, source), use).toBe(`${head}const count = ${init}\n${use.replace('count(', 'count.set(')}\n`)
    }
  })

  it.each(RULES)('%s: looks at each value once, also in a chain', (rule, init, head) => {
    for (const length of [14, 16, 18, 200]) {
      const chain = Array.from({ length }, (_, i) => `const a${i + 1} = a${i} ?? a${i}`).join('\n')
      const start = performance.now()
      const fixed = fix(rule, `${head}const count = ${init}\nconst a0 = 1\n${chain}\ncount(a${length})\n`)
      expect(fixed).toContain(`count.set(a${length})`)
      expect(performance.now() - start, `${length} constants`).toBeLessThan(1500)
    }
  })

  it.each(RULES)('%s: is no fix where only the name says that it is Pyreon’s', (rule, init) => {
    const source = `const count = ${init}\nconst a = <button onClick={() => count(5)} />\n`
    expect(fix(rule, source)).toBe(source)
  })
})

describe('a function with the same name as Pyreon’s', () => {
  const findings = (rule: string, source: string) =>
    lintFile(join(dir, 'src/a.tsx'), source, allRules, { rules: { [`pyreon/${rule}`]: 'error' } }).diagnostics

  it.each([
    ['no-signal-call-write', 'signal', 'signal(0)', 'count(5)'],
    ['no-signal-call-write', 'computed', 'computed(() => 0)', 'count(5)'],
    ['no-storage-write-as-call', 'useStorage', "useStorage('count', 0)", 'count(5)'],
    ['consistent-signal-read', 'signal', 'signal(0)', 'export const a = <p>{count}</p>'],
    ['consistent-signal-read', 'computed', 'computed(() => 0)', 'export const a = <p>{count}</p>'],
  ])('%s: %s', (rule, name, init, then) => {
    const use = `const count = ${init}\n${then}\n`
    // In alien-signals, `count(5)` writes.
    for (const own of [
      `import { ${name} } from 'alien-signals'\n`,
      `import { ${name} } from './own'\n`,
      `import { make as ${name} } from 'x'\n`,
      `import { ${name} } from '@pyreon/preact-compat/signals'\n`,
      `function ${name}() {}\n`,
    ]) {
      expect(findings(rule, own + use), own).toEqual([])
    }
    for (const pyreon of ['', `import { ${name} } from '@pyreon/reactivity'\n`, `import { ${name} } from '@pyreon/store'\n`]) {
      expect(findings(rule, pyreon + use), pyreon).toHaveLength(1)
    }
  })

  it.each([
    ['use-by-not-key', 'For', 'export const a = <For each={a} key={(b) => b.id}>{c}</For>\n'],
    ['query-options-as-function', 'useQuery', "export const useTodos = () => useQuery({ queryKey: ['a'] })\n"],
    ['no-signal-call-write', 'signal', 'const count = signal(0)\ncount(5)\n'],
    ['no-storage-write-as-call', 'useStorage', "const count = useStorage('count', 0)\ncount(5)\n"],
    ['no-storage-write-as-call', 'useCookie', "const count = useCookie('count', 0)\ncount(5)\n"],
    ['consistent-signal-read', 'signal', 'const count = signal(0)\nexport const a = <p>{count}</p>\n'],
    ['consistent-signal-read', 'computed', 'const count = computed(() => 0)\nexport const a = <p>{count}</p>\n'],
  ])('%s: changes the code only for the %s that the file imports from Pyreon', (rule, name, use) => {
    for (const other of [
      '',
      `import { ${name} } from './own'\n`,
      `import { ${name} } from './vendor/@pyreon/core'\n`,
      `import { ${name} } from '@chakra-ui/react'\n`,
      `import { ${name} } from '@pyreon/solid-compat'\n`,
      `import { other as ${name} } from '@pyreon/core'\n`,
      `import ${name} from '@pyreon/core'\n`,
      `import * as ${name} from '@pyreon/core'\n`,
      `import * as own from '@pyreon/core'\nconst { ${name} } = own\n`,
      `function ${name}() {}\n`,
      `import { ${name} } from '@pyreon/core'\nexport const own = (${name}) => ${name}()\n`,
    ]) {
      const source = other + use
      expect(applyFixes(source, findings(rule, source)), other).toBe(source)
    }
    const source = `import { ${name} } from '@pyreon/core'\n${use}`
    expect(applyFixes(source, findings(rule, source))).not.toBe(source)
  })
})

describe('all rules together', () => {
  const rules = Object.fromEntries(allRules.map((rule) => [rule.meta.id, 'error'] as const))
  const file = (): string => join(dir, 'src/a.tsx')

  /** What `--fix` writes, run after run, until nothing is left to fix. */
  function fixAll(source: string): string {
    let fixed = source
    for (let pass = 0; pass < 10; pass++) {
      const result = lintFile(file(), fixed, allRules, { rules })
      const next = applyFileFixes(result, fixed)
      expect(result.diagnostics.map((finding) => finding.ruleId), fixed).not.toContain('pyreon-lint/broken-fix')
      if (next === undefined) return fixed
      expect(parseSync('a.tsx', next, { sourceType: 'module' }).errors, next).toEqual([])
      fixed = next
    }
    throw new Error(`Still not done after 10 runs: ${fixed}`)
  }

  it('fixes one element with every attribute they look at, in any order', () => {
    const attributes = [
      'href="https://x.y"',
      'target="_blank"',
      'role="link"',
      'autoFocus',
      'className="a"',
      'tabIndex={3}',
    ]
    for (const first of attributes) {
      for (const second of attributes) {
        if (first === second) continue
        const rest = attributes.filter((attribute) => attribute !== first && attribute !== second)
        const fixed = fixAll(`const a = <a ${[first, second, ...rest].join(' ')}>x</a>\n`)
        for (const kept of ['href="https://x.y"', 'target="_blank"', ' rel="noopener noreferrer"', ' class="a"', ' tabIndex={0}']) {
          expect(fixed.split(kept), fixed).toHaveLength(2)
        }
        expect(fixed).not.toMatch(/role=|autoFocus|className/)
      }
    }
  })

  it('fixes neighbouring expressions and statements', () => {
    const fixed = fixAll(
      [
        "import { signal } from '@pyreon/reactivity'",
        "import { useQuery } from '@pyreon/query'",
        'const count = signal(1)',
        'export function Page() {',
        "  const on = typeof document === 'undefined'||typeof window !== 'undefined'",
        "  if (import.meta.env.DEV) throw new Error('bad')",
        "  const user = useQuery({ queryKey: ['a'] })",
        '  return <label htmlFor="b" className="c" onClick={() => count(5)}>{on}{user}{count}</label>',
        '}',
        '',
      ].join('\n'),
    )
    expect(fixed).toContain('isServer||isClient')
    expect(fixed).toContain("if (process.env.NODE_ENV !== 'production')")
    expect(fixed).toContain("useQuery(() => ({ queryKey: ['a'] }))")
    expect(fixed).toContain('<label for="b" class="c" onClick={() => count.set(5)}>')
  })
})

describe('the other fixes', () => {
  const QUERY = "import { useQuery } from '@pyreon/query'\n"
  const FOR = "import { For } from '@pyreon/core'\n"
  // [rule, before, after]. Without `after` the rule reports and changes nothing.
  const CASES: [rule: string, before: string, after?: string][] = [
    ['no-signal-call-write', 'const double = computed(() => 2)\ndouble(5)'],
    ['no-error-without-prefix', "throw new Error('it\\'s bad')", "throw new Error('[Pyreon] it\\'s bad')"],
    ['no-error-without-prefix', "throw new Error('a\\nb\\\\d')", "throw new Error('[Pyreon] a\\nb\\\\d')"],
    ['no-error-without-prefix', 'throw new Error(`no ${a}`)', 'throw new Error(`[Pyreon] no ${a}`)'],
    [
      'prefer-isserver',
      "import { signal } from '@pyreon/reactivity'\nconst a = typeof document === 'undefined'",
      "import { signal, isServer } from '@pyreon/reactivity'\nconst a = isServer",
    ],
    [
      'prefer-isserver',
      "import { isServer as onServer } from '@pyreon/reactivity'\nconst a = typeof document === 'undefined'",
      "import { isServer as onServer } from '@pyreon/reactivity'\nconst a = onServer",
    ],
    [
      'prefer-isserver',
      "import a from 'a' // why\r\nconst b = typeof document === 'undefined'",
      "import a from 'a' // why\r\nimport { isServer } from '@pyreon/reactivity'\r\nconst b = isServer",
    ],
    ['prefer-isserver', "const isServer = typeof document === 'undefined'"],
    [
      'prefer-isserver',
      "import { isServer } from '@pyreon/reactivity'\nfunction run(isServer = typeof document === 'undefined') {}",
    ],
    [
      'prefer-isserver',
      "import { isServer as onServer } from '@pyreon/reactivity'\nconst run = (onServer) => typeof document === 'undefined'",
    ],
    [
      'prefer-isserver',
      "import { isServer } from '@pyreon/reactivity'\nconst a = typeof document /* why */ === 'undefined'",
    ],
    ['prefer-isserver', "#!/usr/bin/env node\nconst a = typeof document === 'undefined'"],
    ['prefer-isserver', "'use strict'\nconst a = typeof document === 'undefined'"],
    ['prefer-isserver', "// @ts-nocheck\nconst a = typeof document === 'undefined'"],
    ['prefer-isserver', "import a from 'a'; const b = typeof document === 'undefined'"],
    ['prefer-isserver', "import * as r from '@pyreon/reactivity'\nconst b = typeof document === 'undefined'"],
    ['query-options-as-function', "useQuery({ queryKey: ['a'] })"],
    ['query-options-as-function', `${QUERY}useQuery({ queryKey: ['a'] })`, `${QUERY}useQuery(() => ({ queryKey: ['a'] }))`],
    [
      'query-options-as-function',
      `${QUERY}useQuery({ queryFn: async () => await load() })`,
      `${QUERY}useQuery(() => ({ queryFn: async () => await load() }))`,
    ],
    ['query-options-as-function', `${QUERY}async function a() { useQuery({ queryKey: [await key()] }) }`],
    [
      'query-options-as-function',
      `${QUERY}useQuery({ queryKey: [id(), props.id()] })`,
      `${QUERY}useQuery(() => ({ queryKey: [id(), props.id()] }))`,
    ],
    ['query-options-as-function', `${QUERY}useQuery({ queryKey: ['a', useParams().id] })`],
    ['query-options-as-function', `${QUERY}useQuery({ queryKey: ['a', router.useParams().id] })`],
    ['query-options-as-function', `${QUERY}useQuery({ queryKey: ['a', crypto.randomUUID()] })`],
    ['query-options-as-function', `${QUERY}useQuery({ queryKey: ['a', new Date()] })`],
    ['query-options-as-function', `${QUERY}useQuery({ queryKey: ['a', next++] })`],
    [
      'query-options-as-function',
      `${QUERY}useQuery({ queryFn: () => load(crypto.randomUUID()) })`,
      `${QUERY}useQuery(() => ({ queryFn: () => load(crypto.randomUUID()) }))`,
    ],
    ['no-classname', '<p className="a" />', '<p class="a" />'],
    ['no-classname', '<p class="a" className="b" />'],
    ['no-classname', '<Card className="a" />'],
    ['no-htmlfor', '<label htmlFor="a" />', '<label for="a" />'],
    ['no-htmlfor', '<label for="a" htmlFor="b" />'],
    ['no-onchange', '<input onChange={a} />', '<input onInput={a} />'],
    ['no-onchange', '<input onInput={a} onChange={b} />'],
    ['use-by-not-key', '<For each={a} key={(b) => b.id}>{c}</For>'],
    [
      'use-by-not-key',
      `${FOR}export const a = <For each={a} key={(b) => b.id}>{c}</For>`,
      `${FOR}export const a = <For each={a} by={(b) => b.id}>{c}</For>`,
    ],
    ['use-by-not-key', `${FOR}export const a = <For each={a} key={group.id}>{c}</For>`],
    ['no-redundant-role', '<nav role="navigation" {...a} />', '<nav {...a} />'],
    ['no-redundant-role', '<nav {...a} role="navigation" />'],
    ['no-target-blank-without-rel', '<a target="_blank" />', '<a target="_blank" rel="noopener noreferrer" />'],
    ['no-target-blank-without-rel', '<a {...a} target="_blank" />'],
    ['no-autofocus', '<input a="b"autoFocus c />', '<input a="b" c />'],
    ['no-autofocus', '<Dialog autoFocus />'],
    ['no-positive-tabindex', '<p tabIndex={3} tabindex="2" />', '<p tabIndex={0} tabindex="0" />'],
    ['no-positive-tabindex', '<Tabs tabIndex={3} />'],
    [
      'no-uncalled-hook-accessor',
      "import { useAuth } from '@pyreon/hooks'\nconst { user: person } = useAuth()\nconst a = [!person, person?.name, person() ?? 1, person]",
      "import { useAuth } from '@pyreon/hooks'\nconst { user: person } = useAuth()\nconst a = [!person(), person()?.name, person() ?? 1, person]",
    ],
    [
      'no-uncalled-hook-accessor',
      "import { useMap as useChart } from '@pyreon/hooks'\nconst map = useChart()\nconst a = `${map.camera}` + map.markers.length",
      "import { useMap as useChart } from '@pyreon/hooks'\nconst map = useChart()\nconst a = `${map.camera()}` + map.markers().length",
    ],
  ]

  it.each(CASES)('%s: %j', (rule, before, after = before) => {
    expect(fix(rule, before)).toBe(after)
  })

  // These rules only add an empty line between two statements.
  const PADDING = [
    'padding-before-return',
    'padding-between-declarations',
    'padding-around-multiline-blocks',
    'padding-between-component-sections',
  ]

  it('every rule with a fix has a test here', () => {
    const tested = [
      ...CASES.map(([rule]) => rule),
      ...PADDING,
      'no-process-dev-gate',
      'consistent-signal-read',
      'no-storage-write-as-call',
    ]
    const fixable = allRules.filter((rule) => rule.meta.fixable).map((rule) => rule.meta.id)
    expect(fixable.sort()).toEqual([...new Set(tested)].map((rule) => `pyreon/${rule}`).sort())
  })
})
