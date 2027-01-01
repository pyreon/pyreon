/**
 * In an app with `pyreon({ compat: 'react' })` React is what the code is
 * written in, so `--fix` leaves it as it is. The same file in a plain Pyreon
 * app is on its way to Pyreon, and is migrated.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { check } from '../check'
import { doctor } from '../doctor'
import { stdoutToConsoleLog } from './stdout-to-console'

const dirs: string[] = []

afterEach(() => {
  vi.restoreAllMocks()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const REACT = `import { useEffect, useState } from 'react'

export function Search({ label }) {
  const [term, setTerm] = useState('')
  useEffect(() => {
    document.title = term
  }, [term])

  return (
    <label className="search" htmlFor="term">
      {label}
      <input id="term" value={term} onChange={(event) => setTerm(event.target.value)} />
    </label>
  )
}
`

const CODE = {
  react: REACT,
  preact: REACT.replace("'react'", "'preact/hooks'"),
  vue: `import { onMounted, ref } from 'vue'

export function Search({ label }) {
  const term = ref('')
  onMounted(() => {
    term.value = location.search
  })

  return () => <label class="search">{label}<input value={term.value} onChange={(event) => (term.value = event.target.value)} /></label>
}
`,
  solid: `import { createSignal } from 'solid-js'

export function Search(props) {
  const [term, setTerm] = createSignal('')

  return <label className="search">{props.label}<input value={term()} onChange={(event) => setTerm(event.currentTarget.value)} /></label>
}
`,
  svelte: `import { onMount } from 'svelte'
import { writable } from 'svelte/store'

const term = writable('')
export function Search({ label }) {
  onMount(() => term.set(location.search))

  return <label className="search">{label}<input onChange={(event) => term.set(event.target.value)} /></label>
}
`,
} as const

interface Project {
  /** What the Vite config gives to `pyreon()`, no config when left out. */
  options?: string
  dependencies?: readonly string[]
}

function project(source: string, { options, dependencies = [] }: Project): { cwd: string; file: string } {
  const cwd = mkdtempSync(join(tmpdir(), 'cli-compat-code-'))
  dirs.push(cwd)
  mkdirSync(join(cwd, 'src'))
  const deps = Object.fromEntries(['@pyreon/core', ...dependencies].map((name) => [name, '*']))
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name: 'my-app', private: true, dependencies: deps }))
  if (options !== undefined) {
    writeFileSync(join(cwd, 'vite.config.ts'), `import pyreon from '@pyreon/vite-plugin'\n\nexport default { plugins: [pyreon(${options})] }\n`)
  }
  const file = join(cwd, 'src/Search.tsx')
  writeFileSync(file, source)

  return { cwd, file }
}

/** What a command says in JSON. */
async function said(run: () => Promise<unknown>): Promise<any> {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const stdout = stdoutToConsoleLog()
  await run()
  const text = log.mock.calls.map((call) => call[0]).join('')
  log.mockRestore()
  stdout.mockRestore()

  return JSON.parse(text)
}

const COMMANDS = {
  'pyreon check': async (cwd: string, fix: boolean): Promise<string[]> => {
    const report = await said(() => check({ cwd, paths: ['src'], fix, json: true }))

    return report.findings.filter((found: { source: string }) => found.source === 'react').map((found: { code: string }) => found.code)
  },
  'pyreon doctor': async (cwd: string, fix: boolean): Promise<string[]> => {
    const report = await said(() => doctor({ cwd, fix, ci: true, format: 'json', only: ['react-patterns'] }))

    return report.gates.flatMap((gate: { findings: { code: string }[] }) => gate.findings.map((found) => found.code))
  },
}

describe.each(Object.entries(COMMANDS))('%s', (_name, run) => {
  /** What the command says about the file, and what it leaves of it. */
  async function after(source: string, where: Project): Promise<{ codes: string[]; code: string }> {
    const { cwd, file } = project(source, where)
    const codes = await run(cwd, false)
    expect(readFileSync(file, 'utf8')).toBe(source)
    await run(cwd, true)

    return { codes, code: readFileSync(file, 'utf8') }
  }

  it.each(Object.entries(CODE))('leaves the code of a %s app as it is, and says nothing about it', async (layer, source) => {
    expect(await after(source, { options: `{ compat: '${layer}' }` })).toEqual({ codes: [], code: source })
  })

  it('goes by the package where no config says it', async () => {
    expect(await after(REACT, { dependencies: ['@pyreon/react-compat'] })).toEqual({ codes: [], code: REACT })
  })

  it('goes by the file that names the layer itself', async () => {
    const source = `/** @jsxImportSource @pyreon/react-compat */\n${REACT}`
    expect(await after(source, { options: '' })).toEqual({ codes: [], code: source })
  })

  it.each([
    ['a plain Pyreon app', REACT, { options: '' }],
    ['a plain Pyreon app that still has the package', REACT, { options: '', dependencies: ['@pyreon/react-compat'] }],
    ['a file written for Pyreon in a compat app', `/** @jsxImportSource @pyreon/core */\n${REACT}`, { options: "{ compat: 'react' }" }],
  ])('migrates %s', async (_case, source, where) => {
    const { codes, code } = await after(source, where)
    expect(codes.join()).toContain('use-state')
    expect(code).toContain("const term = signal('')")
    expect(code).not.toContain('className')
  })
})
