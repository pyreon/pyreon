import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mcpServerCommand, type PackageManager } from '../index'

// An MCP server speaks JSON-RPC over STDOUT, so whatever `.mcp.json` launches
// it with must print nothing of its own there. Yarn 1 did: `yarn run` wrote
// `yarn run v1.22.22`, `$ pyreon-mcp` and `Done in …` into the channel. This
// spawns every generated command, for each package manager installed on the
// machine, against a stand-in `@pyreon/mcp` that prints one JSON-RPC line, and
// requires stdout to be JSON lines only. Yarn 2+ runs nowhere: its `run`
// needs a project berry installed itself (install state), which an offline
// test cannot create.

const PROJECT = mkdtempSync(join(tmpdir(), 'pyreon-mcp-stdio-'))
afterAll(() => rmSync(PROJECT, { recursive: true, force: true }))

const LINE = JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} })

beforeAll(() => {
  writeFileSync(
    join(PROJECT, 'package.json'),
    JSON.stringify({ name: 'stdio-probe', version: '0.0.0', private: true, devDependencies: { '@pyreon/mcp': '0.0.0' } }),
  )
  const pkg = join(PROJECT, 'node_modules', '@pyreon', 'mcp')
  mkdirSync(pkg, { recursive: true })
  writeFileSync(
    join(pkg, 'package.json'),
    JSON.stringify({ name: '@pyreon/mcp', version: '0.0.0', bin: { 'pyreon-mcp': './cli.js' } }),
  )
  writeFileSync(join(pkg, 'cli.js'), `#!/usr/bin/env node\nprocess.stdout.write(${JSON.stringify(`${LINE}\n`)})\n`)
  chmodSync(join(pkg, 'cli.js'), 0o755)
  mkdirSync(join(PROJECT, 'node_modules', '.bin'), { recursive: true })
  symlinkSync('../@pyreon/mcp/cli.js', join(PROJECT, 'node_modules', '.bin', 'pyreon-mcp'))
})

function versionOf(bin: string): string | undefined {
  const r = spawnSync(bin, ['--version'], { encoding: 'utf8' })

  return r.status === 0 ? r.stdout.trim() : undefined
}

/** Package managers that must be present (CI sets this to what it provisions). */
const REQUIRED = (process.env.PYREON_REQUIRE_PACKAGE_MANAGERS ?? '')
  .split(',')
  .map((p) => p.trim())
  .filter((p) => p.length > 0)

const CASES: Array<[PackageManager, string]> = [
  ['npm', 'npx'],
  ['bun', 'bunx'],
  ['pnpm', 'pnpm'],
  ['yarn', 'yarn'],
]

function expectPureJsonStdout(pm: PackageManager, bin: string, version: string): void {
  const { command, args } = mcpServerCommand(pm, version)
  expect(command).toBe(bin)
  const r = spawnSync(command, args, {
    cwd: PROJECT,
    encoding: 'utf8',
    timeout: 60_000,
    // Never reach the registry: a launcher that does not resolve the local
    // install must fail here, not download the real server.
    env: { ...process.env, npm_config_offline: 'true', npm_config_user_agent: '' },
  })
  expect(r.status, r.stderr).toBe(0)
  expect(r.stdout.split('\n').filter((l) => l.length > 0)).toEqual([LINE])
}

describe('the generated MCP command keeps stdout pure JSON-RPC', () => {
  it('npm is available (Node always ships it), so at least one case really runs', () => {
    expect(versionOf('npm')).toBeDefined()
  })

  for (const [pm, bin] of CASES) {
    it(`${pm}: stdout carries only the server JSON lines`, (ctx) => {
      const version = versionOf(pm)
      if (version === undefined) {
        // CI lists the package managers it provisions; there a missing one
        // is a broken gate, not a skip (a skip in CI proved nothing for pnpm
        // until it was provisioned). Locally, an absent tool just skips.
        expect(REQUIRED, `${pm} is required here (PYREON_REQUIRE_PACKAGE_MANAGERS) but not installed`).not.toContain(pm)

        return ctx.skip(`${pm} is not installed`)
      }
      expectPureJsonStdout(pm, bin, version)
    })
  }
})
