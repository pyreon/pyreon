/**
 * Tests for `runCli` — the reusable CLI entry extracted from `cli.ts`'s
 * `main()`. Both the `pyreon-lint` bin and `@pyreon/cli`'s `pyreon lint`
 * delegate to it, so its exit-code contract is the shared surface.
 *
 * Contract: returns 0 (ok) / 1 (errors), or null for long-running modes
 * (--watch / --lsp). The long-running paths are NOT exercised here — they
 * start real fs.watch / stdin servers; their `return null` branch is verified
 * by reading the code, not by spinning a server in a unit test.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { runCli } from '../cli'

const dirs: string[] = []
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})
function fixture(file: string, contents: string): string {
  const root = mkdtempSync(join(tmpdir(), 'pyreon-runcli-'))
  dirs.push(root)
  writeFileSync(join(root, file), contents)
  return root
}

// Silence the command's stdout during tests (it prints reports/help).
// `runCli` is async now — the default lint path uses a worker pool — so the
// spy has to stay installed until the promise settles, not just until the
// call returns.
async function quiet<T>(fn: () => T | Promise<T>): Promise<T> {
  const spy = vi.spyOn(console, 'log').mockImplementation(() => {})
  const write = vi.spyOn(process.stdout, 'write').mockImplementation((() => true) as typeof process.stdout.write)
  try {
    return await fn()
  } finally {
    spy.mockRestore()
    write.mockRestore()
  }
}

describe('runCli — exit-code contract', () => {
  it('--help / --version / --list return 0 without exiting', async () => {
    expect(await quiet(() => runCli(['--help']))).toBe(0)
    expect(await quiet(() => runCli(['--version']))).toBe(0)
    expect(await quiet(() => runCli(['--list']))).toBe(0)
  })

  it('a clean file returns 0', async () => {
    const root = fixture('clean.ts', 'export const answer = 42\n')
    expect(await quiet(() => runCli([root, '--format', 'json']))).toBe(0)
  })

  it('a file with an error-level violation returns 1', async () => {
    // Module-scope `window` access trips `no-window-in-ssr`; force it to error
    // so the result is deterministic regardless of preset defaults.
    const root = fixture('bad.ts', 'export const w = window.innerWidth\n')
    const code = await quiet(() =>
      runCli([root, '--rule', 'pyreon/no-window-in-ssr=error', '--format', 'json']),
    )
    expect(code).toBe(1)
  })

  it('--quiet on a clean file still returns 0', async () => {
    const root = fixture('clean2.ts', 'export const x = 1\n')
    expect(await quiet(() => runCli([root, '--quiet']))).toBe(0)
  })

  it('a path that does not exist returns 1, is named, and the others are linted', async () => {
    const root = fixture('clean3.ts', 'export const x = 1\n')
    const missing = join(root, 'typo')
    const run = async (...args: string[]): Promise<{ code: number | null; out: string; err: string }> => {
      let out = ''
      let err = ''
      const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(((s: unknown) => {
        out += String(s)

        return true
      }) as typeof process.stdout.write)
      const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(((s: unknown) => {
        err += String(s)

        return true
      }) as typeof process.stderr.write)
      try {
        return { code: await runCli(args), out, err }
      } finally {
        stdout.mockRestore()
        stderr.mockRestore()
      }
    }

    const text = await run(root, missing)
    expect(text.code).toBe(1)
    expect(text.out).toContain('1 file')
    expect(text.err).toContain('path not found')

    const json = await run(root, missing, '--format', 'json')
    expect(json.code).toBe(1)
    expect(() => JSON.parse(json.out)).not.toThrow()

    const gha = await run(root, missing, '--format', 'gha')
    expect(gha.code).toBe(1)
    expect(gha.out).toContain('::error title=pyreon-lint::path not found')
  })
})

describe('runCli — the config file’s preset', () => {
  it('is honoured when no --preset is given', async () => {
    // Regression: `--preset` defaulted to 'recommended', and an explicit preset
    // wins over the config file — so every CLI run ignored the file's preset,
    // and `"preset": ["recommended", "readable"]` turned nothing on.
    const root = fixture(
      'a.ts',
      'export function f() {\n  g()\n  g()\n  g()\n  return 1\n}\ndeclare function g(): void\n',
    )
    const config = join(root, '.pyreonlintrc.json')
    writeFileSync(config, JSON.stringify({ preset: ['recommended', 'readable'] }))
    const out: string[] = []
    // Reports go through `writeOut` (`process.stdout.write`), not `console.log` (#4799).
    const spy = vi.spyOn(process.stdout, 'write').mockImplementation(((s: unknown) => {
      out.push(String(s))
      return true
    }) as typeof process.stdout.write)
    try {
      await runCli([root, '--config', config, '--format', 'json'])
    } finally {
      spy.mockRestore()
    }
    const ids = (JSON.parse(out.join('\n')) as { files: { diagnostics: { ruleId: string }[] }[] }).files
      .flatMap((f) => f.diagnostics)
      .map((d) => d.ruleId)
    expect(ids).toContain('pyreon/padding-before-return')
  })
})
