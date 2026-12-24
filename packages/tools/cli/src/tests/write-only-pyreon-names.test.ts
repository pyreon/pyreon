/**
 * `pyreon check --fix` and `pyreon-lint --fix` change a file only by names that
 * it imports from Pyreon, and only where the rest keeps its meaning. The two
 * parse with different parsers, so each has its own way to follow a name: this
 * file gives both the same code.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AUTO_FIXABLE_PYREON_CODES } from '@pyreon/compiler/analyze'
import { allRules, lint } from '@pyreon/lint'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { check } from '../check'
import { stdoutToConsoleLog } from './stdout-to-console'

const PACKAGES = ['core', 'reactivity', 'query', 'storage', 'hooks']
const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function project(source: string): { cwd: string; read: () => string } {
  const cwd = mkdtempSync(join(tmpdir(), 'cli-write-names-'))
  dirs.push(cwd)
  mkdirSync(join(cwd, 'src'))
  const dependencies = Object.fromEntries(PACKAGES.map((name) => [`@pyreon/${name}`, '*']))
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name: 'my-app', private: true, dependencies }))
  writeFileSync(join(cwd, '.pyreonlintrc.json'), JSON.stringify({ rules: Object.fromEntries(WRITES.flatMap(({ rule }) => (rule ? [[`pyreon/${rule}`, 'error']] : []))) }))
  const file = join(cwd, 'src/view.tsx')
  writeFileSync(file, source)

  return { cwd, read: () => readFileSync(file, 'utf8') }
}

/** The file after `pyreon check --fix` and after `pyreon-lint --fix`, each on its own copy. */
async function fixed(source: string): Promise<{ check: string; lint: string }> {
  const checked = project(source)
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const stdout = stdoutToConsoleLog()
  await check({ cwd: checked.cwd, paths: ['src'], fix: true, json: true })
  stdout.mockRestore()
  log.mockRestore()
  const linted = project(source)
  lint({ paths: [join(linted.cwd, 'src')], config: join(linted.cwd, '.pyreonlintrc.json'), fix: true })

  return { check: checked.read(), lint: linted.read() }
}

interface Write {
  /** The name that the change goes by, and the package of Pyreon that has it. */
  name: string
  from: string
  before: string
  after: string
  /** The code of `pyreon check`, and the rule of `pyreon-lint`, that make the change. */
  code?: string
  rule?: string
}

const WRITES: Write[] = [
  {
    name: 'For',
    from: 'core',
    before: 'export const View = (props) => <For each={props.items} key={(item) => item.id}>{(item) => <li>{item.name}</li>}</For>\n',
    after: 'export const View = (props) => <For each={props.items} by={(item) => item.id}>{(item) => <li>{item.name}</li>}</For>\n',
    code: 'for-with-key',
    rule: 'use-by-not-key',
  },
  {
    name: 'signal',
    from: 'reactivity',
    before: "const tone = signal('red')\nexport const View = () => <button onClick={() => tone('blue')}>{tone()}</button>\n",
    after: "const tone = signal('red')\nexport const View = () => <button onClick={() => tone.set('blue')}>{tone()}</button>\n",
    code: 'signal-write-as-call',
    rule: 'no-signal-call-write',
  },
  {
    name: 'VNodeChild',
    from: 'core',
    before: 'export const child = (value: unknown) => value as unknown as VNodeChild\n',
    after: 'export const child = (value: unknown) => value\n',
    code: 'as-unknown-as-vnodechild',
  },
  {
    name: 'useStorage',
    from: 'storage',
    before: "const tone = useStorage('tone', 'red')\nexport const paint = () => { tone('blue') }\n",
    after: "const tone = useStorage('tone', 'red')\nexport const paint = () => { tone.set('blue') }\n",
    rule: 'no-storage-write-as-call',
  },
  {
    name: 'useQuery',
    from: 'query',
    before: "export const useTodos = () => useQuery({ queryKey: ['todos'] })\n",
    after: "export const useTodos = () => useQuery(() => ({ queryKey: ['todos'] }))\n",
    rule: 'query-options-as-function',
  },
  {
    name: 'signal',
    from: 'reactivity',
    before: "const tone = signal('red')\nexport const View = () => <p title={tone}>{tone}</p>\n",
    after: "const tone = signal('red')\nexport const View = () => <p title={tone()}>{tone()}</p>\n",
    rule: 'consistent-signal-read',
  },
  {
    name: 'computed',
    from: 'reactivity',
    before: "const tone = computed(() => 'red')\nexport const View = () => <p>{tone}</p>\n",
    after: "const tone = computed(() => 'red')\nexport const View = () => <p>{tone()}</p>\n",
    rule: 'consistent-signal-read',
  },
  {
    name: 'useAuth',
    from: 'hooks',
    before: 'const { user } = useAuth()\nexport const View = () => (!user ? <a href="/login">Log in</a> : null)\n',
    after: 'const { user } = useAuth()\nexport const View = () => (!user() ? <a href="/login">Log in</a> : null)\n',
    rule: 'no-uncalled-hook-accessor',
  },
]

/** The other rules with a fix, and what they go by in place of a name that a package exports. */
const BY_SOMETHING_ELSE: Record<string, string> = {
  'no-classname': 'an attribute of an HTML element',
  'no-htmlfor': 'an attribute of an HTML element',
  'no-onchange': 'an attribute of an HTML element',
  'no-target-blank-without-rel': 'an attribute of an HTML element',
  'no-positive-tabindex': 'an attribute of an HTML element',
  'no-autofocus': 'an attribute of an HTML element',
  'no-redundant-role': 'an attribute of an HTML element',
  'prefer-isserver': '`typeof window`; it adds the import of what it writes',
  'no-process-dev-gate': '`typeof process` and `import.meta.env`',
  'no-error-without-prefix': 'the text of an `Error`, in the packages of Pyreon only',
  'padding-between-declarations': 'lines: it adds blank ones',
  'padding-before-return': 'lines: it adds blank ones',
  'padding-between-component-sections': 'lines: it adds blank ones',
  'padding-around-multiline-blocks': 'lines: it adds blank ones',
}

