/**
 * The workbench as a `@pyreon/zero` app — shared by `atlas dev` and `atlas build`.
 *
 * The workbench ships as a small zero app inside this package (`app/`):
 * `index.html`, a client entry, and file routes (`/` and `/:component`)
 * under one `_layout` that renders `<Workbench>`. Both commands run that
 * app with the same plugin chain — `@pyreon/vite-plugin`, `zero()`, and
 * `atlasDevPlugin` (the derived catalog, the RPC channel, the `<head>`
 * lines) — so the dev server and the deployed site are one app, not a dev
 * server and a separately generated static entry that could drift apart.
 *
 * ── Why the Vite root is the APP, not the project ─────────────────────────
 *
 * zero reads its routes from `<root>/src/routes`. Rooting at the project would
 * route the project's OWN `src/routes`. Project files are imported by absolute
 * path (the generated catalog), and the project directory is added to
 * `server.fs.allow`, so nothing the workbench loads depends on the root being
 * the project. The project still owns the env files (`envDir`) and the
 * dependency cache (`cacheDir`).
 *
 * ── Why the mode is declared, never inferred ──────────────────────────────
 *
 * `mode: 'ssg'` with every route declared `renderMode = 'spa'` (in
 * `app/src/routes/_layout.tsx`) is explicit, whatever a route file exports:
 * the build writes the client shell at every path it is given (one per
 * component) and never server-renders the workbench, which mounts arbitrary
 * project components that need a browser.
 */
import { existsSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isPackageMissing } from '@pyreon/ansi/missing-package'

/**
 * The bundled zero app's directory, resolved from THIS module rather than cwd.
 *
 * The scanned project does not depend on Atlas (it is a tool pointed AT a
 * library), so neither a bare specifier nor a cwd-relative path finds it.
 * Climbing covers both layouts: `src/dev/zero-app.ts` running from source and
 * `lib/<entry>.js` or `lib/_chunks/<hash>.js` in an install.
 *
 * REALPATH'd: Vite resolves the entry to a real path while `root` is whatever
 * it was given, and the html plugin names the emitted page by relativizing one
 * against the other — a symlinked root (`/tmp` on macOS) escapes upward and
 * the build refuses it.
 */
export function appDir(): string {
  let dir = dirname(fileURLToPath(import.meta.url))
  for (let i = 0; i < 6; i += 1) {
    const candidate = join(dir, 'app')
    if (existsSync(join(candidate, 'index.html')) && existsSync(join(candidate, 'src', 'routes'))) {
      return realpathSync(candidate)
    }
    dir = dirname(dir)
  }
  throw new Error(
    '[Pyreon] atlas: could not locate the workbench app (`app/`) next to the @pyreon/atlas install. ' +
      'Reinstall @pyreon/atlas; the package ships it.',
  )
}

/**
 * The error for a part of the workbench stack that did not load.
 *
 * A part that is not installed is said in words: "Cannot find package 'vite'"
 * does not tell a library author why a workbench needed one, nor what to do.
 * Every other failure is the part's own error, and that is the one to read.
 */
export function stackError(error: unknown, command: 'dev' | 'build', name: string): unknown {
  if (!isPackageMissing(error, name)) return error

  return new Error(
    `[Pyreon] atlas ${command} needs ${name === 'vite' ? 'Vite' : name}, which is not installed in this project.\n` +
      '  Install the workbench stack as dev dependencies (with Bun here; npm, pnpm and yarn work too):\n\n' +
      '    bun add -D vite @pyreon/vite-plugin @pyreon/zero\n\n' +
      '  `atlas scan` needs none of them and keeps working without them.',
    { cause: error },
  )
}

type PluginFactory = (options?: unknown) => unknown

/** The two plugin factories every workbench run needs. */
export interface ZeroStack {
  pyreon: PluginFactory
  zero: PluginFactory
}

/**
 * Import `@pyreon/vite-plugin` and `@pyreon/zero` DYNAMICALLY.
 *
 * Both are optional peers: `atlas scan` must run in a project that has no
 * bundler, and a top-level import would drag a dev server into that path —
 * and into anything that imports the CLI at all.
 *
 * Each try covers ONLY its import, so a factory that is missing is reported as
 * such, not as a missing install.
 */
