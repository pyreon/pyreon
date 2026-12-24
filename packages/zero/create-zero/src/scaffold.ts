/**
 * Scaffolder entry point. All file content lives in `templates/` as REAL
 * files (overlay copies + `{{var}}` substitution). The two genuinely-
 * computed files — `package.json` and `vite.config.ts` — are built by
 * generators in `src/generators/` and written last.
 *
 * Flow (flat templates):
 *   1. Copy the picked template's base files (`templates/<template>/`).
 *   2. Copy `templates/_shared/` base (`gitignore` → `.gitignore`, `env.d.ts`,
 *      `src/entry-server.ts` with `{{ssrMode}}` substitution). Underscore-
 *      prefixed sub-dirs are skipped — they're per-selection overlays.
 *   3. Apply feature overlays (`templates/_features/<feature>/`). Each
 *      feature can have a `_<template>/` sub-overlay applied only when
 *      that template is chosen (e.g. `store/_app/` ships an
 *      app-template-shaped layout that doesn't overwrite dashboard's).
 *   4. Apply adapter overlay (`templates/_shared/_adapters/<adapter>/`).
 *   5. Apply integration overlays (`templates/_shared/_integrations/<int>/`).
 *   6. Apply AI tooling overlays (`templates/_shared/_ai/<tool>/`).
 *   7. Apply lint overlay (`templates/_shared/_lint/`) and write the
 *      generated `.oxlintrc.json` when enabled.
 *   8. Generate `package.json` and `vite.config.ts` (runtime — computed).
 *
 * Monorepo branch (template === 'monorepo'):
 *   - Recursively runs the flat pipeline against `<targetDir>/apps/web/`
 *     using the `app` template shape.
 *   - Copies the `templates/monorepo/` overlay (root tsconfig, README,
 *     .gitignore, packages/ui/ + packages/types/) with `{{name}}` and
 *     `{{pyreonVersion}}` substitution.
 *   - Writes a root `package.json` with Bun workspaces + proxy scripts.
 *   - Overwrites the web app's package.json with workspace deps for the
 *     two shared packages.
 */

import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { adapterFor } from './adapters'
import { applyAiTools, effectivePackageManager } from './ai-tools'
import { generateOxlintConfig } from './generators/oxlint-config'
import { COMPAT_PKG, generatePackageJson } from './generators/package-json'
import { generateViteConfig } from './generators/vite-config'
import { applyIntegrations } from './integrations'
import { OWN_VERSION } from './own-version'
import { copyOverlay } from './template-engine'
import { type ProjectConfig, templateDir } from './templates'

const TEMPLATES_ROOT = resolve(import.meta.dirname, '..', 'templates')
const SHARED_ROOT = resolve(TEMPLATES_ROOT, '_shared')
const FEATURES_ROOT = resolve(TEMPLATES_ROOT, '_features')
const MONOREPO_ROOT = resolve(TEMPLATES_ROOT, 'monorepo')

// SSR mode passed to `createServer({ config: { ssr: { mode: '...' } } })`.
// Note: the user-facing render-mode field has 4 values (`ssr-stream`,
// `ssr-string`, `ssg`, `spa`); SSR's mode field accepts only `stream` and
// `string`. SSG + SPA both use `string` at the server level (SSG renders
// once at build time, SPA never SSRs but `string` is the harmless default).
const SSR_MODE_MAP: Record<ProjectConfig['renderMode'], string> = {
  'ssr-stream': 'stream',
  'ssr-string': 'string',
  ssg: 'string',
  spa: 'string',
  // ISR caches complete HTML documents — the SWR handler wraps the
  // buffered string renderer (a stream can't be cached-then-replayed).
  isr: 'string',
}

export async function scaffold(config: ProjectConfig): Promise<void> {
  if (config.template === 'monorepo') {
    await scaffoldMonorepo(config)
    return
  }
  await scaffoldFlat(config)
}

/** On the list of posts, and only with the feature that brings the page it leads to. */
const NEW_POST_LINK = `
        <Link
          href="/posts/new"
          class="btn"
          style="margin-top: var(--space-md);"
        >
          + New Post
        </Link>`

