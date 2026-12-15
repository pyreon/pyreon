/**
 * AI-tool instruction files.
 *
 * The rules themselves come from `@pyreon/ai-guidance` — the one source that
 * `create-multiplatform` and the `@pyreon/mcp` server's instructions also
 * render — so the three can never drift. Each tool's overlay in
 * `templates/_shared/_ai/<tool>/` only frames them: a title and the
 * `{{principles}}` placeholder.
 *
 * - `.mcp.json` is generated per package manager (it used to hardcode `bunx`).
 * - With `agents` selected, `CLAUDE.md` imports `AGENTS.md` (`@AGENTS.md`)
 *   instead of carrying a second copy of the same text.
 */

import { writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import {
  mcpJson,
  type PackageManager,
  renderCoreRules,
  renderToolsSection,
  renderWebAppRules,
  runScript,
} from '@pyreon/ai-guidance'
import { generatePackageJson } from './generators/package-json'
import { copyOverlay } from './template-engine'
import type { ProjectConfig } from './templates'

const SHARED_AI_ROOT = resolve(import.meta.dirname, '..', 'templates', '_shared', '_ai')

/**
 * The package manager the generated files name. The monorepo branch passes
 * `bun` for its web app (its root scripts call `bun run --filter`). Unset is
 * npm: `npx` ships with every Node install, `bunx` only where bun does.
 */
export function effectivePackageManager(config: ProjectConfig): PackageManager {
  return config.packageManager ?? 'npm'
}

/** The dependency names the generated package.json declares (rules that import from a package need it installed). */
function installedPackages(config: ProjectConfig): Set<string> {
  const pkg = JSON.parse(generatePackageJson(config)) as {
    dependencies?: Record<string, string>
    devDependencies?: Record<string, string>
  }

  return new Set([...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})])
}

/** The body every instruction file shares: rules, MCP tools (when `.mcp.json` is scaffolded), commands. */
export function renderPrinciples(config: ProjectConfig): string {
  const pm = effectivePackageManager(config)
  const sections = [renderCoreRules(), renderWebAppRules(installedPackages(config))]
  if (config.aiTools.includes('mcp')) sections.push(renderToolsSection())
  sections.push(`## Commands

- \`${runScript(pm, 'dev')}\` — dev server with hot reload
- \`${runScript(pm, 'build')}\` / \`${runScript(pm, 'preview')}\` — production build, and serving it
- \`${runScript(pm, 'doctor')}\` — project-wide check for React patterns, Pyreon misuse and config problems`)

  return sections.join('\n\n')
}

export async function applyAiTools(config: ProjectConfig): Promise<void> {
  const principles = renderPrinciples(config)
  for (const tool of config.aiTools) {
    if (tool === 'mcp') {
      await writeFile(join(config.targetDir, '.mcp.json'), mcpJson(effectivePackageManager(config), config.packageManagerVersion))
      continue
    }
    if (tool === 'claude' && config.aiTools.includes('agents')) {
      // Claude Code expands `@AGENTS.md` in place: one copy of the rules.
      await writeFile(join(config.targetDir, 'CLAUDE.md'), '# CLAUDE.md\n\n@AGENTS.md\n')
      continue
    }
    await copyOverlay(join(SHARED_AI_ROOT, tool), config.targetDir, { principles })
  }
}
