/**
 * The package manager the scaffolder was invoked through, read from
 * `npm_config_user_agent`, which npm, pnpm, yarn and bun all set for a
 * `create` / `npx` / `dlx` / `bunx` run (`"pnpm/9.12.0 npm/? node/v22.11.0 darwin arm64"`).
 *
 * The next-steps note used to print `bun install` / `bun run dev` even for
 * `npm create @pyreon/zero`, telling an npm user to install a tool they had
 * not chosen. An unknown or missing agent (Deno, the bin run directly) is
 * npm — `npx` ships with Node — unless this process runs on Bun.
 */

import { detectPackageManagerAgent, installCommand, runScript } from '@pyreon/ai-guidance'

export type PackageManager = 'bun' | 'npm' | 'pnpm' | 'yarn'

/** Shared with `create-multiplatform` through `@pyreon/ai-guidance`. */
export function detectPackageManager(userAgent: string | undefined): PackageManager {
  return detectAgent(userAgent).name
}

/** The package manager and its version; the version picks yarn 1's `--silent` MCP command. */
export function detectAgent(userAgent: string | undefined): { name: PackageManager; version: string | undefined } {
  return detectPackageManagerAgent(userAgent, process.versions.bun !== undefined)
}

/**
 * The commands that take a freshly scaffolded project to a running dev server.
 * The monorepo template's root scripts call `bun run --filter`, so it needs bun
 * whichever tool created it.
 */
export function nextSteps(dir: string, pm: PackageManager, template: string): string[] {
  const tool: PackageManager = template === 'monorepo' ? 'bun' : pm

  // The same helpers create-multiplatform and the AI instruction files use.
  return [`cd ${dir}`, installCommand(tool), runScript(tool, 'dev')]
}
