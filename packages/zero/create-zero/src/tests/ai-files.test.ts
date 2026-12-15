/**
 * What a scaffolded project tells its AI assistant.
 *
 * The rules come from `@pyreon/ai-guidance` (shared with create-multiplatform
 * and the MCP server's instructions); these specs pin how create-zero frames
 * them: every instruction file carries the shared text verbatim, `.mcp.json`
 * and the commands follow the package manager the user ran, `AGENTS.md` is
 * on by default and `CLAUDE.md` imports it instead of duplicating it.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  mcpServerCommand,
  renderCompatRules,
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

async function scaffoldIn(overrides: Partial<ProjectConfig>): Promise<{ dir: string; read: (path: string) => string }> {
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

  return { dir, read: (path) => readFileSync(join(dir, path), 'utf8') }
}

async function scaffoldWith(overrides: Partial<ProjectConfig>): Promise<(path: string) => string> {
  return (await scaffoldIn(overrides)).read
}

const AI_FILES = ['.mcp.json', 'AGENTS.md', 'CLAUDE.md', '.cursor/rules/pyreon.md', '.github/copilot-instructions.md']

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

  // #5100: assistants read these from the directory they start in, the
  // repository root; they used to land in `apps/web/` only.
  it.each(['bun', 'npm', 'pnpm', 'yarn'] as const)(
    'monorepo (created with %s): the AI files and .mcp.json are at the root, and run @pyreon/mcp from there',
    async (pm) => {
      const { dir, read } = await scaffoldIn({ template: 'monorepo', packageManager: pm })
      for (const file of AI_FILES) {
        expect(existsSync(join(dir, file)), file).toBe(true)
        expect(existsSync(join(dir, 'apps/web', file)), `apps/web/${file}`).toBe(false)
      }
      // The root scripts call `bun run --filter`, so bun runs the server, and
      // the root installs it, so `bunx` finds the project's own bin.
      expect(JSON.parse(read('.mcp.json'))).toEqual({ mcpServers: { pyreon: mcpServerCommand('bun') } })
      const root = JSON.parse(read('package.json')) as {
        scripts: Record<string, string>
        devDependencies?: Record<string, string>
      }
      expect(root.devDependencies).toHaveProperty('@pyreon/mcp')
      expect(JSON.parse(read('apps/web/package.json')).devDependencies).not.toHaveProperty('@pyreon/mcp')
      // Every command the rules name is a root script.
      const agents = read('AGENTS.md')
      const named = [...agents.matchAll(/`(\w+) run ([\w:-]+)`/g)]
      expect(named.length).toBeGreaterThanOrEqual(4)
      for (const [, tool, script] of named) {
        expect(tool).toBe('bun')
        expect(root.scripts, `script ${script}`).toHaveProperty(script as string)
      }
      // It says where the app is, and carries the same rules as a flat app.
      expect(agents).toContain('The web app is `apps/web/`')
      expect(agents).toContain('`@demo/ui`')
      expect(agents).toContain(renderCoreRules())
      expect(read('CLAUDE.md')).toBe('# CLAUDE.md\n\n@AGENTS.md\n')
    },
  )

  it('monorepo without MCP: no .mcp.json and no @pyreon/mcp anywhere', async () => {
    const { dir, read } = await scaffoldIn({ template: 'monorepo', aiTools: ['agents'] })
    expect(existsSync(join(dir, '.mcp.json'))).toBe(false)
    expect(existsSync(join(dir, 'AGENTS.md'))).toBe(true)
    expect(JSON.parse(read('package.json')).devDependencies).toBeUndefined()
  })

  // #5099: a compat project's hooks and `className` are real; telling the
  // assistant otherwise has it rewrite working code.
  it.each(['react', 'preact', 'vue', 'solid'] as const)(
    '--compat %s: guidance describes compat mode, not "no React hooks", and makes no hot-reload promise',
    async (compat) => {
      // With `@pyreon/hooks` installed, which a Pyreon project would be told to use.
      const read = await scaffoldWith({ compat, features: ['hooks'] })
      for (const file of ['AGENTS.md', '.cursor/rules/pyreon.md', '.github/copilot-instructions.md']) {
        const body = read(file)
        expect(body, file).toContain(renderCompatRules(compat))
        expect(body, file).toContain(`through \`@pyreon/${compat}-compat\``)
        expect(body, file).not.toContain('It is not React')
        expect(body, file).not.toContain('`useRef` do not exist')
        expect(body, file).not.toContain('Hot reload keeps')
        expect(body, file).not.toContain('(not `className`)')
        expect(body, file).toContain('nativeCompat(Component)')
        // `useEffect` + `addEventListener` is the framework's own idiom there.
        expect(body, file).not.toContain('instead of `addEventListener`')
        expect(body, file).not.toContain('check for React patterns')
        // The rules that hold in compat mode are still there.
        expect(body, file).toContain('throw notFound()')
        expect(body, file).not.toContain('{{')
      }
      const react = compat === 'react' || compat === 'preact'
      expect(read('AGENTS.md').includes('`className` and `htmlFor` work'), 'className line').toBe(react)
    },
  )

  it('a Pyreon project keeps the Pyreon rules, the className rule and the hot-reload rule', async () => {
    const body = (await scaffoldWith({ compat: 'none' }))('AGENTS.md')
    expect(body).toContain('It is not React')
    expect(body).toContain('(not `className`)')
    expect(body).toContain('Hot reload keeps')
    expect(body).not.toContain('code on Pyreon')
  })

  it('--yes selects MCP, CLAUDE.md and AGENTS.md', async () => {
    const config = await runPrompts(parseArgs(['cz-ai-yes-does-not-exist', '--yes']))
    expect(config.aiTools).toEqual(['mcp', 'claude', 'agents'])
  })
})
