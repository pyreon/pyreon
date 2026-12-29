/**
 * `loom build` — the observatory as a STANDALONE STATIC SITE.
 *
 * `loom dev` serves the observatory over a Vite dev server; this prerenders it
 * to plain files you can drop on any static host, or open from disk. It is a
 * @pyreon/zero app (`app/` in this package) built in SSG mode, so each of the
 * five views becomes its own prerendered page at its own URL — which is the
 * point. Until now the view was a signal, so there was no way to send someone
 * a link to the cycles view.
 *
 * ── Three constraints this had to be built around ─────────────────────────
 *
 * 1. PATHS ARE REALPATH-NORMALIZED. Vite resolves the entry id to a real path
 *    while `root` is whatever you passed, and `vite:build-html` then derives
 *    the emitted file's name by relativizing one against the other. Hand it a
 *    symlinked root (on macOS `/tmp` IS a symlink to `/private/tmp`) and that
 *    relative path escapes upward — `../../../../../../…` — which rolldown
 *    rejects outright. Both root and outDir go through `realpathSync`.
 *
 * 2. THE MODE IS DECLARED, NEVER INFERRED. zero's `mode: 'auto'` resolves the
 *    routes directory at plugin-factory time from `process.cwd()`. This app
 *    lives inside the installed package while cwd is the user's own repo, so
 *    inference would scan THEIR `src/routes`. `mode: 'ssg'` is explicit.
 *
 * 3. THE REPORT IS A VIRTUAL MODULE, not a loader. Every view renders from the
 *    same scan, so five per-route loaders would re-derive identical data five
 *    times — and could disagree if the workspace changed mid-build. One blob,
 *    baked in, so the site needs no backend: any static host serves it. (It
 *    still needs HTTP: from `file://` the browser blocks module scripts.)
 */
import { existsSync, realpathSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isPackageMissing } from '@pyreon/ansi/missing-package'
import type { LoomReport } from '../core/types'

const REPORT_ID = 'virtual:loom/report'
const RESOLVED_REPORT_ID = `\0${REPORT_ID}`

export const NO_BUILD_DEPS =
  '[Pyreon] loom build needs Vite and the zero stack, which are not installed in this project.\n' +
  '  Install them as dev dependencies (with Bun here; npm, pnpm and yarn work too):\n\n' +
  '    bun add -D vite @pyreon/vite-plugin @pyreon/zero\n\n' +
  '  `loom scan` does not need any of them and keeps working without them.'

/**
 * The bundled zero app's directory, resolved from THIS module rather than cwd
 * — the same climb `loom dev` uses for the UI module, and for the same reason:
 * the scanned project does not depend on loom, so a bare specifier resolves
 * nowhere.
 */
export function appDir(): string {
  let dir = dirname(fileURLToPath(import.meta.url))
  for (let i = 0; i < 6; i += 1) {
    const candidate = join(dir, 'app')
    if (existsSync(join(candidate, 'index.html'))) return realpathSync(candidate)
    dir = dirname(dir)
  }
  throw new Error('[Pyreon] loom build: could not locate the observatory app next to the loom install')
}

export interface BuildOptions {
  report: LoomReport
  /** Where to emit the site. Realpath-normalized before Vite sees it. */
  outDir: string
  brand?: string
  base?: string
}

