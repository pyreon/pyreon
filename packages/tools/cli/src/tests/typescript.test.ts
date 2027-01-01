/**
 * `loadTs`: the codemods and `pyreon doctor` parse with the TypeScript that `@pyreon/compiler` installs, whatever
 * version the project is on. When that copy does not load, the failure names who needed it and says how to fix it.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const missing = vi.hoisted(() => ({ on: false, stub: undefined as unknown, from: '' }))

vi.mock('node:module', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:module')>()
  return {
    ...real,
    createRequire: (url: string | URL) => {
      const req = real.createRequire(url)
      return (id: string): unknown => {
        if (id === 'typescript') missing.from = String(url)
        if (missing.on && id === 'typescript') throw new Error("Cannot find module 'typescript'")
        if (missing.stub !== undefined && id === 'typescript') return missing.stub

        return req(id)
      }
    },
  }
})

const { loadTs } = await import('../typescript')
const { doctor } = await import('../doctor')
const { upgrade } = await import('../upgrade')
const { routerTabsFunction } = await import('../codemods/router-tabs-function')

let dir: string | undefined

afterEach(() => {
  missing.on = false
  missing.stub = undefined
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  dir = undefined
  vi.restoreAllMocks()
})

describe('loadTs', () => {
  it('returns the TypeScript compiler API when it is installed', () => {
    const ts = loadTs('any')
    expect(typeof ts.createSourceFile).toBe('function')
  })

  it('looks from where @pyreon/compiler is installed, so the version of the project does not matter', () => {
    loadTs('any')
    expect(missing.from).toBe(import.meta.resolve('@pyreon/compiler'))
    const own = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
    // A peer range below 7 made npm refuse to install the CLI beside TypeScript 7.
    expect(own.peerDependencies).not.toHaveProperty('typescript')
    const compiler = JSON.parse(readFileSync(new URL('../package.json', import.meta.resolve('@pyreon/compiler')), 'utf8'))
    expect(compiler.dependencies).toHaveProperty('typescript')
  })

  it('names the codemod and the fix when typescript is missing', () => {
    missing.on = true
    expect(() => loadTs('zero-placeholder-color')).toThrow(
      "[Pyreon] zero-placeholder-color cannot load the TypeScript parser that `@pyreon/compiler` installs (Cannot find module 'typescript'). The install is broken",
    )
  })

  it('stops the upgrade before it writes when that copy has no parser API, as in TypeScript 7', () => {
    missing.stub = { version: '7.1.2', versionMajorMinor: '7.1' }
    expect(() => loadTs('any')).toThrow('installs (version 7.1.2 has no parser API). An override')
    dir = mkdtempSync(join(tmpdir(), 'pyreon-upgrade-ts7-'))
    const manifest = JSON.stringify({ dependencies: { '@pyreon/core': '0.54.0' } })
    const source = `import { _resetIdCounter } from '@pyreon/core'\n`
    writeFileSync(join(dir, 'package.json'), manifest)
    writeFileSync(join(dir, 'a.ts'), source)
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(upgrade({ cwd: dir, to: '0.55.0', write: true })).toBe(1)
    expect(said.mock.calls.join('\n').replaceAll(/\s+/g, ' ')).toMatch(/has no parser API.*Nothing was changed\.$/)
    expect(readFileSync(join(dir, 'package.json'), 'utf8')).toBe(manifest)
    expect(readFileSync(join(dir, 'a.ts'), 'utf8')).toBe(source)
  })

  it('is only reached for a candidate file: a codemod with nothing to parse never needs typescript', () => {
    missing.on = true
    // No `@pyreon/router` import → rejected by the text pre-filter before parsing.
    expect(routerTabsFunction.transform(`createRouter({ tabs: [] })\n`, 'a.ts')).toBeNull()
    // A candidate file does need it, and reports which codemod asked.
    expect(() =>
      routerTabsFunction.transform(`import { createRouter } from '@pyreon/router'\ncreateRouter({ tabs: [] })\n`, 'a.ts'),
    ).toThrow('[Pyreon] router-tabs-function cannot load the TypeScript parser')
  })

  it('fails `pyreon doctor --ci` when the doc-claims gate cannot parse', async () => {
    missing.stub = { version: '7.1.2', versionMajorMinor: '7.1' }
    dir = mkdtempSync(join(tmpdir(), 'pyreon-doctor-ts7-'))
    mkdirSync(join(dir, 'scripts'))
    writeFileSync(join(dir, 'scripts/check-doc-claims.ts'), '')
    mkdirSync(join(dir, 'packages/tools/lathe/src'), { recursive: true })
    writeFileSync(join(dir, 'packages/tools/lathe/package.json'), JSON.stringify({ name: '@pyreon/lathe', bin: { lathe: 'x.js' } }))
    writeFileSync(join(dir, 'packages/tools/lathe/src/x.ts'), "export const s = 'npx lathe check'\n")
    let out = ''
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk, ...rest) => {
      out += String(chunk)
      for (const done of rest) if (typeof done === 'function') done()
      return true
    })
    expect(await doctor({ cwd: dir, only: ['doc-claims'], ci: true, format: 'json', fix: false })).toBeGreaterThan(0)
    expect(out).toContain('doc-claims/gate-failed')
    expect(out).toContain('has no parser API')
    expect(out).not.toContain('Nothing was changed')
  })
})
