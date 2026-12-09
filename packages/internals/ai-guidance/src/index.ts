/**
 * @pyreon/ai-guidance — the one source of what an AI assistant is told about
 * Pyreon outside this repository:
 *
 *   - the rules `create-zero` and `create-multiplatform` write into a user's
 *     AGENTS.md / CLAUDE.md / Cursor / Copilot files,
 *   - the `.mcp.json` entry that starts `@pyreon/mcp`, per package manager,
 *   - the `instructions` the MCP server sends at the start of every session.
 *
 * Private and inlined into each consumer's published `lib/` by
 * `vl_rolldown_build` (a devDependency), like `@pyreon/ansi`. No published
 * `.d.ts` may name a type from here.
 */

import { CORE_RULES, GUIDED_TOOLS, type GuidanceRule, WEB_APP_RULES } from './rules'

export { CORE_RULES, GUIDED_TOOLS, type GuidanceRule, WEB_APP_RULES } from './rules'

export type PackageManager = 'bun' | 'npm' | 'pnpm' | 'yarn'

const KNOWN_PMS: ReadonlySet<string> = new Set<PackageManager>(['bun', 'npm', 'pnpm', 'yarn'])

/** A package manager and the version that ran it (`undefined` when unknown). */
export interface PackageManagerAgent {
  name: PackageManager
  version: string | undefined
}

/**
 * The package manager a `create` / `npx` / `dlx` / `bunx` run was invoked
 * through, read from `npm_config_user_agent` (`"yarn/1.22.22 npm/? node/v22…"`),
 * which all four set. The version matters: yarn 1 and yarn 2+ need different
 * MCP commands. Unknown or missing (Deno, the bin run directly) is npm —
 * `npx` ships with every Node install — unless the process itself runs on
 * Bun (`runningOnBun`), which proves bun is there.
 */
export function detectPackageManagerAgent(
  userAgent: string | undefined,
  runningOnBun = false,
): PackageManagerAgent {
  const [name = '', version] = userAgent?.trim().split(/\s+/)[0]?.split('/') ?? []
  if (KNOWN_PMS.has(name)) return { name: name as PackageManager, version: version || undefined }

  return { name: runningOnBun ? 'bun' : 'npm', version: undefined }
}

/** {@link detectPackageManagerAgent}'s name only. */
export function detectPackageManager(userAgent: string | undefined, runningOnBun = false): PackageManager {
  return detectPackageManagerAgent(userAgent, runningOnBun).name
}

/** `<pm> install`. */
export function installCommand(pm: PackageManager): string {
  return `${pm} install`
}

/** `<pm> run <script>` — the form all four package managers accept. */
export function runScript(pm: PackageManager, script: string): string {
  return `${pm} run ${script}`
}

/**
 * How an MCP client starts the project's own `@pyreon/mcp` (a devDependency
 * of the scaffold), with the package manager the user chose. Each form runs
 * the locally installed bin; `bunx` was written for every user before, which
 * fails for anyone without Bun.
 *
 * The server speaks JSON-RPC over STDOUT, so the launcher must print nothing
 * of its own there. Yarn 1 does (`yarn run v1.22.22`, `$ pyreon-mcp`,
 * `Done in …`) unless given `--silent`; yarn 2+ prints nothing and has no such
 * flag on `run`. An unknown yarn version is treated as yarn 1.
 * `tests/mcp-command-stdio.test.ts` spawns every form against a stand-in bin.
 */
export function mcpServerCommand(
  pm: PackageManager,
  version?: string | undefined,
): { command: string; args: string[] } {
  switch (pm) {
    case 'bun':
      return { command: 'bunx', args: ['@pyreon/mcp'] }
    case 'npm':
      return { command: 'npx', args: ['@pyreon/mcp'] }
    case 'pnpm':
      return { command: 'pnpm', args: ['exec', 'pyreon-mcp'] }
    case 'yarn':
      return version === undefined || version.startsWith('1.')
        ? { command: 'yarn', args: ['--silent', 'run', 'pyreon-mcp'] }
        : { command: 'yarn', args: ['run', 'pyreon-mcp'] }
  }
}

/**
 * The `.mcp.json` file body, in the shape the scaffold's formatter writes
 * (short arrays on one line), so a project's first `format` leaves it alone.
 */
export function mcpJson(pm: PackageManager, version?: string | undefined): string {
  const { command, args } = mcpServerCommand(pm, version)
  return `{
  "mcpServers": {
    "pyreon": {
      "command": ${JSON.stringify(command)},
      "args": [${args.map((a) => JSON.stringify(a)).join(', ')}]
    }
  }
}
`
}

function commentOut(code: string): string {
  return code
    .split('\n')
    .map((line) => `// ✗ ${line}`)
    .join('\n')
}

/** One rule as a markdown list item, with its example (and the changed line of the mistake, commented out) in a fence. */
export function renderRule(rule: GuidanceRule, index: number): string {
  const head = `${index + 1}. ${rule.text}`
  if (rule.example === undefined) return head
  const body = rule.wrong ? `${commentOut(rule.wrong.shown)}\n${rule.example}` : rule.example
  const indented = ['```tsx', ...body.split('\n'), '```']
    .map((line) => (line.length > 0 ? `   ${line}` : ''))
    .join('\n')

  return `${head}\n\n${indented}`
}

function renderRules(rules: readonly GuidanceRule[], installed?: ReadonlySet<string>): string {
  return rules
    .filter((r) => r.requires === undefined || installed === undefined || installed.has(r.requires))
    .map(renderRule)
    .join('\n\n')
}

/** The framework rules every Pyreon project shares, as a markdown section. */
export function renderCoreRules(): string {
  return `## Pyreon is not React

${renderRules(CORE_RULES)}`
}

/**
 * The Pyreon Zero web-app rules (routing, loaders, SSR, HMR), as a markdown
 * section. `installed` is the project's dependency names: a rule that imports
 * from a package the project does not install is left out. Omit it to render
 * every rule.
 */
export function renderWebAppRules(installed?: ReadonlySet<string>): string {
  return `## Routes and data

- \`src/routes/index.tsx\` → \`/\`, \`about.tsx\` → \`/about\`, \`[id].tsx\` → \`/:id\`, \`_layout.tsx\` wraps its folder, \`(group)/\` adds no URL segment, \`_404.tsx\` is the not-found page.
- A route file exports \`default\` (the component) and optionally \`loader\`, \`guard\`, \`middleware\`, \`meta\` and \`renderMode\`.

${renderRules(WEB_APP_RULES, installed)}`
}

/** How to use the MCP server, as a markdown section. */
export function renderToolsSection(): string {
  const tools = GUIDED_TOOLS.map((t) => `- \`${t.name}\` — ${t.use}.`).join('\n')
  return `## Check your work with the Pyreon MCP server

\`.mcp.json\` starts \`@pyreon/mcp\`. Use its tools instead of guessing:

${tools}`
}

/**
 * The MCP server's `instructions`: sent to the client at the start of every
 * session, so it carries only the rules with a `short` form plus which tool to
 * reach for first.
 */
export function renderMcpInstructions(): string {
  const rules = [...CORE_RULES, ...WEB_APP_RULES]
    .flatMap((r) => (r.short === undefined ? [] : [`- ${r.short}`]))
    .join('\n')

  return `Pyreon is a signal-based UI framework, not React. Components run once: the body is setup, and only signal reads inside JSX, computed(), effect() or an accessor () => … are live.
${rules}
Call validate on any Pyreon code you write or edit before finishing, get_api before using an @pyreon/* API you are unsure of, diagnose for a runtime error, and mcp_overview to see every tool.`
}