/** Build the static site. Returns the absolute output directory. */
export async function buildStaticSite(options: BuildOptions): Promise<string> {
  const root = appDir()
  // `resolve` first so a relative --out is anchored to cwd, then realpath the
  // EXISTING ancestor — the leaf may not exist yet, and realpath throws on
  // missing paths.
  const outAbs = resolve(options.outDir)
  const outDir = join(realpathSync(dirname(outAbs)), basenameOf(outAbs))

  let build: (config: Record<string, unknown>) => Promise<unknown>
  let pyreon: (o?: unknown) => unknown
  let zero: (o?: unknown) => unknown
  try {
    build = ((await import('vite')) as unknown as { build: typeof build }).build
    const p = (await import('@pyreon/vite-plugin')) as unknown as { default?: typeof pyreon }
    const z = (await import('@pyreon/zero/server')) as unknown as { default?: typeof zero }
    if (typeof p.default !== 'function' || typeof z.default !== 'function') {
      throw new Error('[Pyreon] loom build: @pyreon/vite-plugin or @pyreon/zero/server did not export a plugin factory')
    }
    pyreon = p.default
    zero = z.default
  } catch (error) {
    throw isPackageMissing(error, 'vite', '@pyreon/vite-plugin', '@pyreon/zero') ? new Error(NO_BUILD_DEPS, { cause: error }) : error
  }

  const reportJson = JSON.stringify(options.report)
  const brand = options.brand ?? 'loom'

  // `vite build` sets NODE_ENV=production only when it is UNSET (`||=`), so any
  // stray value in the caller's environment — `development` in a dev shell,
  // `test` under any test runner — silently yields a NON-production site:
  // Vite derives `isProduction` from NODE_ENV (NOT from `mode`, which is why
  // passing `mode: 'production'` does not help), so every
  // `process.env.NODE_ENV !== 'production'` branch in Pyreon survives into the
  // emitted bundle. Measured on this build: 3894 MB peak and dev-only
  // lifecycle warnings shipped to users, against 952 MB and none.
  //
  // Vite's `||=` is correct for a general-purpose command, where a user may
  // set `NODE_ENV=staging` to steer their own config. Nothing here can: the
  // build runs `configFile: false`, so no user config is loaded and nothing
  // legitimate reads the value. `loom build` emits a deployable site and has
  // no dev variant, so the value is forced — and restored, because this is a
  // library function and mutating a caller's environment is not ours to keep.
  const prevNodeEnv = process.env.NODE_ENV
  process.env.NODE_ENV = 'production'
  try {
    await build({
      root,
      configFile: false,
      logLevel: 'warn',
      ...(options.base ? { base: options.base } : {}),
      plugins: [
        // zero's SSG cannot reuse this plugin INSTANCE in its nested SSR build
        // (a second `configResolved` would rewrite captured output paths), so
        // it constructs a fresh one and carries the transform options across —
        // `compat` / `ssrTemplate` / `islands` / `jsxAutoImport` / the
        // validator options. It deliberately withholds the ones that would
        // mis-steer a nested build (`ssr.entry` would replace the synthetic
        // entry). See `@pyreon/zero`'s `inner-pyreon-options.ts` for the split.
        pyreon({ devErrorPrinter: false }),
        // No `base` here: zero follows Vite's resolved base (the inline
        // `base` above) for its preloads, links and server config (#4269).
        // It used to be passed twice, because zero's `config()` returned its
        // default `/` over the inline value (#4391).
        zero({ mode: 'ssg' }),
        {
          name: 'loom:report',
          resolveId(id: string) {
            return id === REPORT_ID ? RESOLVED_REPORT_ID : undefined
          },
          load(id: string) {
            if (id !== RESOLVED_REPORT_ID) return undefined
            return `export default ${reportJson}\nexport const brand = ${JSON.stringify(brand)}\n`
          },
        },
      ],
      build: { outDir, emptyOutDir: true },
    })
    // zero leaves two build-internal files for deploy adapters: Vite's
    // `.vite/` manifest directory and `_pyreon-ssg-paths.json`. A static site
    // has no adapter, so neither belongs in what the user deploys.
    rmSync(join(outDir, '.vite'), { recursive: true, force: true })
    rmSync(join(outDir, '_pyreon-ssg-paths.json'), { force: true })
  } finally {
    // Restore, including the "was unset" case — leaving NODE_ENV=production
    // behind would change how the CALLER's later code behaves.
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = prevNodeEnv
  }

  return outDir
}

function basenameOf(p: string): string {
  const parts = p.split('/')
  return parts[parts.length - 1] ?? ''
}
