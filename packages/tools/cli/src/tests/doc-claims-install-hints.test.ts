/**
 * The doc-claims gate rejects a message about a missing package that only fits
 * Bun: `-d` means "development dependency" in Bun alone (npm and yarn 1 wrote
 * the package to `dependencies`), a remark behind a command that is pasted
 * breaks it, and "Install it: bun add x" is no help in an npm project. Nor does
 * it pass one that calls every failure to load a package "not installed".
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runDocClaimsGate } from '../doctor/gates/doc-claims'
import { findBunOnlyInstallHints, INSTALL_HINT_ALLOWANCES } from '../doctor/gates/doc-claims-install-hints'

const REPO = resolve(import.meta.dirname, '../../../../..')

let root = ''

const put = (rel: string, body: string): void => {
  const path = join(root, rel)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, body)
}

const found = (body: string): string[] => {
  put('packages/tools/x/src/a.ts', body)

  return findBunOnlyInstallHints(root).map((f) => f.code.replace('doc-claims/install-hint-', ''))
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pyreon-install-hints-'))
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('install hints in published source', () => {
  it.each([
    ['only Bun', "throw new Error('sharp is missing. Install it: bun add sharp')", ['bun-only']],
    ['the flag of Bun', "const m = 'needs Vite. npm works too:\\n\\n    bun add -d vite\\n'", ['dev-flag']],
    ['the flag of Bun behind the package', "const m = 'npm works too: `bun add vite -d`'", ['dev-flag']],
    ['the long flag of Bun', "const m = 'npm works too: `bun add --dev vite`'", ['dev-flag']],
    ['the flag at another package manager', "const m = 'needs Vite: npm install -d vite'", ['dev-flag']],
    ['the flag in the second command of a line', "const m = 'bun add -D vite, or npm i vite --dev'", ['dev-flag']],
    ['a remark behind a pasted command', "const m = 'needs Vite:\\n  bun add -D vite (or npm/pnpm/yarn)'", ['not-pasteable']],
    ['the same with the command on its own source line', "const m = 'needs Vite:\\n' +\n  '  bun add -D vite (or npm)\\n'", ['not-pasteable']],
    ['a template', 'const m = `Install it: bun add ${name}`', ['bun-only']],
    [
      'a catch that does not look at the error',
      "try {\n  await import('sharp')\n} catch {\n  throw new Error('sharp is not installed: bun add sharp (or npm/pnpm/yarn)')\n}",
      ['hides-error'],
    ],
  ])('reports %s', (_name, body, codes) => {
    expect(found(body)).toEqual(codes)
  })

  it.each([
    ['one line that names the others', "const m = 'Install it: bun add -D sharp (or npm/pnpm/yarn)'"],
    ['a sentence before the command', "const m = 'needs Vite (with Bun here; npm, pnpm and yarn work too):\\n' +\n  '    bun add -D vite\\n\\n' +\n  '  (`scan` works without it.)'"],
    ['a remark on the next line of the same string', "const m = 'npm works too:\\n\\n    bun add -D playwright-core\\n\\n  (`playwright` works too.)'"],
    [
      'a catch that asks what failed',
      "try {\n  await import('sharp')\n} catch (error) {\n  if (!isPackageMissing(error, 'sharp')) throw error\n  throw new Error('Install it: bun add sharp (or npm/pnpm/yarn)', { cause: error })\n}",
    ],
    ['a comment', '// bun add -d vite\nexport const a = 1'],
    ['a package whose name has a -d in it', "const m = 'Install it: bun add x-d y (or npm/pnpm/yarn)'"],
    ['the flag of another command', "const m = 'run npm install, then docker run -d x && npm install y; tar -d'"],
  ])('accepts %s', (_name, body) => {
    expect(found(body)).toEqual([])
  })

  it('leaves tests and allowed files alone, and says where a fault is', () => {
    put('packages/tools/x/src/tests/a.test.ts', "const m = 'bun add x'")
    for (const file of INSTALL_HINT_ALLOWANCES.keys()) put(file, "const m = 'bun add x'")
    put('packages/tools/x/src/b.ts', "\n\nconst m = 'bun add x'")
    const findings = findBunOnlyInstallHints(root)
    expect(findings).toHaveLength(1)
    expect(findings[0]!.message).toContain('packages/tools/x/src/b.ts:3:')
  })

  it('reads the README of a package for the flag, and lets it name only Bun', () => {
    put('packages/tools/x/README.md', '```bash\nbun add x\nbun add -d vite\nbun add -D vite\n```\n')
    put('README.md', 'bun add -d x\n')
    const findings = findBunOnlyInstallHints(root)
    expect(findings.map((f) => f.code)).toEqual(['doc-claims/install-hint-dev-flag'])
    expect(findings[0]!.message).toContain('packages/tools/x/README.md:3:')
  })

  it.each([
    'Run npm install. Then start the server with --dev.',
    'npm install || docker run -d x',
    'npm install | tee -d',
    'bun install (docker run -d x)',
    '| npm install vite | the server with -d |',
    '[npm install](https://x) and pass --dev',
    '<code>npm install</code> and then --dev',
  ])('leaves the flag of something else alone: %s', (line) => {
    put('packages/tools/x/README.md', line)
    expect(findBunOnlyInstallHints(root)).toEqual([])
  })

  it.each(['yarn add --dev vite', 'npm i @types/node@22.1 -d', 'Run npm install -d vite.'])('reports the flag of the command: %s', (line) => {
    put('packages/tools/x/README.md', line)
    expect(findBunOnlyInstallHints(root)).toHaveLength(1)
  })

  it('reads an editor extension next to the source', () => {
    put('packages/tools/x/vscode/extension.js', "show('Run `bun add x`.')")
    expect(findBunOnlyInstallHints(root).map((f) => f.code)).toEqual(['doc-claims/install-hint-bun-only'])
  })

  it('is part of the gate result', async () => {
    put('scripts/check-doc-claims.ts', '')
    put('packages/tools/x/src/a.ts', "const m = 'bun add x'")
    const result = await runDocClaimsGate({ cwd: root })
    expect(result.findings.some((f) => f.code === 'doc-claims/install-hint-bun-only')).toBe(true)
  })

  it('finds nothing in this repository', () => {
    expect(findBunOnlyInstallHints(REPO).map((f) => f.message)).toEqual([])
  })
})
