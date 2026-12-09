import {
  CORE_RULES,
  detectPackageManager,
  mcpJson,
  mcpServerCommand,
  type PackageManager,
  renderCoreRules,
  renderMcpInstructions,
  renderToolsSection,
  renderWebAppRules,
  runScript,
  WEB_APP_RULES,
} from '../index'

describe('package manager', () => {
  it('reads the agent name from npm_config_user_agent and falls back to bun', () => {
    expect(detectPackageManager('pnpm/9.12.0 npm/? node/v22.11.0 darwin arm64')).toBe('pnpm')
    expect(detectPackageManager('npm/10.9.0 node/v22.11.0 darwin arm64 workspaces/false')).toBe('npm')
    expect(detectPackageManager('yarn/1.22.22 npm/? node/v22.11.0 darwin arm64')).toBe('yarn')
    expect(detectPackageManager('bun/1.3.0 npm/? node/v24.3.0 darwin arm64')).toBe('bun')
    expect(detectPackageManager('deno/2.0.0')).toBe('bun')
    expect(detectPackageManager(undefined)).toBe('bun')
  })

  it('runs scripts with `<pm> run`', () => {
    expect(runScript('pnpm', 'doctor')).toBe('pnpm run doctor')
  })

  // `.mcp.json` used to hardcode `bunx` for everyone; an npm, pnpm or yarn
  // user without Bun got an MCP server that never started.
  it('starts the local @pyreon/mcp with the chosen package manager, never bunx for non-bun users', () => {
    const cases: Array<[PackageManager, string, string[]]> = [
      ['bun', 'bunx', ['@pyreon/mcp']],
      ['npm', 'npx', ['@pyreon/mcp']],
      ['pnpm', 'pnpm', ['exec', 'pyreon-mcp']],
      ['yarn', 'yarn', ['run', 'pyreon-mcp']],
    ]
    for (const [pm, command, args] of cases) {
      expect(mcpServerCommand(pm)).toEqual({ command, args })
      expect(JSON.parse(mcpJson(pm))).toEqual({ mcpServers: { pyreon: { command, args } } })
      expect(mcpJson(pm).endsWith('}\n')).toBe(true)
    }
  })
})

describe('rendered guidance', () => {
  it('numbers the core rules and leads with the React habits', () => {
    const md = renderCoreRules()
    expect(md.startsWith('## Pyreon is not React\n\n1. There are no React hooks.')).toBe(true)
    expect(md).toContain(`${CORE_RULES.length}. Plain Mode`)
  })

  // The previous principles text said "No 'children as function' trick" next
  // to a <For> whose child IS a render function, and that "signals preserve
  // across reload" (only module-level ones do).
  it('does not repeat the claims the old principles got wrong', () => {
    const all = [renderCoreRules(), renderWebAppRules(), renderToolsSection()].join('\n')
    expect(all).not.toMatch(/children as function/i)
    expect(all).not.toMatch(/preserve across reload/i)
    expect(all).toContain('module-level `signal()`s only')
    expect(all).toContain('the one place children are a function')
  })

  it('covers the traps the old text omitted', () => {
    const all = [renderCoreRules(), renderWebAppRules(), renderToolsSection()].join('\n')
    expect(all).toContain('if (loading()) return') // early returns
    expect(all).toContain('when={() => open()}') // accessor conditions
    expect(all).toContain('`useLoaderData()` returns an **accessor**')
    expect(all).toContain('@pyreon/core/plain') // Plain Mode
    expect(all).toContain('`validate`') // the MCP tools
  })

  it('keeps the MCP instructions short: one line per short rule plus framing', () => {
    const text = renderMcpInstructions()
    const shortRules = [...CORE_RULES, ...WEB_APP_RULES].filter((r) => r.short !== undefined).length
    expect(text.split('\n').length).toBe(shortRules + 2)
    // ~4 chars/token: the instructions ride along on every session.
    expect(text.length / 4).toBeLessThan(250)
  })
})
