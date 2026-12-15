import {
  CORE_RULES,
  detectPackageManager,
  detectPackageManagerAgent,
  mcpJson,
  mcpServerCommand,
  type PackageManager,
  renderCompatRules,
  renderCoreRules,
  renderMcpInstructions,
  renderStance,
  renderToolsSection,
  renderWebAppRules,
  runScript,
  WEB_APP_RULES,
} from '../index'

describe('package manager', () => {
  it('reads the agent name from npm_config_user_agent; unknown is npm unless running on bun', () => {
    expect(detectPackageManager('pnpm/9.12.0 npm/? node/v22.11.0 darwin arm64')).toBe('pnpm')
    expect(detectPackageManager('npm/10.9.0 node/v22.11.0 darwin arm64 workspaces/false')).toBe('npm')
    expect(detectPackageManager('yarn/1.22.22 npm/? node/v22.11.0 darwin arm64')).toBe('yarn')
    expect(detectPackageManager('bun/1.3.0 npm/? node/v24.3.0 darwin arm64')).toBe('bun')
    // `npx` ships with every Node install; `bunx` only exists where bun does.
    expect(detectPackageManager('deno/2.0.0')).toBe('npm')
    expect(detectPackageManager(undefined)).toBe('npm')
    expect(detectPackageManager(undefined, true)).toBe('bun')
  })

  it('keeps the version, because yarn 1 and yarn 2+ need different commands', () => {
    expect(detectPackageManagerAgent('yarn/1.22.22 npm/? node/v22.11.0 darwin arm64')).toEqual({
      name: 'yarn',
      version: '1.22.22',
    })
    expect(detectPackageManagerAgent(undefined)).toEqual({ name: 'npm', version: undefined })
  })

  // Yarn 1 prints `yarn run v1.22.22`, `$ pyreon-mcp` and `Done in …` on
  // STDOUT — the MCP JSON-RPC channel — unless run with `--silent`.
  it('silences yarn 1 (and an unknown yarn), not yarn 2+', () => {
    expect(mcpServerCommand('yarn', '1.22.22').args).toEqual(['--silent', 'run', 'pyreon-mcp'])
    expect(mcpServerCommand('yarn').args).toEqual(['--silent', 'run', 'pyreon-mcp'])
    expect(mcpServerCommand('yarn', '4.5.0').args).toEqual(['run', 'pyreon-mcp'])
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
      ['yarn', 'yarn', ['--silent', 'run', 'pyreon-mcp']],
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
    expect(all).toContain('your app\'s `.ts` / `.js` modules, such as stores')
    expect(all).toContain('typed or not, several per statement')
    expect(all).toContain('a signal inside an object (`const cart = { items: signal([]) }`')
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

  // #5099: a `--compat` project runs its framework's code on Pyreon.
  it('compat: the stance, the compat section, and no rule compat mode makes untrue', () => {
    expect(renderStance()).toBe('It is not React — follow the rules below rather than React habits.')
    for (const compat of ['react', 'preact', 'vue', 'solid'] as const) {
      expect(renderStance(compat)).toContain(`\`@pyreon/${compat}-compat\``)
      const section = renderCompatRules(compat)
      expect(section).toContain('nativeCompat(Component)')
      expect(section).toContain('`{count}` updates, `{count()}` is read once')
      expect(section).not.toContain('do not exist')
      const web = renderWebAppRules(undefined, compat)
      expect(web).not.toContain('(not `className`)')
      expect(web).not.toContain('Hot reload keeps')
      expect(web).toContain('throw notFound()')
    }
    expect(renderCompatRules('react')).toContain('`useState`')
    expect(renderCompatRules('vue')).toContain('`ref`')
    expect(renderCompatRules('react')).toContain('`className` and `htmlFor` work')
    expect(renderCompatRules('solid')).toContain('Write `class` and `for`')
    expect(renderToolsSection('react')).toContain('That code is fine here')
    expect(renderToolsSection('vue')).toBe(renderToolsSection())
  })

  it('leaves out a rule that imports from a package the project does not install', () => {
    expect(renderWebAppRules(new Set(['@pyreon/hooks']))).toContain('@pyreon/hooks')
    expect(renderWebAppRules(new Set())).not.toContain('@pyreon/hooks')
  })

  it('keeps the MCP instructions short: one line per short rule plus framing', () => {
    const text = renderMcpInstructions()
    const shortRules = [...CORE_RULES, ...WEB_APP_RULES].filter((r) => r.short !== undefined).length
    expect(text.split('\n').length).toBe(shortRules + 2)
    // ~4 chars/token: the instructions ride along on every session.
    expect(text.length / 4).toBeLessThan(250)
  })
})
