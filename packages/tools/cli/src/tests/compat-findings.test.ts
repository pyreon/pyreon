/**
 * What `pyreon check` and `pyreon doctor` say about the code of an app with
 * `pyreon({ compat })`: nothing about its framework's own way, and the same as
 * anywhere about a function that the file imports from Pyreon.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { detectPyreonPatterns } from '@pyreon/compiler/analyze'
import { type CompatLayer, inNativeComponent } from '@pyreon/lint/internal'
import { COMPONENTS_WITH_PACKAGES, ORDINARY_COMPONENTS } from '@pyreon/test-utils/ordinary-components'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { check } from '../check'
import { pyreonFindings } from '../compat-findings'
import { doctor } from '../doctor'
import { stdoutToConsoleLog } from './stdout-to-console'

const dirs: string[] = []

afterEach(() => {
  vi.restoreAllMocks()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** An app with one component. `options` is what its Vite config gives to `pyreon()`. */
function project(options: string, source: string): string {
  const cwd = mkdtempSync(join(tmpdir(), 'cli-compat-findings-'))
  dirs.push(cwd)
  mkdirSync(join(cwd, 'src'))
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name: 'my-app', private: true, dependencies: { '@pyreon/core': '*' } }))
  writeFileSync(join(cwd, 'vite.config.ts'), `import pyreon from '@pyreon/vite-plugin'\n\nexport default { plugins: [pyreon(${options})] }\n`)
  writeFileSync(join(cwd, '.pyreonlintrc.json'), JSON.stringify({ preset: 'strict' }))
  writeFileSync(join(cwd, 'src/Tasks.tsx'), source)

  return cwd
}

/** What a command that is started in `cwd` says in JSON, and the number it returns. */
async function said(cwd: string, run: () => Promise<number>): Promise<{ report: any; result: number }> {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const stdout = stdoutToConsoleLog()
  const before = process.cwd()
  process.chdir(cwd)
  try {
    const result = await run()

    return { report: JSON.parse(log.mock.calls.map((call) => call[0]).join('')), result }
  } finally {
    process.chdir(before)
    log.mockRestore()
    stdout.mockRestore()
  }
}

async function doctorCi(cwd: string): Promise<{ errors: number; codes: string[] }> {
  const { report, result } = await said(cwd, () => doctor({ cwd, fix: false, ci: true, format: 'json', only: ['lint', 'react-patterns', 'pyreon-patterns'] }))
  const codes: string[] = report.gates.flatMap((gate: any) => gate.findings.map((found: any) => found.code))

  // The project has no test and no Vitest config, which `doctor` says.
  return { errors: result, codes: [...new Set(codes)].filter((code) => !code.startsWith('lint/empty-scan')).sort() }
}

async function checked(cwd: string): Promise<string[]> {
  const { report } = await said(cwd, () => check({ cwd, paths: ['src'], fix: false, json: true }))

  return report.findings.map((found: any) => found.code)
}

describe('an app on a compat layer', () => {
  it.each([
    ...Object.entries(ORDINARY_COMPONENTS),
    ...Object.entries(COMPONENTS_WITH_PACKAGES).map(([layer, source]) => [`${layer} with packages`, source] as const),
  ])('has no finding in ordinary code: %s', async (name, source) => {
    const cwd = project(`{ compat: '${name.split(' ')[0]}' }`, source)
    expect(await doctorCi(cwd)).toEqual({ errors: 0, codes: [] })
    expect(await checked(cwd)).toEqual([])
  })

  it('is told of a component that is handed to `nativeCompat`', async () => {
    const source = `import { nativeCompat } from '@pyreon/core'
export const Card = nativeCompat((props) => {
  const open = useOpen()
  if (!open()) return null
  return <h2>{props.title}</h2>
})
export const Row = ({ title }) => (title ? <h2>{title}</h2> : null)
`
    const cwd = project("{ compat: 'react' }", source)
    expect((await doctorCi(cwd)).codes).toEqual(['pyreon-patterns/static-return-null-conditional'])
    expect(await checked(cwd)).toEqual(['static-return-null-conditional'])
  })

  it('is told of a file that is written for Pyreon', async () => {
    const source = `/** @jsxImportSource @pyreon/core */\nexport const Card = ({ title }) => <h2>{title}</h2>\n`
    const cwd = project("{ compat: 'react' }", source)
    expect((await doctorCi(cwd)).codes).toEqual(['lint/pyreon/no-props-destructure', 'pyreon-patterns/props-destructured'])
    expect(await checked(cwd)).toEqual(['props-destructured'])
  })
})