export async function loadZeroStack(command: 'dev' | 'build'): Promise<ZeroStack> {
  let pyreonMod: { default?: PluginFactory }
  try {
    pyreonMod = (await import('@pyreon/vite-plugin')) as unknown as typeof pyreonMod
  } catch (error) {
    throw stackError(error, command, '@pyreon/vite-plugin')
  }
  let zeroMod: { default?: PluginFactory }
  try {
    zeroMod = (await import('@pyreon/zero/server')) as unknown as typeof zeroMod
  } catch (error) {
    throw stackError(error, command, '@pyreon/zero')
  }
  const pyreon = pyreonMod.default
  if (typeof pyreon !== 'function') {
    throw new Error(`[Pyreon] atlas ${command}: @pyreon/vite-plugin did not export a plugin factory`)
  }
  const zero = zeroMod.default
  if (typeof zero !== 'function') {
    throw new Error(`[Pyreon] atlas ${command}: @pyreon/zero/server did not export a plugin factory`)
  }

  return { pyreon, zero }
}

/**
 * The plugin options both commands pass. `compat` is the project's own: its
 * components run on that layer, and the workbench, a part of Atlas, does not.
 *
 * `devErrorPrinter: false` — that feature injects a virtual module importing
 * `@pyreon/compiler/diagnose` into the served app. It is aimed at a user's OWN
 * app; the workbench surfaces component errors in its own canvas, and the
 * resulting Vite overlay would cover the whole workbench.
 *
 * `projectContext: false` — the dev server writes `<root>/.pyreon/context.json`,
 * and the root here is the workbench app inside the Atlas install: the map
 * would describe Atlas, land in `node_modules`, and ship with the package.
 */
export function pyreonOptions({ compat }: { compat?: string }): Record<string, unknown> {
  return { devErrorPrinter: false, projectContext: false, ...(compat ? { compat } : {}) }
}

/**
 * The Vite options that are ROOT-RELATIVE by default and belong to the
 * PROJECT, not to the workbench app that is the root (see the module comment).
 *
 * - `envDir`: the project's `.env*` files.
 * - `publicDir`: the project's `public/` — a component referencing
 *   `/logo.svg` must find it in `atlas dev` and in the built site.
 * - `cacheDir`: Atlas's own dependency cache inside the PROJECT. Sharing the
 *   project's `node_modules/.vite` made the workbench and the project's own
 *   dev server invalidate each other on every start; the default
 *   (`<root>/node_modules/.vite`) would sit inside the Atlas install. zero
 *   also writes its temporary build entries here, so a build never writes
 *   into the (possibly read-only) installed package.
 *
 * The PostCSS config search (`css.postcss`) and everything the project's own
 * `vite.config.*` contributes (plugins, `resolve`, `css`, `define`,
 * `envPrefix`) come from `./project-vite`. Not root-relative, so not here:
 * `json`, `assetsInclude`, the per-file tsconfig lookup.
 */
export function projectDirs(projectRoot: string): Record<string, unknown> {
  return {
    envDir: projectRoot,
    publicDir: join(projectRoot, 'public'),
    cacheDir: join(projectRoot, 'node_modules', '.cache', 'atlas-vite'),
  }
}

/**
 * zero's options. `base` and `port` go to zero as well as to Vite: zero's own
 * `config` hook returns `base` (default `/`) and `server.port` (default 3000),
 * which win over the inline Vite config, and its router reads the same base.
 */
export function zeroOptions(options: {
  base?: string | undefined
  port?: number | undefined
  paths?: readonly string[]
}): Record<string, unknown> {
  return {
    mode: 'ssg',
    // `?embed` is made for an iframe on another site (a product page, a team's docs).
    security: { frame: false },
    ...(options.base !== undefined ? { base: options.base } : {}),
    ...(options.port !== undefined ? { port: options.port } : {}),
    ...(options.paths !== undefined ? { ssg: { paths: [...options.paths] } } : {}),
  }
}