/** The same spelling, from somewhere else or from nowhere that the file names. */
const ELSEWHERE: [what: string, head: (name: string) => string][] = [
  ['another package', (name) => `import { ${name} } from 'other'\n`],
  ['the framework of a compat layer', (name) => `import { ${name} } from '@pyreon/solid-compat'\n`],
  ['a file that may pass on Pyreon’s', (name) => `import { ${name} } from './ui'\n`],
  ['another export of Pyreon’s', (name) => `import { other as ${name} } from '@pyreon/core'\n`],
  ['a namespace', (name) => `import * as pyreon from '@pyreon/core'\nconst { ${name} } = pyreon\n`],
  ['the file itself', (name) => `const ${name} = (...given) => given.length\n`],
  ['nowhere', () => ''],
]

// A new one belongs into one of the lists, so that somebody decides whether it goes by a name.
it('every rule with a fix, and every code that `pyreon check --fix` repairs, is in one of the lists', () => {
  const listed = [...WRITES.flatMap(({ rule }) => rule ?? []), ...Object.keys(BY_SOMETHING_ELSE)]
  expect(allRules.filter(({ meta }) => meta.fixable).map(({ meta }) => meta.id.replace('pyreon/', '')).sort()).toEqual([...new Set(listed)].sort())
  expect([...AUTO_FIXABLE_PYREON_CODES].sort()).toEqual(WRITES.flatMap(({ code }) => code ?? []).sort())
})

describe.each(WRITES)('a change that goes by $name ($code, $rule)', ({ name, from, before, after, code, rule }) => {
  it('is made for the name that the file imports from Pyreon', async () => {
    const head = `import { ${name} } from '@pyreon/${from}'\n`
    const files = await fixed(head + before)
    expect(files.check).toBe(head + (code ? after : before))
    expect(files.lint).toBe(head + (rule ? after : before))
  })

  it.each(ELSEWHERE)('is not made for the same name from %s', async (_what, head) => {
    const source = head(name) + before
    expect(await fixed(source)).toEqual({ check: source, lint: source })
  })
})

describe('a file with names of Pyreon stays as it is', () => {
  const HEAD = "import { For } from '@pyreon/core'\nimport { computed, signal } from '@pyreon/reactivity'\n\nconst count = signal(0)\n"

  it.each([
    ['where a computed is called with a value', 'const double = computed(() => count() * 2)\nexport const run = () => { double(5) }\n'],
    ['where another binding has the name of a signal', 'export const each = (list) => list.map((count) => { count(5) })\n'],
    ['where the value is a function, which means `update`', 'export const add = () => { count((n) => n + 1) }\n'],
    ['where the result is used', 'export const read = () => count(5)\n'],
    ['where the value is a function by its name', 'const next = (n) => n + 1\nexport const add = () => { count(next) }\n'],
    ['where another file has the value', "import { next } from './next'\nexport const add = () => { count(next) }\n"],
    ['where the type of the value has a function', 'export const set = (next: number | ((n: number) => number)) => { count(next) }\n'],
    ['where the type of the value has a name', 'export const set = (next: Update) => { count(next) }\n'],
    ['where the variable of the function has a type', 'export const set: Dispatch<SetStateAction<number>> = (next) => { count(next) }\n'],
    ['where the call around the function has a type', 'export const set = debounce<Setter>((next) => { count(next) }, 100)\n'],
    ['where the object of the function has a type', 'export const Api = createContext<Api>({ set(next) { count(next) } })\n'],
    ['where the type of the properties has a name', 'export const set = ({ next }: Props) => { count(next) }\n'],
    ['where a property is a function by its type', 'export const set = ({ next }: { next: () => void }) => { count(next) }\n'],
    ['where the default of the value is a function', 'export const set = ({ next = (n) => n }) => { count(next) }\n'],
    ['where the value is a variable that can change', 'export const set = () => { let next = 5; next = given; count(next) }\n'],
    ['where the call has two values', 'export const run = () => { count(1, 2) }\n'],
    ['where the key belongs to the `<For>` itself', 'export const View = (props) => <>{props.groups.map((group) => <For key={group.id} each={group.items}>{(item) => <li>{item.name}</li>}</For>)}</>\n'],
    ['where the `<For>` has a key and a `by`', 'export const View = (props) => <>{props.groups.map((group) => <For key={group.id} each={group.items} by={(item) => item.id}>{(item) => <li>{item.name}</li>}</For>)}</>\n'],
  ])('%s', async (_where, body) => {
    const source = HEAD + body
    expect(await fixed(source)).toEqual({ check: source, lint: source })
  })

  it.each([
    ['a parameter', 'export const set = (next) => { count(next) }\n'],
    ['a parameter with a type of no name', 'export const set = (next: number) => { count(next) }\n'],
    ['a property with a type of no name', 'export const set = ({ next }: { next: number }) => { count(next) }\n'],
    ['a constant', 'export const set = () => { const next = 5; count(next) }\n'],
    ['what is caught', 'export const set = () => { try { count() } catch (error) { count(error) } }\n'],
  ])('but not where the value is %s', async (_what, body) => {
    const code = HEAD + body.replace(/count\((?=next|error)/, 'count.set(')
    expect(await fixed(HEAD + body)).toEqual({ check: code, lint: code })
  })
})
