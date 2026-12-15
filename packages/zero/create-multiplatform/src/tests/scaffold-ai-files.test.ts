import { mcpServerCommand, renderCoreRules, renderToolsSection } from '@pyreon/ai-guidance'
import { describe, expect, it } from 'vitest'
import { buildScaffold } from '../scaffold'

// The AI-agent files are static text, so the failure mode is DRIFT: guidance
// that names a command or primitive the scaffold no longer has, or Pyreon
// rules that differ from what create-zero ships. These specs tie every command
// the instructions mention to what the scaffold defines, and the rules to the
// one shared source (`@pyreon/ai-guidance`).
describe('buildScaffold — AI agent files', () => {
  const files = buildScaffold({ name: 'my-app' })
  const get = (p: string) => files.find((f) => f.path === p)?.content ?? ''

  it('ships AGENTS.md, CLAUDE.md and .mcp.json', () => {
    const paths = files.map((f) => f.path)
    expect(paths).toContain('AGENTS.md')
    expect(paths).toContain('CLAUDE.md')
    expect(paths).toContain('.mcp.json')
  })

  it('AGENTS.md is titled with the project name; CLAUDE.md imports it instead of a second copy', () => {
    expect(get('AGENTS.md').startsWith('# my-app\n')).toBe(true)
    expect(get('CLAUDE.md')).toBe('# CLAUDE.md\n\n@AGENTS.md\n')
  })

  it('carries the shared Pyreon rules and MCP tool list verbatim (the same text create-zero ships)', () => {
    expect(get('AGENTS.md')).toContain(renderCoreRules())
    expect(get('AGENTS.md')).toContain(renderToolsSection())
  })

  it.each(['bun', 'npm', 'pnpm', 'yarn'] as const)(
    '%s: .mcp.json starts the installed @pyreon/mcp with that package manager',
    (pm) => {
      const out = buildScaffold({ name: 'my-app', packageManager: pm })
      const read = (p: string) => out.find((f) => f.path === p)?.content ?? ''
      expect(JSON.parse(read('.mcp.json'))).toEqual({ mcpServers: { pyreon: mcpServerCommand(pm) } })
      const pkg = JSON.parse(read('package.json')) as {
        scripts: Record<string, string>
        devDependencies: Record<string, string>
      }
      expect(pkg.devDependencies).toHaveProperty('@pyreon/mcp')
      const named = [...read('AGENTS.md').matchAll(/`(\w+) run ([\w:-]+)`/g)]
      expect(named.length).toBeGreaterThan(0)
      for (const [, tool, script] of named) {
        expect(tool).toBe(pm)
        expect(pkg.scripts, `script ${script}`).toHaveProperty(script as string)
      }
    },
  )

  it('an unset package manager is npm (npx ships with Node; bunx needs bun)', () => {
    expect(JSON.parse(get('.mcp.json')).mcpServers.pyreon.command).toBe('npx')
  })

  it('yarn 1 gets --silent so its banner stays off the MCP stdout; yarn 2+ does not', () => {
    const mcp = (version: string) =>
      JSON.parse(
        buildScaffold({ name: 'my-app', packageManager: 'yarn', packageManagerVersion: version }).find(
          (f) => f.path === '.mcp.json',
        )?.content ?? '{}',
      ).mcpServers.pyreon.args
    expect(mcp('1.22.22')).toEqual(['--silent', 'run', 'pyreon-mcp'])
    expect(mcp('4.5.1')).toEqual(['run', 'pyreon-mcp'])
  })

  it('names only pyreon-native subcommands the scaffold scripts also use or the CLI documents', () => {
    expect(get('AGENTS.md')).toContain('npx pyreon-native check --source=src')
    // `check` is the CLI's own verb; `build:ios` runs `pyreon-native build` (through `pyreon_native`).
    expect(get('scripts/build-ios.sh')).toContain('pyreon_native build')
  })
})