async function scaffoldFlat(config: ProjectConfig): Promise<void> {
  const projectName = basename(config.name)
  const sharedVars = {
    name: projectName,
    ssrMode: SSR_MODE_MAP[config.renderMode],
  }

  // 1. Template base. Per-template files can reference `{{name}}` (README
  //    titles, etc.) — substitution is a no-op when the placeholder is
  //    absent so existing template files are unaffected.
  //    `{{install}}` / `{{run}}` name the package manager the project was
  //    created with, so a README never tells a pnpm user to run bun.
  const pm = effectivePackageManager(config)
  await copyOverlay(templateDir(config.template), config.targetDir, {
    name: projectName,
    install: `${pm} install`,
    run: `${pm} run`,
    newPostLink: config.features.includes('feature') ? NEW_POST_LINK : '',
  })

  // 2. Shared base files (gitignore, env.d.ts, entry-server.ts).
  await copyOverlay(SHARED_ROOT, config.targetDir, sharedVars, { skipUnderscoreDirs: true })

  // 3. Per-feature overlays. Each overlay's files OVERWRITE base files
  //    on conflict (e.g. store's _layout.tsx overwrites the no-store base).
  //    Underscore-prefixed sub-dirs (`_<template>/`) are skipped from the
  //    main copy; they're applied below ONLY when their name matches the
  //    chosen template. This lets one feature have template-conditional
  //    shape — e.g. store's app-template-shaped layout in `store/_app/`
  //    doesn't overwrite the dashboard's marketing layout.
  for (const feature of config.features) {
    const featureDir = join(FEATURES_ROOT, feature)
    await copyOverlay(featureDir, config.targetDir, {}, { skipUnderscoreDirs: true })
    const templateOverlay = join(featureDir, `_${config.template}`)
    if (existsSync(templateOverlay)) {
      await copyOverlay(templateOverlay, config.targetDir)
    }
  }

  // 3b. Compat overlay (`templates/_shared/_compat/<template>/`). A compat
  //     project's JSX goes to the compat runtime, not the Pyreon compiler, so
  //     a template file written in Plain Mode (a compile-time dialect) would
  //     throw at runtime there; the overlay swaps in a signals version.
  if (config.compat !== 'none') {
    const compatOverlay = join(SHARED_ROOT, '_compat', config.template)
    if (existsSync(compatOverlay)) await copyOverlay(compatOverlay, config.targetDir)
    // Vite sends `import … from 'react'` to the compat layer, but TypeScript does not read the Vite config.
    await copyOverlay(join(SHARED_ROOT, '_compat-types', config.compat), config.targetDir)
    await typeJsxAs(COMPAT_PKG[config.compat], config.targetDir)
  }

  // 4. Adapter overlay.
  await adapterFor(config.adapter).apply(config)

  // 5. Integration overlays (Supabase, email).
  await applyIntegrations(config)

  // 6. AI tooling overlays.
  await applyAiTools(config)

  // 7. Lint config opt-in.
  if (config.lint) {
    await copyOverlay(join(SHARED_ROOT, '_lint'), config.targetDir)
    await writeFile(join(config.targetDir, '.oxlintrc.json'), generateOxlintConfig())
  }

  // 8. Generated files (deps + plugins are computed).
  await writeFile(join(config.targetDir, 'package.json'), generatePackageJson(config))
  await writeFile(join(config.targetDir, 'vite.config.ts'), generateViteConfig(config))
}

/** JSX in a compat project has the types of the layer: with core's, React's own props do not fit on a `<button>`. */
async function typeJsxAs(layer: string, targetDir: string): Promise<void> {
  const file = join(targetDir, 'tsconfig.json')
  const source = await readFile(file, 'utf8')
  const changed = source.replace('"jsxImportSource": "@pyreon/core"', `"jsxImportSource": "${layer}"`)

  if (changed === source) throw new Error(`[Pyreon] ${file} has no "jsxImportSource": "@pyreon/core" to change to ${layer}.`)

  await writeFile(file, changed)
}

async function scaffoldMonorepo(config: ProjectConfig): Promise<void> {
  const projectName = basename(config.name)

  // 1. Scaffold the web app FIRST — runs the entire flat pipeline against
  //    `<targetDir>/apps/web/`. Uses the `app` template shape for the inner
  //    project. The user's feature/adapter/integration/AI/lint choices all
  //    apply to the web app.
  const webTargetDir = join(config.targetDir, 'apps', 'web')
  const webConfig: ProjectConfig = {
    ...config,
    template: 'app',
    targetDir: webTargetDir,
    // The monorepo's root scripts call `bun run --filter`, so the AI files
    // (`.mcp.json`, the commands) name bun whichever tool created it.
    packageManager: 'bun',
    // Written at the repository root below, not into `apps/web/`.
    aiTools: [],
  }
  await scaffoldFlat(webConfig)

  // 2. Rewrite the web app's package.json — name becomes "web" and
  //    workspace deps for the shared packages are added.
  await writeFile(
    join(webTargetDir, 'package.json'),
    generatePackageJson(webConfig, 'monorepo-web'),
  )

  // 3. Root-level monorepo files (README, tsconfig, .gitignore, ui/, types/).
  //    `{{name}}` becomes the project name (used as the scope for shared
  //    packages); `{{pyreonVersion}}` is the runtime monorepo version.
  await copyOverlay(MONOREPO_ROOT, config.targetDir, {
    name: projectName,
    pyreonVersion: OWN_VERSION,
  })

  // 4. Root package.json — workspace declaration + proxy scripts (and
  //    `@pyreon/mcp`, which the root `.mcp.json` runs).
  await writeFile(
    join(config.targetDir, 'package.json'),
    generatePackageJson(config, 'monorepo-root'),
  )

  // 5. AI instruction files and `.mcp.json` at the repository ROOT, where an
  //    assistant starts (Claude Code reads `CLAUDE.md` / `.mcp.json` from its
  //    start directory, Codex the root `AGENTS.md`, editors their workspace
  //    rule folders). The rules are the web app's, with a section saying
  //    which paths they mean.
  await applyAiTools(
    { ...webConfig, aiTools: config.aiTools, targetDir: config.targetDir },
    { webDir: 'apps/web', scope: projectName },
  )
}
