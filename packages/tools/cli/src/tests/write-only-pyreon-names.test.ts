/**
 * `pyreon check --fix` and `pyreon-lint --fix` change a file only by names that
 * it imports from Pyreon, and only where the rest keeps its meaning. The two
 * parse with different parsers, so each has its own way to follow a name: this
 * file gives both the same code.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { lint } from '@pyreon/lint'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { check } from '../check'
import { stdoutToConsoleLog } from './stdout-to-console'

const RULES = ['use-by-not-key', 'no-signal-call-write', 'no-storage-write-as-call', 'query-options-as-function']
const PACKAGES = ['core', 'reactivity', 'query', 'storage']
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
  writeFileSync(join(cwd, '.pyreonlintrc.json'), JSON.stringify({ rules: Object.fromEntries(RULES.map((id) => [`pyreon/${id}`, 'error'])) }))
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
  by: readonly ('check' | 'lint')[]
}

const WRITES: Write[] = [
  {
    name: 'For',
    from: 'core',
    before: 'export const View = (props) => <For each={props.items} key={(item) => item.id}>{(item) => <li>{item.name}</li>}</For>\n',
    after: 'export const View = (props) => <For each={props.items} by={(item) => item.id}>{(item) => <li>{item.name}</li>}</For>\n',
    by: ['check', 'lint'],
  },
  {
    name: 'signal',
    from: 'reactivity',
    before: "const tone = signal('red')\nexport const View = () => <button onClick={() => tone('blue')}>{tone()}</button>\n",
    after: "const tone = signal('red')\nexport const View = () => <button onClick={() => tone.set('blue')}>{tone()}</button>\n",
    by: ['check', 'lint'],
  },
  {
    name: 'VNodeChild',
    from: 'core',
    before: 'export const child = (value: unknown) => value as unknown as VNodeChild\n',
    after: 'export const child = (value: unknown) => value\n',
    by: ['check'],
  },
  {
    name: 'useStorage',
    from: 'storage',
    before: "const tone = useStorage('tone', 'red')\nexport const paint = () => { tone('blue') }\n",
    after: "const tone = useStorage('tone', 'red')\nexport const paint = () => { tone.set('blue') }\n",
    by: ['lint'],
  },
  {
    name: 'useQuery',
    from: 'query',
    before: "export const useTodos = () => useQuery({ queryKey: ['todos'] })\n",
    after: "export const useTodos = () => useQuery(() => ({ queryKey: ['todos'] }))\n",
    by: ['lint'],
  },
]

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

describe.each(WRITES)('a change that goes by $name', ({ name, from, before, after, by }) => {
  it('is made for the name that the file imports from Pyreon', async () => {
    const head = `import { ${name} } from '@pyreon/${from}'\n`
    const files = await fixed(head + before)
    expect(files.check).toBe(head + (by.includes('check') ? after : before))
    expect(files.lint).toBe(head + (by.includes('lint') ? after : before))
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
    ['where the call has two values', 'export const run = () => { count(1, 2) }\n'],
    ['where the key belongs to the `<For>` itself', 'export const View = (props) => <>{props.groups.map((group) => <For key={group.id} each={group.items}>{(item) => <li>{item.name}</li>}</For>)}</>\n'],
    ['where the `<For>` has a key and a `by`', 'export const View = (props) => <>{props.groups.map((group) => <For key={group.id} each={group.items} by={(item) => item.id}>{(item) => <li>{item.name}</li>}</For>)}</>\n'],
  ])('%s', async (_where, body) => {
    const source = HEAD + body
    expect(await fixed(source)).toEqual({ check: source, lint: source })
  })
})