it('a plain Pyreon app has findings in the same React code', async () => {
  const cwd = project('', ORDINARY_COMPONENTS.react)
  const { errors, codes } = await doctorCi(cwd)
  expect(errors).toBeGreaterThan(0)
  expect(codes).toEqual(
    expect.arrayContaining(['lint/pyreon/no-classname', 'pyreon-patterns/props-destructured', 'react-patterns/use-state']),
  )
  expect(await checked(cwd)).toEqual(expect.arrayContaining(['props-destructured', 'use-state']))
})

const codesOn = (layer: CompatLayer | null, code: string): string[] =>
  pyreonFindings({ detectPyreonPatterns, inNativeComponent }, code, 'Tasks.tsx', layer).map((found) => found.code)

/** A finding about a body that runs once, with the component that has it. */
const RUN_ONCE = [
  ['props-destructured', 'const Card = ({ title }) => <h2>{title}</h2>'],
  ['props-destructured-body', 'function Card(props) { const { title } = props; return <h2>{title}</h2> }'],
  ['props-object-copy', 'function Card(props) { const all = { ...props }; return <h2>{all.title}</h2> }'],
  ['props-early-return-conditional', 'function Card(props) { if (props.loading) return <Spinner />; return <h2>{props.title}</h2> }'],
  ['static-early-return-conditional', 'function Card() { const open = useOpen(); if (!open()) return <Spinner />; return <h2>text</h2> }'],
  ['static-return-null-conditional', 'function Card() { const open = useOpen(); if (!open()) return null; return <h2>text</h2> }'],
] as const

describe('a finding about a body that runs once', () => {
  it.each(RUN_ONCE)('%s is for Pyreon and Solid', (code, source) => {
    for (const layer of [null, 'solid'] as const) expect(codesOn(layer, source), `${layer}`).toContain(code)
    for (const layer of ['react', 'preact', 'vue', 'svelte'] as const) expect(codesOn(layer, source), layer).toEqual([])
  })

  it.each(RUN_ONCE)('%s is for a component that `nativeCompat` gets, on every layer', (code, source) => {
    const native = "import { nativeCompat } from '@pyreon/core'\n"
    const inline = source.replace(/^(?:const Card = (.*)|function Card(.*))$/, (_, arrow?: string, rest?: string) => `export const Card = nativeCompat(${arrow ?? `function Card${rest}`})`)
    expect(inline).toContain('nativeCompat(')
    for (const text of [`${native}${source}\nexport default nativeCompat(Card)`, `${native}export default nativeCompat(Card)\n${source}`, native + inline]) {
      for (const layer of ['react', 'preact', 'vue', 'svelte', 'solid'] as const) expect(codesOn(layer, text), `${layer}\n${text}`).toContain(code)
    }
    // The other components of the file are the framework's.
    const other = source.replaceAll('Card', 'Other')
    expect(codesOn('react', `${native}${other}\nexport const Card = nativeCompat((props) => <h2>{props.title}</h2>)\n${other.replaceAll('Other', 'Last')}`)).toEqual([])
  })
})

it.each([
  ['raw-add-event-listener', "onMount(() => { window.addEventListener('resize', draw) })"],
  ['raw-remove-event-listener', "onMount(() => () => window.removeEventListener('resize', draw))"],
  ['css-prop-on-component', "const A = () => <Box css={{ display: 'grid' }} />"],
])('%s suggests something of Pyreon’s, so it is for Pyreon only', (code, source) => {
  expect(codesOn(null, source)).toContain(code)
  for (const layer of ['react', 'solid'] as const) expect(codesOn(layer, source), layer).not.toContain(code)
})

describe('a finding that goes by the name of a Pyreon export', () => {
  it.each([
    ['for-with-key', 'For', '@pyreon/core', 'const A = () => <For each={rows} key={(row) => row.id}>{draw}</For>'],
    ['for-missing-by', 'For', '@pyreon/core', 'const A = () => <For each={rows}>{draw}</For>'],
    ['query-options-as-function', 'useQuery', '@pyreon/query', "const A = () => { const all = useQuery({ queryKey: ['all'] }); return <p>{all.data}</p> }"],
    ['signal-write-as-call', 'signal', '@pyreon/reactivity', 'const count = signal(0)\ncount(1)'],
    ['as-unknown-as-vnodechild', 'VNodeChild', '@pyreon/core', 'const a = <p /> as unknown as VNodeChild'],
  ])('%s needs the import on a layer', (code, name, from, source) => {
    const imported = (module: string): string => `import { ${name} } from '${module}'\n${source}`
    expect(codesOn('react', imported(from))).toContain(code)
    for (const text of [source, imported('./own'), imported('@pyreon/react-compat')]) {
      expect(codesOn('react', text), text).toEqual([])
      expect(codesOn(null, text), text).toContain(code)
    }
  })
})
