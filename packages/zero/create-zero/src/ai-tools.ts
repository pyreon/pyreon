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
  type CompatMode,
  mcpJson,
  type PackageManager,
  renderCompatRules,
  renderCoreRules,
  renderStance,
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

/** What `doctor` is for: in a compat project the React-style code it reports is the code compat mode runs. */
function doctorUse(compat: CompatMode | undefined): string {
  return compat === undefined
    ? 'project-wide check for React patterns, Pyreon misuse and config problems'
    : 'project-wide check for Pyreon misuse and config problems (the framework-style code it also reports is what compat mode runs)'
}

/** The compat framework of a `--compat` project, or undefined for a Pyreon one. */
function compatMode(config: ProjectConfig): CompatMode | undefined {
  return config.compat === 'none' ? undefined : config.compat
}

/**
 * The body every instruction file shares: rules, MCP tools (when `.mcp.json`
 * is scaffolded), commands. A `--compat` project gets its framework's section
 * instead of "Pyreon is not React" (its hooks exist there), and no rule that
 * compat mode makes untrue (`className`, the hot-reload promise).
 */
export function renderPrinciples(config: ProjectConfig, layout?: MonorepoLayout): string {
  const pm = effectivePackageManager(config)
  const compat = compatMode(config)
  const sections = [
    ...(layout === undefined ? [] : [renderMonorepoSection(layout)]),
    compat === undefined ? renderCoreRules() : renderCompatRules(compat),
    renderWebAppRules(installedPackages(config), compat),
  ]
  if (config.aiTools.includes('mcp')) sections.push(renderToolsSection(compat))
  sections.push(`## Commands

- \`${runScript(pm, 'dev')}\` — dev server with hot reload
- \`${runScript(pm, 'build')}\` / \`${runScript(pm, 'preview')}\` — production build, and serving it
- \`${runScript(pm, 'doctor')}\` — ${doctorUse(compat)}`)

  return sections.join('\n\n')
}

/** Where the web app and the shared packages sit in a `monorepo` scaffold. */
export interface MonorepoLayout {
  /** The web app, relative to the repository root (`apps/web`). */
  readonly webDir: string
  /** The project name: the shared packages are `@<scope>/ui` and `@<scope>/types`. */
  readonly scope: string
}

/** The opening section of a monorepo's root instruction files: which paths the rules mean. */
function renderMonorepoSection(layout: MonorepoLayout): string {
  return `## This repository

- The web app is \`${layout.webDir}/\`: a Pyreon Zero app. Paths in the rules below (\`src/routes/…\`) are relative to it.
- Shared code lives in \`packages/ui\` (\`@${layout.scope}/ui\`) and \`packages/types\` (\`@${layout.scope}/types\`); the web app depends on both.
- Run the commands below from the repository root: they forward to the web app.`
}

/**
 * Writes the AI instruction files and `.mcp.json` into `config.targetDir`.
 * A monorepo passes its ROOT as the target and its `layout`: assistants read
 * these files from the directory they start in, which is the repository root.
 */
export async function applyAiTools(config: ProjectConfig, layout?: MonorepoLayout): Promise<void> {
  const principles = renderPrinciples(config, layout)
  const stance = renderStance(compatMode(config))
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
    await copyOverlay(join(SHARED_AI_ROOT, tool), config.targetDir, { principles, stance })
  }
}
