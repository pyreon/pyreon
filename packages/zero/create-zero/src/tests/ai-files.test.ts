/**
 * What a scaffolded project tells its AI assistant.
 *
 * The rules come from `@pyreon/ai-guidance` (shared with create-multiplatform
 * and the MCP server's instructions); these specs pin how create-zero frames
 * them: every instruction file carries the shared text verbatim, `.mcp.json`
 * and the commands follow the package manager the user ran, `AGENTS.md` is
 * on by default and `CLAUDE.md` imports it instead of duplicating it.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  mcpServerCommand,
  renderCoreRules,
  renderToolsSection,
  renderWebAppRules,
} from '@pyreon/ai-guidance'
import { afterEach, describe, expect, it } from 'vitest'
import { parseArgs } from '../args'
import { runPrompts } from '../prompts'
import { scaffold } from '../scaffold'
import type { ProjectConfig } from '../templates'

const dirs: string[] = []

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

async function scaffoldWith(overrides: Partial<ProjectConfig>): Promise<(path: string) => string> {
  const dir = mkdtempSync(join(tmpdir(), 'cz-ai-'))
  dirs.push(dir)
  await scaffold({
    name: 'demo',
    targetDir: dir,
    template: 'app',
    renderMode: 'ssr-stream',
    adapter: 'vercel',
    features: [],
    packageStrategy: 'meta',
    integrations: [],
    aiTools: ['mcp', 'claude', 'agents', 'cursor', 'copilot'],
    compat: 'none',
    lint: true,
    typedRoutes: false,
    ...overrides,
  })

  return (path) => readFileSync(join(dir, path), 'utf8')
}

describe('create-zero AI instruction files', () => {
  it('every instruction file carries the shared rules verbatim (no second copy to drift)', async () => {
    const read = await scaffoldWith({})
    const pkg = JSON.parse(read('package.json')) as {
      dependencies: Record<string, string>
      devDependencies: Record<string, string>
    }
    const installed = new Set([...Object.keys(pkg.dependencies), ...Object.keys(pkg.devDependencies)])
    for (const file of ['AGENTS.md', '.cursor/rules/pyreon.md', '.github/copilot-instructions.md']) {
      const body = read(file)
      expect(body, file).toContain(renderCoreRules())
      expect(body, file).toContain(renderWebAppRules(installed))
      expect(body, file).toContain(renderToolsSection())
      expect(body, file).not.toContain('{{')
    }
  })

  it('CLAUDE.md imports AGENTS.md when both are scaffolded, and carries the rules when alone', async () => {
    expect((await scaffoldWith({}))('CLAUDE.md')).toBe('# CLAUDE.md\n\n@AGENTS.md\n')
    const alone = (await scaffoldWith({ aiTools: ['claude'] }))('CLAUDE.md')
    expect(alone).toContain(renderCoreRules())
    // No `.mcp.json`, so no section pointing at its tools.
    expect(alone).not.toContain(renderToolsSection())
  })

  it.each(['bun', 'npm', 'pnpm', 'yarn'] as const)(
    '%s: .mcp.json starts the local server with that package manager, and the commands use it',
    async (pm) => {
      const read = await scaffoldWith({ packageManager: pm })
      expect(JSON.parse(read('.mcp.json'))).toEqual({ mcpServers: { pyreon: mcpServerCommand(pm) } })
      const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts
      // `@pyreon/mcp` is what `.mcp.json` runs, so the project must install it.
      expect(JSON.parse(read('package.json')).devDependencies).toHaveProperty('@pyreon/mcp')
      const named = [...read('AGENTS.md').matchAll(/`(\w+) run ([\w:-]+)`/g)]
      expect(named.length).toBeGreaterThanOrEqual(4)
      for (const [, tool, script] of named) {
        expect(tool).toBe(pm)
        expect(scripts, `script ${script}`).toHaveProperty(script as string)
      }
    },
  )

  // The guidance told every project to import from `@pyreon/hooks`, which only
  // the `hooks` feature installs.
  it('names @pyreon/hooks only when the project installs it', async () => {
    expect((await scaffoldWith({ features: [] }))('AGENTS.md')).not.toContain('@pyreon/hooks')
    expect((await scaffoldWith({ features: ['hooks'] }))('AGENTS.md')).toContain('@pyreon/hooks')
  })

  it('records the yarn version: yarn 1 gets --silent, yarn 2+ does not', async () => {
    const one = await scaffoldWith({ packageManager: 'yarn', packageManagerVersion: '1.22.22' })
    expect(JSON.parse(one('.mcp.json')).mcpServers.pyreon.args).toEqual(['--silent', 'run', 'pyreon-mcp'])
    const four = await scaffoldWith({ packageManager: 'yarn', packageManagerVersion: '4.5.1' })
    expect(JSON.parse(four('.mcp.json')).mcpServers.pyreon.args).toEqual(['run', 'pyreon-mcp'])
  })

  it('an unset package manager is npm (npx ships with Node; bunx needs bun)', async () => {
    expect(JSON.parse((await scaffoldWith({}))('.mcp.json')).mcpServers.pyreon.command).toBe('npx')
  })

  it('the monorepo template always names bun (its root scripts need it)', async () => {
    const read = await scaffoldWith({ template: 'monorepo', packageManager: 'npm' })
    expect(JSON.parse(read('apps/web/.mcp.json')).mcpServers.pyreon.command).toBe('bunx')
    expect(read('apps/web/AGENTS.md')).toContain('`bun run dev`')
  })

  it('--yes selects MCP, CLAUDE.md and AGENTS.md', async () => {
    const config = await runPrompts(parseArgs(['cz-ai-yes-does-not-exist', '--yes']))
    expect(config.aiTools).toEqual(['mcp', 'claude', 'agents'])
  })
})
