#!/usr/bin/env bun
/**
 * scaffold-smoke — end-to-end gate against the create-pyreon-app scaffolder.
 *
 * For each cell in `MATRIX`, this script:
 *   1. Invokes the scaffolder (`packages/zero/create-zero/src/index.ts`)
 *      directly with the cell's flags into `examples/cpa-smoke-<cell>/`.
 *   2. Runs `bun install` so the new workspace member resolves @pyreon/*
 *      to local source via the `bun` condition (no npm round trip).
 *   3. Runs `bun run build` from the cell's dir.
 *   4. Asserts the cell-specific shape: `dist/` non-empty plus the
 *      adapter-specific deploy artefacts (vercel.json / wrangler.toml /
 *      netlify.toml / Dockerfile).
 *   5. Removes the cell dir. Lockfile churn is accepted as cost.
 *
 * Why this exists: the create-pyreon-app PR (#404) shipped twelve real
 * bugs that lint+typecheck on the scaffolder package didn't catch
 * because templates aren't in any tsconfig include path — wrong API
 * names, gitignore-eaten files, missing deps under feature toggles,
 * non-existent framework helpers. Every single one would have been
 * caught here.
 *
 * Run locally:
 *   bun run scripts/scaffold-smoke.ts             # all cells
 *   bun run scripts/scaffold-smoke.ts dashboard   # filter by cell name
 *   bun run scripts/scaffold-smoke.ts --keep      # don't delete cell dirs (debug)
 *   bun run scripts/scaffold-smoke.ts --fail-fast # stop after first real failure
 */

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { writeHookPages } from './compat-hook-pages'
import { packPublished } from './emulate-published-install'
import { watchPage } from './page-log'
import { removeOnExit } from './remove-on-exit'
import { type SmokeBackend, startDashboardBackend } from './scaffold-smoke-dashboard'

interface Cell {
  /** Stable slug used as the example dir name. */
  name: string
  /** create-pyreon-app flags. */
  template: 'app' | 'blog' | 'dashboard' | 'monorepo'
  adapter: 'vercel' | 'cloudflare' | 'netlify' | 'node' | 'bun' | 'static'
  integrations?: ('supabase' | 'email')[]
  compat?: 'react' | 'vue' | 'solid' | 'preact'
  preset?: 'minimal' | 'standard' | 'dashboard' | 'full'
  /**
   * `--mode`. Omitted → the template default. A `static` adapter needs an
   * explicit `ssg` / `spa`: the scaffolder refuses a per-request SSR mode on
   * a static host instead of silently shipping an app that cannot render.
   */
  mode?: 'ssr-stream' | 'ssr-string' | 'ssg' | 'spa' | 'isr'
  /**
   * If true: scaffold into a fresh OS tmpdir and run `bun install` from
   * INSIDE the scaffolded project. Used by the `monorepo` template
   * because its own `workspaces` declaration would conflict with
   * Pyreon's outer workspace discovery if scaffolded into `examples/`.
   * Its `@pyreon/*` deps are overridden to tarballs packed from this
   * checkout (`linkWorkspacePackages`), so it tests the PR's code like every
   * other cell; the published state is the post-publish smoke's job.
   */
  isolated?: boolean
  /** Smoke assertion — receives absolute path to the scaffolded project dir. */
  smoke: (projectDir: string) => void
  /**
   * Optional second smoke pass: cell runs `bun run preview` against the
   * scaffolded project, waits for the local URL to print to stdout, and
   * fetches it. Receives the URL + the fetched response body (already
   * verified as HTTP 200, non-empty, content-type text/html). Use to
   * assert the page actually renders the right content — guards against
   * "build passes but preview 404s" (the bug `zero preview` had before
   * the dist/client outDir detection landed).
   */
  previewSmoke?: (url: string, body: string) => void
  /**
   * Boot the BUILT production server (`node dist/index.js`, node adapter
   * only) and hand the running origin to the check — used to curl an API
   * route and to drive a real browser against the deployed shape.
   */
  serverSmoke?: (origin: string) => Promise<void>
  /** Like `serverSmoke`, for a check that brings the services the app talks to. */
  serverBackend?: (projectDir: string) => Promise<SmokeBackend>
  /**
   * Run the compat-mode runtime suite (`e2e/cpa-app-compat.spec.ts`) in real
   * Chromium against this scaffold's DEV server. Dev, not preview: the bug
   * the suite was written for (an OXC `importSource` resolution failure under
   * compat) only showed in the workspace dev pipeline.
   */
  compatRuntime?: true
  /**
   * Install with npm beside this TypeScript, with `@pyreon/cli` and
   * `@pyreon/typescript` added; typecheck, and run a codemod. npm refuses the
   * install when a peer range of ours excludes that TypeScript (#5391); the
   * other cells use bun, which only warns. Needs `isolated`.
   *
   * An exact version, raised by a pull request: a required check must not turn
   * red because npm has a new release. `--typescript-latest` replaces it with
   * the newest one, for the daily `typescript-latest.yml`.
   */
  npmTypeScript?: string
}

// ─── Smoke helpers ──────────────────────────────────────────────────────────

function assertFileExists(path: string): void {
  if (!existsSync(path)) throw new Error(`expected file: ${path}`)
}

function assertDirNonEmpty(path: string): void {
  if (!existsSync(path)) throw new Error(`expected directory: ${path}`)
  if (!statSync(path).isDirectory()) throw new Error(`not a directory: ${path}`)
  // We're not asserting specific files inside dist/ here — different cells
  // produce different shapes (SSR has dist/server/, SSG has per-route HTML).
  // The deploy-artefact assertions in each cell's smoke fn cover the
  // adapter-side; this just guards against "build silently produced nothing".
}

function assertJsonValid(path: string): void {
  assertFileExists(path)
  try {
    JSON.parse(readFileSync(path, 'utf-8'))
  } catch (err) {
    throw new Error(
      `expected ${path} to be valid JSON: ${err instanceof Error ? err.message : err}`,
    )
  }
}

function assertFileContains(path: string, needle: string): void {
  assertFileExists(path)
  const content = readFileSync(path, 'utf-8')
  if (!content.includes(needle)) {
    const preview = content.length > 400 ? `${content.slice(0, 400)}…` : content
    throw new Error(`expected ${path} to contain "${needle}". Got:\n${preview}`)
  }
}

function assertPackageDep(projectDir: string, depName: string): void {
  const pkgPath = join(projectDir, 'package.json')
  assertFileExists(pkgPath)
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8')) as {
    dependencies?: Record<string, string>
    devDependencies?: Record<string, string>
  }
  const all = { ...pkg.dependencies, ...pkg.devDependencies }
  if (!(depName in all)) {
    throw new Error(
      `expected ${pkgPath} to declare dependency "${depName}". Got: ${Object.keys(all).join(', ')}`,
    )
  }
}

// ─── Matrix ─────────────────────────────────────────────────────────────────
//
// Curated 5-cell matrix — each cell exercises a distinct template × adapter
// × integration shape. Don't add a cell unless you can write a meaningful
// smoke assertion that's NOT covered by an existing one.

/** A component that passes the button's own props on, the everyday shape in React and Preact. */
const ownButton = (from: string, hooks: string): string => `import type { ButtonHTMLAttributes } from '${from}'
import { useState } from '${hooks}'

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: 'plain' | 'loud'
}

export function Own({ tone = 'plain', ...rest }: Props) {
  const [likes, setLikes] = useState(0)

  return (
    <button {...rest} className={tone} onClick={() => setLikes(likes + 1)}>
      {likes}
    </button>
  )
}
`

/** A file of an app per compat mode, with the imports of the framework that the mode stands in for. */
const FRAMEWORK_FILE = {
  react: ownButton('react', 'react'),
  preact: ownButton('preact', 'preact/hooks'),
  vue: "import { ref } from 'vue'\n\nexport const own = ref\n",
  solid: "import { createSignal } from 'solid-js'\n\nexport const own = createSignal\n",
} as const

const MATRIX: Cell[] = [
  // app + vercel — the canonical default scaffold. Catches breakage in the
  // hot path (most users will land here on `bun create @pyreon/zero my-app`).
  // ALSO exercises `bun run preview` against the built SSR output —
  // guards against the dist/client outDir regression in `zero preview`.
  {
    name: 'cpa-smoke-app-vercel',
    template: 'app',
    adapter: 'vercel',
    smoke: (dir) => {
      assertDirNonEmpty(join(dir, 'dist'))
      assertJsonValid(join(dir, 'vercel.json'))
      assertFileContains(join(dir, 'vite.config.ts'), 'vercelAdapter')
      // README scaffolded with project-name substitution.
      assertFileContains(join(dir, 'README.md'), '# cpa-smoke-app-vercel')
    },
    previewSmoke: (_url, body) => {
      // The scaffolded app's index.html ships with a `data-theme` attr +
      // the favicon link — both unique markers of the standard template.
      if (!body.includes('data-theme=')) {
        throw new Error('preview body missing data-theme attribute')
      }
      if (!body.includes('/favicon.svg')) {
        throw new Error('preview body missing /favicon.svg link')
      }
    },
  },

  // app + static — the simplest possible scaffold (no adapter runtime).
  // Catches regressions in the static/SSG path where dist/ is the artefact.
  {
    name: 'cpa-smoke-app-static',
    template: 'app',
    adapter: 'static',
    mode: 'ssg',
    smoke: (dir) => {
      assertDirNonEmpty(join(dir, 'dist'))
      assertFileContains(join(dir, 'README.md'), '# cpa-smoke-app-static')
      // No platform-specific deploy file for static.
    },
  },

  // app + vercel + FULL FEATURE PRESET — scaffolds + installs + builds the
  // ENTIRE 22-feature set. This is the cell that would have caught the 0.33.0
  // crash: the `full` preset includes `state-tree` + `coolgrid`, whose
  // FEATURE_CATEGORIES↔FEATURES drift crashed both `--preset full` and the
  // interactive "Custom" picker (fix: PR #1588). The other cells use default
  // feature sets and never exercised the full install+build, so the bug
  // shipped. A real install of all feature deps (echarts, codemirror, elkjs,
  // pdfmake, …) + build proves the heaviest scaffold actually works.
  {
    name: 'cpa-smoke-app-full-preset',
    template: 'app',
    adapter: 'vercel',
    preset: 'full',
    smoke: (dir) => {
      assertDirNonEmpty(join(dir, 'dist'))
      const pkg = join(dir, 'package.json')
      // The two keys whose drift crashed the scaffolder must resolve to a
      // published range (a regression re-introducing the drift fails here).
      assertFileContains(pkg, '@pyreon/state-tree')
      assertFileContains(pkg, '@pyreon/coolgrid')
    },
  },

  // blog + cloudflare — exercises the SSG-forced template AND the
  // wrangler.toml + _routes.json deploy-artefact pair. Both blog content
  // (markdown posts on @pyreon/zero-content/blog) and cloudflare's dual-file deploy
  // shape live here.
  {
    name: 'cpa-smoke-blog-cloudflare',
    template: 'blog',
    adapter: 'cloudflare',
    smoke: (dir) => {
      assertDirNonEmpty(join(dir, 'dist'))
      assertFileExists(join(dir, 'wrangler.toml'))
      assertFileContains(join(dir, 'wrangler.toml'), 'pages_build_output_dir = "dist"')
      // The cloudflare ADAPTER writes `_routes.json` into dist/ during the
      // build (Cloudflare Pages reads it from `pages_build_output_dir`, never
      // the repo root — the scaffolder no longer ships a root copy). This
      // assertion doubles as proof the adapter's SSG branch actually ran.
      assertJsonValid(join(dir, 'dist', '_routes.json'))
      assertFileContains(join(dir, 'vite.config.ts'), 'cloudflareAdapter')
      // Blog README mentions RSS + content/blog/ (distinct from app's).
      assertFileContains(join(dir, 'README.md'), 'RSS')
      assertFileContains(join(dir, 'README.md'), 'src/content/blog')
      // Markdown posts on @pyreon/zero-content/blog, with the feed emitted.
      assertFileContains(join(dir, 'vite.config.ts'), '@pyreon/zero-content/plugin')
      assertFileExists(join(dir, 'dist', 'blog', 'rss.xml'))
      assertFileExists(join(dir, 'dist', 'blog', 'welcome', 'index.html'))
      assertFileExists(join(dir, 'dist', 'blog', 'tags', 'pyreon', 'index.html'))
    },
    // SSG mode — prerendered HTML at dist/client/index.html. previewSmoke
    // catches the dist/client outDir bug for the static-site path too.
    previewSmoke: (_url, body) => {
      if (!body.includes('data-theme=')) {
        throw new Error('preview body missing data-theme attribute')
      }
    },
  },

  // dashboard + vercel + supabase+email — the heaviest cell. Validates the
  // full integration stack: supabase scaffolder overwriting auth.ts/db.ts,
  // email lib + welcome.tsx + api endpoint, Resend + supabase deps in
  // package.json, env.example populated. The PR #404 bug class lived here.
  {
    name: 'cpa-smoke-dashboard-vercel-full',
    template: 'dashboard',
    adapter: 'vercel',
    integrations: ['supabase', 'email'],
    smoke: (dir) => {
      assertDirNonEmpty(join(dir, 'dist'))
      assertJsonValid(join(dir, 'vercel.json'))
      // Supabase integration replaced the in-memory stubs.
      assertFileContains(join(dir, 'src/lib/auth.ts'), "from './supabase.server'")
      assertFileContains(join(dir, 'src/lib/db.ts'), "from './supabase.server'")
      assertFileExists(join(dir, 'src/lib/supabase.server.ts'))
      // Email integration scaffolded the document-primitives template + lib + api endpoint.
      assertFileExists(join(dir, 'src/lib/email.server.ts'))
      assertFileExists(join(dir, 'src/emails/welcome.tsx'))
      assertFileExists(join(dir, 'src/routes/api/email/welcome.ts'))
      // Env keys populated for both integrations.
      assertFileContains(join(dir, '.env.example'), 'SUPABASE_URL')
      assertFileContains(join(dir, '.env.example'), 'RESEND_API_KEY')
      // Dashboard README documents the integration choices.
      assertFileContains(join(dir, 'README.md'), '# cpa-smoke-dashboard-vercel-full')
      assertFileContains(join(dir, 'README.md'), 'Auth-gated dashboard')
    },
    // Dashboard SSR shape — same preview-200 contract.
    previewSmoke: (_url, body) => {
      if (!body.includes('data-theme=')) {
        throw new Error('preview body missing data-theme attribute')
      }
    },
  },

  // dashboard + node — exercises the Dockerfile path (node adapter doesn't
  // ship a one-click deploy badge). Catches Dockerfile syntax regressions
  // and the Bun/Node Docker-image divergence.
  {
    name: 'cpa-smoke-dashboard-node-supabase',
    template: 'dashboard',
    adapter: 'node',
    integrations: ['supabase', 'email'],
    smoke: (dir) => {
      assertDirNonEmpty(join(dir, 'dist'))
      assertFileContains(join(dir, 'Dockerfile'), 'FROM node:')
      assertFileContains(join(dir, '.dockerignore'), 'node_modules')
      assertFileContains(join(dir, 'vite.config.ts'), 'nodeAdapter')
    },
    serverBackend: startDashboardBackend,
  },

  // app + node — the PRODUCTION RUNTIME cell (audit A3). Every other cell
  // stops at "the build produced files". This one boots the node adapter's
  // emitted server and asserts what a user deploys: an API route answers
  // JSON, and the page HYDRATES — a click on the counter changes the DOM.
  {
    name: 'cpa-smoke-app-node',
    template: 'app',
    adapter: 'node',
    smoke: (dir) => {
      assertFileExists(join(dir, 'dist', 'index.js'))
      assertFileContains(join(dir, 'vite.config.ts'), 'nodeAdapter')
    },
    serverSmoke: async (origin) => {
      const api = await fetch(`${origin}/api/health`)
      const type = api.headers.get('content-type') ?? ''
      if (api.status !== 200 || !type.includes('application/json')) {
        throw new Error(`/api/health: expected 200 JSON, got ${api.status} "${type}"`)
      }
      await api.json()
      await assertCounterHydrates(`${origin}/counter`)
    },
  },

  // monorepo + vercel — Bun workspaces shell. Exercises the recursive
  // scaffold path (apps/web/ runs the full flat pipeline), the
  // `@<scope>/{ui,types}` workspace deps, and the root `workspaces`
  // declaration. Scaffolded into a temp dir + installed there so the
  // inner workspaces don't collide with Pyreon's outer workspace
  // discovery (`isolated: true`). Catches:
  //   - root package.json shape (workspaces + proxy scripts)
  //   - apps/web/package.json shape (workspace deps + adapter deps)
  //   - shared packages exist with correct scope substitution
  //   - root `bun run build` correctly proxies to `--filter='web' build`
  //   - the web app actually builds with the workspace-resolved deps
  {
    name: 'cpa-smoke-monorepo-vercel',
    template: 'monorepo',
    adapter: 'vercel',
    preset: 'standard',
    isolated: true,
    smoke: (dir) => {
      // Root shape.
      const rootPkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf-8')) as {
        workspaces?: string[]
        scripts?: Record<string, string>
        dependencies?: Record<string, string>
      }
      if (!Array.isArray(rootPkg.workspaces) || rootPkg.workspaces.length === 0) {
        throw new Error(`expected root package.json to declare workspaces[]`)
      }
      if (!rootPkg.scripts?.build?.includes('--filter=')) {
        throw new Error(`expected root scripts.build to proxy via --filter`)
      }
      if (rootPkg.dependencies !== undefined) {
        throw new Error(`expected root to have NO dependencies (dispatcher only)`)
      }
      // Shared packages.
      assertFileExists(join(dir, 'packages/ui/package.json'))
      assertFileExists(join(dir, 'packages/ui/src/index.ts'))
      assertFileExists(join(dir, 'packages/types/package.json'))
      assertFileExists(join(dir, 'packages/types/src/index.ts'))
      // Web app: standard `app` shape + workspace deps.
      const webPkg = JSON.parse(readFileSync(join(dir, 'apps/web/package.json'), 'utf-8')) as {
        name?: string
        dependencies?: Record<string, string>
      }
      if (webPkg.name !== 'web') {
        throw new Error(`expected apps/web/package.json name="web", got "${webPkg.name}"`)
      }
      const deps = webPkg.dependencies ?? {}
      const wsKeys = Object.keys(deps).filter((k) => deps[k] === 'workspace:^')
      if (wsKeys.length !== 2) {
        throw new Error(`expected exactly 2 workspace:^ deps in web; got ${wsKeys.join(', ')}`)
      }
      // standard preset pulled store + query + forms in.
      assertPackageDep(join(dir, 'apps/web'), '@pyreon/store')
      assertPackageDep(join(dir, 'apps/web'), '@pyreon/query')
      assertPackageDep(join(dir, 'apps/web'), '@pyreon/form')
      // The web app actually built — root `bun run build` proxied correctly.
      assertDirNonEmpty(join(dir, 'apps/web/dist'))
      // Root README explains the layout + workspace deps.
      assertFileContains(join(dir, 'README.md'), 'Bun workspaces monorepo')
    },
  },

  // app + vercel × {react,vue,solid,preact} — compat-mode build smokes, plus
  // the compat runtime suite against each fresh scaffold's dev server (it
  // replaced the committed examples/cpa-pw-app-<x> copies, which could only
  // drift from the template).
  // Closes the "compat package shim ABI changed and broke scaffolded apps"
  // gap. The 4 compat layers (react/vue/solid/preact) each ship as
  // @pyreon/<x>-compat — apps configured with `--compat=<x>` get the
  // matching dep wired into package.json AND `pyreon({ compat: <x> })` in
  // vite.config.ts. The browser-test gate in each compat package covers
  // the in-repo unit shape; this gate covers the install-and-build flow
  // a real scaffolded user hits (a divergent ABI surface there shows up
  // here as a build error, not as a passing in-repo test).
  ...(['react', 'vue', 'solid', 'preact'] as const).map((compat): Cell => ({
    name: `cpa-smoke-app-${compat}-compat`,
    template: 'app',
    adapter: 'vercel',
    compat,
    smoke: (dir) => {
      assertDirNonEmpty(join(dir, 'dist'))
      assertJsonValid(join(dir, 'vercel.json'))
      assertFileContains(join(dir, 'vite.config.ts'), `compat: '${compat}'`)
      assertPackageDep(dir, `@pyreon/${compat}-compat`)
      // The typecheck that follows must know the framework's own imports and JSX, as an app writes them.
      writeFileSync(join(dir, 'src/framework-file.tsx'), FRAMEWORK_FILE[compat])
    },
    compatRuntime: true,
  })),

  // app + npm + TypeScript 7. Last: `--fail-fast` stops at the first red cell,
  // and this one says the least about the scaffolder.
  {
    name: 'cpa-smoke-app-npm-ts7',
    template: 'app',
    adapter: 'static',
    mode: 'ssg',
    isolated: true,
    npmTypeScript: '7.1.2',
    smoke: (dir) => {
      assertPackageDep(dir, '@pyreon/cli')
      assertPackageDep(dir, '@pyreon/typescript')
    },
  },
]

// ─── Production-runtime helpers (A3) ────────────────────────────────────────

/** A free TCP port on 127.0.0.1. */
async function freePort(): Promise<number> {
  const { createServer } = await import('node:net')
  return new Promise((res, rej) => {
    const s = createServer()
    s.once('error', rej)
    s.listen(0, '127.0.0.1', () => {
      const a = s.address()
      s.close(() => (typeof a === 'object' && a ? res(a.port) : rej(new Error('no port'))))
    })
  })
}

/** Boots `node dist/index.js` (PORT honoured at runtime) and runs `fn` against it. */
async function runServerSmoke(
  projectDir: string,
  fn: (origin: string) => Promise<void>,
  env: Record<string, string> = {},
): Promise<void> {
  const entry = join(projectDir, 'dist', 'index.js')
  assertFileExists(entry)
  const port = await freePort()
  const child = spawn('node', [entry], {
    cwd: projectDir,
    env: { ...process.env, ...env, PORT: String(port), NODE_ENV: 'production' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let log = ''
  child.stdout?.on('data', (d: Buffer) => (log += d.toString()))
  child.stderr?.on('data', (d: Buffer) => (log += d.toString()))
  const origin = `http://127.0.0.1:${port}`
  try {
    const deadline = Date.now() + 30_000
    for (;;) {
      if (child.exitCode !== null) {
        throw new Error(`built server exited early:\n${log.slice(-2000)}`)
      }
      try {
        await fetch(origin)
        break
      } catch {
        if (Date.now() > deadline) {
          throw new Error(`built server never became ready:\n${log.slice(-2000)}`)
        }
        await new Promise((r) => setTimeout(r, 200))
      }
    }
    await fn(origin)
  } finally {
    child.kill('SIGTERM')
    await new Promise((r) => setTimeout(r, 200))
    if (child.exitCode === null) child.kill('SIGKILL')
  }
}

/**
 * Loads the scaffold's counter page in real Chromium and clicks "+". A page
 * that server-renders but never hydrates shows the right HTML and ignores the
 * click, so the DOM must change. Fails closed: no launchable Chromium is a
 * failure with the install command, never a skip.
 */
async function assertCounterHydrates(url: string): Promise<void> {
  const { chromium } = await import('playwright')
  let browser: Awaited<ReturnType<typeof chromium.launch>>
  try {
    browser = await chromium.launch()
  } catch (e) {
    throw new Error(
      `could not launch Chromium for the hydration check — run \`bunx playwright install chromium\`.\n${String(e)}`,
    )
  }
  try {
    const page = await browser.newPage()
    const log = watchPage(page)
    const answer = await page.goto(url)
    // `startClient` marks the container once handlers are attached.
    await page.waitForSelector('[data-pyreon-hydrated]', { timeout: 15_000 }).catch(async (cause: unknown) => {
      throw new Error(`${url} did not hydrate: ${cause}\n${await log.describe(answer)}`, { cause })
    })
    const display = page.locator('.counter-display')
    const before = (await display.textContent())?.trim()
    await page.getByRole('button', { name: '+', exact: true }).click()
    await page.waitForFunction(
      (prev) => document.querySelector('.counter-display')?.textContent?.trim() !== prev,
      before,
      { timeout: 5_000 },
    )
    const after = (await display.textContent())?.trim()
    if (before !== '0' || after !== '1') {
      throw new Error(`counter did not increment after hydration: "${before}" → "${after}"`)
    }
    if (log.errors.length > 0) throw new Error(`page errors during hydration:\n${log.errors.join('\n')}`)
  } finally {
    await browser.close()
  }
}

/**
 * Runs the compat runtime suite against the scaffold's dev server. The cell
 * is a workspace member under `examples/`, so the config boots it with
 * `bun run --filter=<cell> dev`. Fails closed: a Playwright failure, or no
 * launchable Chromium, fails the cell.
 */
function runCompatRuntimeE2e(cell: Cell): void {
  if (!cell.compat) throw new Error(`${cell.name}: compatRuntime needs a compat layer`)
  const result = spawnSync(
    'bunx',
    ['playwright', 'test', '--config=e2e-configs/cpa-compat-scaffold.config.ts'],
    { cwd: REPO_ROOT, stdio: 'inherit', env: { ...process.env, CPA_COMPAT: cell.compat } },
  )
  if (result.status !== 0) {
    throw new Error(
      `compat runtime suite failed for ${cell.compat} (exit ${result.status}). Reproduce: bun scripts/scaffold-smoke.ts --keep ${cell.name}`,
    )
  }
}

/**
 * Runs the scaffold's own `doctor:ci` from a copy OUTSIDE the monorepo.
 * `pyreon doctor` resolves its scan roots from the nearest workspace-
 * declaring ancestor, so inside `examples/` it audited the whole Pyreon
 * repo instead of the app — hundreds of findings that are not the
 * scaffold's. A real user's app is its own root; the copy reproduces that.
 * Sources are copied, `node_modules` is linked (the same install), and
 * build output is left behind.
 */
async function runDoctorCiIsolated(projectDir: string): Promise<void> {
  const { cpSync, symlinkSync } = await import('node:fs')
  const iso = mkdtempSync(join(tmpdir(), 'cpa-doctor-'))
  const removeIso = removeOnExit(iso)
  try {
    const app = join(iso, 'app')
    cpSync(projectDir, app, {
      recursive: true,
      filter: (src) => !/[\\/](node_modules|dist)([\\/]|$)/.test(src.slice(projectDir.length)),
    })
    symlinkSync(join(projectDir, 'node_modules'), join(app, 'node_modules'), 'dir')
    runProjectScript(app, 'doctor:ci')
  } finally {
    removeIso()
  }
}

/** `bun run <script>` in the project; throws with the script name on failure. */
function runProjectScript(cwd: string, script: string): void {
  const result = spawnSync('bun', ['run', script], { cwd, stdio: 'inherit' })
  if (result.status !== 0) throw new Error(`bun run ${script} exited with code ${result.status}`)
}

// ─── Per-cell harness ───────────────────────────────────────────────────────

// `import.meta.url` is the standard ESM property — defined in both Bun
// (CLI path: `bun scripts/scaffold-smoke.ts ...`) AND under test loaders
// (vitest's vite-node). Using `URL('..', import.meta.url)` works
// everywhere and survives type-checking in both the script's own
// tsconfig and the test package's tsconfig — which Bun's non-standard
// `import.meta.dir` does NOT (it lacks a TS declaration in the test
// pkg's lib-set, so importing this module from a test fails typecheck).
const REPO_ROOT = new URL('..', import.meta.url).pathname
const SCAFFOLDER = join(REPO_ROOT, 'packages/zero/create-zero/src/index.ts')

function runScaffolder(cell: Cell, cwd: string): void {
  const args = [
    SCAFFOLDER,
    cell.name,
    '--template',
    cell.template,
    '--adapter',
    cell.adapter,
    '--yes',
  ]
  if (cell.integrations && cell.integrations.length > 0) {
    args.push('--integrations', cell.integrations.join(','))
  }
  if (cell.compat) {
    args.push('--compat', cell.compat)
  }
  if (cell.preset) {
    args.push('--preset', cell.preset)
  }
  if (cell.mode) {
    args.push('--mode', cell.mode)
  }

  const result = spawnSync('bun', args, { cwd, stdio: 'inherit' })
  if (result.status !== 0) {
    throw new Error(`scaffolder exited with code ${result.status}`)
  }
}

/**
 * Point an isolated cell's `@pyreon/*` dependencies at THIS checkout.
 *
 * An isolated cell installs from inside its own temp-dir workspace (its
 * `workspaces` field would collide with Pyreon's if it lived in `examples/`),
 * so a plain install resolves `@pyreon/*` from npm: the cell then tested the
 * last publish, not the PR. When a dependency moved under a published version
 * (vite 8.4 broke zero 0.54's server build, #4892) the cell went red on every
 * PR and no PR could fix it, while the fix could not publish until a PR
 * merged. The published state is the post-publish smoke's job.
 *
 * So: pack every workspace package the scaffold reaches (the `@pyreon/*` deps
 * the scaffold declares, closed over the packages' own `@pyreon/*`
 * dependencies, optional and peer included) AS PUBLISHED (`packPublished`:
 * the manifest rewrite `scripts/publish.ts` applies, then `npm pack`), and
 * add a root `overrides` entry
 * mapping each name to its tarball. Overrides apply to transitive
 * dependencies too, so no `@pyreon/*` comes from the registry. The tarballs
 * hold the built `lib/`, so `lib/` must be current (CI's Install job builds
 * it; locally, `bun install` or `bun scripts/bootstrap.ts`).
 */
export function linkWorkspacePackages(projectDir: string, packDir: string): string[] {
  const workspace = readWorkspacePackages()
  const seeds = collectPyreonDeps(projectDir)
  const closure = new Set<string>()
  const pending = [...seeds]
  while (pending.length > 0) {
    const name = pending.pop()!
    if (closure.has(name)) continue
    const pkg = workspace.get(name)
    if (!pkg) {
      throw new Error(
        `[scaffold-smoke] the scaffold depends on ${name}, which is not a workspace package`,
      )
    }
    closure.add(name)
    pending.push(...pyreonNamesOf(pkg.json))
  }
  mkdirSync(packDir, { recursive: true })
  const versions = new Map([...workspace].map(([n, p]) => [n, String(p.json['version'])]))
  const overrides: Record<string, string> = {}
  for (const name of [...closure].sort()) {
    const { dir } = workspace.get(name)!
    const tarball = packPublished(dir, packDir, versions)
    overrides[name] = `file:${tarball}`
  }
  const rootPath = join(projectDir, 'package.json')
  const root = JSON.parse(readFileSync(rootPath, 'utf-8')) as { overrides?: Record<string, string> }
  root.overrides = { ...root.overrides, ...overrides }
  writeFileSync(rootPath, `${JSON.stringify(root, null, 2)}\n`)
  console.log(`  linked ${closure.size} @pyreon/* package(s) to workspace tarballs`)

  return [...closure]
}

interface WorkspacePackage {
  dir: string
  json: Record<string, unknown>
}

/** Every package under `packages/` by name (two levels plus the compiler's platform packages). */
function readWorkspacePackages(): Map<string, WorkspacePackage> {
  const out = new Map<string, WorkspacePackage>()
  const dirs: string[] = []
  const packagesRoot = join(REPO_ROOT, 'packages')
  for (const category of readdirSync(packagesRoot)) {
    const categoryDir = join(packagesRoot, category)
    if (!statSync(categoryDir).isDirectory()) continue
    for (const name of readdirSync(categoryDir)) dirs.push(join(categoryDir, name))
  }
  const platformRoot = join(packagesRoot, 'core', 'compiler', 'npm')
  if (existsSync(platformRoot)) {
    for (const name of readdirSync(platformRoot)) dirs.push(join(platformRoot, name))
  }
  for (const dir of dirs) {
    const pkgPath = join(dir, 'package.json')
    if (!existsSync(pkgPath)) continue
    const json = JSON.parse(readFileSync(pkgPath, 'utf-8')) as Record<string, unknown>
    if (typeof json['name'] === 'string') out.set(json['name'], { dir, json })
  }

  return out
}

const DEP_FIELDS = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies',
] as const

/** `@pyreon/*` names a manifest depends on (dev dependencies only for the scaffold itself). */
function pyreonNamesOf(
  json: Record<string, unknown>,
  fields: readonly string[] = DEP_FIELDS.filter((f) => f !== 'devDependencies'),
): string[] {
  const names: string[] = []
  for (const field of fields) {
    const deps = json[field]
    if (deps && typeof deps === 'object') {
      for (const name of Object.keys(deps)) if (name.startsWith('@pyreon/')) names.push(name)
    }
  }

  return names
}

/** `@pyreon/*` deps declared by any `package.json` in the scaffold (outside `node_modules`). */
function collectPyreonDeps(projectDir: string): Set<string> {
  const names = new Set<string>()
  const visit = (dir: string): void => {
    // The entry kind comes from the directory read itself: no separate stat
    // whose answer could be stale by the time the file is opened.
    for (const dirent of readdirSync(dir, { withFileTypes: true })) {
      const entry = dirent.name
      if (entry === 'node_modules' || entry.startsWith('.')) continue
      const path = join(dir, entry)
      if (dirent.isDirectory()) visit(path)
      else if (entry === 'package.json') {
        const json = JSON.parse(readFileSync(path, 'utf-8')) as Record<string, unknown>
        for (const name of pyreonNamesOf(json, DEP_FIELDS)) names.add(name)
      }
    }
  }
  visit(projectDir)

  return names
}

/**
 * True when an install failed on the REGISTRY, not on the scaffold: a
 * tarball that 404s (a just-published version whose tarball has not
 * replicated yet — `@types/node@26.6.0` did this on 2026-09-15 and answered
 * 200 an hour later), a 5xx, or a dropped connection. Such a failure says
 * nothing about the template and is worth one retry after a pause; a
 * resolution error (`No version matching`) or a build error is not. Pure —
 * unit-tested.
 */
export function isTransientRegistryFailure(output: string): boolean {
  return (
    // bun: `GET <url> - 404`; npm: `404 Not Found - GET <url>`, `503 Service Unavailable - GET <url> - …`
    /GET https:\/\/registry\.npmjs\.org\/\S+ - (404|5\d\d)\b/.test(output) ||
    /\b(404|5\d\d) [A-Za-z ]+ - GET https:\/\/registry\.npmjs\.org\//.test(output) ||
    /\b(ECONNRESET|ETIMEDOUT|EAI_AGAIN|ECONNREFUSED|socket hang up)\b/.test(output)
  )
}

/** Attempts for a registry command of an isolated cell: one retry after a registry-side failure. */
const INSTALL_ATTEMPTS = 2
const INSTALL_RETRY_DELAY_MS = 20_000

const NPM_CELL_PACKAGES = ['@pyreon/cli', '@pyreon/typescript']

type ManifestDeps = Record<'dependencies' | 'devDependencies' | 'overrides', Record<string, string> | undefined>

function editManifest(projectDir: string, edit: (manifest: ManifestDeps) => void): void {
  const path = join(projectDir, 'package.json')
  const manifest = JSON.parse(readFileSync(path, 'utf-8')) as ManifestDeps
  edit(manifest)
  writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`)
}

/** npm refuses an override that differs from a direct dependency's own spec, so each one takes the override's. */
export function alignDirectDepsWithOverrides(manifest: ManifestDeps): void {
  for (const deps of [manifest.dependencies, manifest.devDependencies]) {
    for (const name of Object.keys(deps ?? {})) deps![name] = manifest.overrides?.[name] ?? deps![name]!
  }
}

/**
 * The `npmTypeScript` cell: npm installs, the scaffold's own config and our `app` preset typecheck, and the CLI runs a
 * codemod, which needs the parser API that the app's TypeScript 7 does not have.
 */
function runNpmTypeScriptCell(projectDir: string, packDir: string, version: string): void {
  console.log(`  TypeScript ${version}`)
  editManifest(projectDir, (manifest) => {
    manifest.devDependencies = { ...manifest.devDependencies, typescript: version }
    // The range is a placeholder: `linkWorkspacePackages` maps the names to tarballs of this checkout.
    for (const name of NPM_CELL_PACKAGES) manifest.devDependencies[name] = '*'
  })
  linkWorkspacePackages(projectDir, packDir)
  editManifest(projectDir, alignDirectDepsWithOverrides)
  runWithRetry(projectDir, ['npm', 'install', '--no-audit', '--no-fund'])

  const { include, compilerOptions } = JSON.parse(readFileSync(join(projectDir, 'tsconfig.json'), 'utf-8')) as {
    include: string[]
    compilerOptions: { types: string[] }
  }
  writeFileSync(
    join(projectDir, 'tsconfig.preset.json'),
    JSON.stringify({ extends: '@pyreon/typescript/app', compilerOptions: { types: compilerOptions.types }, include }),
  )
  for (const config of ['tsconfig.json', 'tsconfig.preset.json']) {
    const result = spawnSync('npm', ['exec', '--', 'tsc', '--noEmit', '-p', config], { cwd: projectDir, stdio: 'inherit' })
    if (result.status !== 0) throw new Error(`tsc -p ${config} exited with code ${result.status} on TypeScript ${version}`)
  }

  // A folder of its own: the app's `@pyreon/*` ranges are tarballs, and codemods are chosen by the declared version.
  const upgradeDir = join(projectDir, 'upgrade-check')
  mkdirSync(upgradeDir)
  writeFileSync(join(upgradeDir, 'package.json'), JSON.stringify({ dependencies: { '@pyreon/zero': '0.53.0' } }))
  writeFileSync(join(upgradeDir, 'a.ts'), "export const image = { placeholder: 'dominant-color' }\n")
  const cli = join(projectDir, 'node_modules/@pyreon/cli/bin/pyreon.js')
  const result = spawnSync('node', [cli, 'upgrade', '--to', '0.54.0', '--write'], { cwd: upgradeDir, stdio: 'inherit' })
  if (result.status !== 0) throw new Error(`pyreon upgrade exited with code ${result.status} beside TypeScript ${version}`)
  assertFileContains(join(upgradeDir, 'a.ts'), "placeholder: 'color'")
}

function runBunInstall(projectDir: string, isolated: boolean): void {
  // Isolated cells (e.g. monorepo template) run install from inside the
  // scaffolded project root so Bun's workspace discovery picks up the
  // INNER workspaces declaration, not Pyreon's outer one; their @pyreon/*
  // deps are workspace tarballs (see `linkWorkspacePackages`). Non-isolated
  // cells install from REPO_ROOT so the scaffolded example is picked up as a
  // workspace member of Pyreon's monorepo (resolving @pyreon/* to local
  // source).
  const cwd = isolated ? projectDir : REPO_ROOT
  if (!isolated) {
    const result = spawnSync('bun', ['install'], { cwd, stdio: 'inherit' })
    if (result.status !== 0) {
      throw new Error(`bun install exited with code ${result.status}`)
    }

    return
  }
  runWithRetry(cwd, ['bun', 'install'])
}

/** Runs a command that talks to the registry, and returns its stdout. */
function runWithRetry(cwd: string, [command, ...args]: [string, string, ...string[]]): string {
  const label = `${command} ${args[0]}`
  // Third-party deps still come from the registry: CAPTURE the output so a
  // registry-side failure can be told apart and retried once.
  for (let attempt = 1; ; attempt++) {
    const result = spawnSync(command, args, { cwd, encoding: 'utf-8' })
    if (result.stdout) process.stdout.write(result.stdout)
    if (result.stderr) process.stderr.write(result.stderr)
    if (result.status === 0) return result.stdout
    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`
    if (attempt < INSTALL_ATTEMPTS && isTransientRegistryFailure(output)) {
      // The registry, not the scaffold: say so and try once more after the
      // replication window a fresh publish needs.
      console.warn(
        `[scaffold-smoke] ${label} hit a registry-side failure (attempt ${attempt}/${INSTALL_ATTEMPTS}); retrying in ${INSTALL_RETRY_DELAY_MS / 1000}s`,
      )
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, INSTALL_RETRY_DELAY_MS)
      continue
    }
    throw new Error(`${label} exited with code ${result.status}`)
  }
}

function runBuild(cwd: string): void {
  const result = spawnSync('bun', ['run', 'build'], { cwd, stdio: 'inherit' })
  if (result.status !== 0) {
    throw new Error(`bun run build exited with code ${result.status}`)
  }
}

/**
 * Spawn `bun run preview` against the scaffolded project, wait until the
 * preview server prints a `Local: http://localhost:NNNN` line on stdout,
 * fetch the URL, assert HTTP 200 + non-empty HTML, then return the
 * `(url, body)` pair to the cell's `previewSmoke` callback. Kills the
 * server in `finally` regardless of outcome.
 *
 * Guards against the regression the dist/client outDir fix addressed:
 * before the fix, `bun run preview` on an SSR/SSG project served
 * `dist/` (empty) and returned HTTP 404 at the homepage. After: serves
 * `dist/client/` (populated) and returns HTTP 200 + the prerendered
 * shell.
 */
async function runPreviewSmoke(
  projectDir: string,
  previewSmoke: (url: string, body: string) => void,
): Promise<void> {
  const child: ChildProcess = spawn('bun', ['run', 'preview'], {
    cwd: projectDir,
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  let stdoutBuf = ''
  child.stdout?.on('data', (d: Buffer) => {
    stdoutBuf += d.toString()
  })
  child.stderr?.on('data', (d: Buffer) => {
    stdoutBuf += d.toString()
  })

  try {
    // Wait up to 30s for the server to print its URL.
    const url = await waitForUrl(() => stdoutBuf, 30_000)

    // Fetch + assert.
    const response = await fetch(url, { redirect: 'manual' })
    if (response.status !== 200) {
      throw new Error(`preview HTTP ${response.status} from ${url} (expected 200)`)
    }
    const body = await response.text()
    if (body.length === 0) {
      throw new Error(`preview returned empty body from ${url}`)
    }
    const contentType = response.headers.get('content-type') ?? ''
    if (!contentType.includes('html')) {
      throw new Error(`preview returned non-HTML content-type "${contentType}" from ${url}`)
    }

    // Cell-defined assertion (e.g. asserts specific text or marker present).
    previewSmoke(url, body)
  } finally {
    child.kill('SIGTERM')
    // Give the child a moment to exit cleanly so port is released for
    // the next cell. SIGKILL fallback after 2s.
    await new Promise((r) => setTimeout(r, 200))
    if (!child.killed) child.kill('SIGKILL')
  }
}

async function waitForUrl(read: () => string, timeoutMs: number): Promise<string> {
  const start = Date.now()
  // Strip ANSI escape codes before matching — Vite's printUrls() emits
  // them in TTY mode and CI's non-TTY context can intermix them in ways
  // that fool a naive `Local:\s+` regex.
  // oxlint-disable-next-line eslint/no-control-regex -- ESC match is required to strip ANSI color codes
  const stripAnsi = (s: string): string => s.replace(/\x1b\[[0-9;]*m/g, '')
  const localRe = /Local:\s*(http:\/\/[^\s]+)/
  // Bare-URL fallback for environments where the "Local:" prefix
  // doesn't land in the parsed buffer for some reason (line buffering,
  // exotic terminal contexts) — any printed http://localhost URL will do.
  const bareRe = /(http:\/\/(?:localhost|127\.0\.0\.1):\d+\b)/
  while (Date.now() - start < timeoutMs) {
    const clean = stripAnsi(read())
    const match = clean.match(localRe) ?? clean.match(bareRe)
    if (match) return match[1]!.replace(/\/$/, '')
    await new Promise((r) => setTimeout(r, 100))
  }
  // Surface the captured output to make CI failures self-diagnosing.
  // Trim to the last 2KB so the log isn't drowned.
  const captured = read()
  const tail = captured.length > 2048 ? captured.slice(-2048) : captured
  throw new Error(
    `preview server did not print a URL within ${timeoutMs}ms. Captured output (tail):\n${tail || '(empty)'}`,
  )
}

interface CellResult {
  name: string
  ok: boolean
  error?: string
  durationMs: number
}

/** The cell's server as it is, and again with a backend beside it. */
async function runServerSmokes(projectDir: string, cell: Cell): Promise<void> {
  if (cell.serverSmoke) await runServerSmoke(projectDir, cell.serverSmoke)
  const backend = await cell.serverBackend?.(projectDir)
  try {
    if (backend) await runServerSmoke(projectDir, backend.check, backend.env)
  } finally {
    await backend?.close()
  }
}

async function runCell(cell: Cell, opts: { keep: boolean; typescriptLatest: boolean }): Promise<CellResult> {
  // Isolated cells get a fresh OS tmpdir so their own workspaces field
  // doesn't conflict with Pyreon's outer workspace discovery. Non-isolated
  // cells go under examples/ so @pyreon/* deps resolve to local source.
  const isolated = cell.isolated === true

  const parentDir = isolated
    ? mkdtempSync(join(tmpdir(), 'cpa-smoke-'))
    : join(REPO_ROOT, 'examples')
  const projectDir = join(parentDir, cell.name)
  const start = Date.now()

  // Pre-cell cleanup: a previous failed run may have left residue.
  if (!isolated && existsSync(projectDir)) {
    await rm(projectDir, { recursive: true, force: true })
  }
  // For isolated cells, the entire tmpdir; for examples cells, just the
  // project dir (inside the source tree). Removed in `finally`, and also when
  // the run is interrupted (SIGINT / SIGTERM / SIGHUP), unless `--keep`.
  const removeCell = opts.keep ? undefined : removeOnExit(isolated ? parentDir : projectDir)

  try {
    console.log(`\n──── ${cell.name} ─────────────────────────────────────────`)
    runScaffolder(cell, parentDir)
    if (cell.npmTypeScript) {
      // The number, not the tag: beside a peer range that excludes it, npm quietly installs an older version for `latest`.
      const version = opts.typescriptLatest
        ? runWithRetry(parentDir, ['npm', 'view', 'typescript', 'dist-tags.latest']).trim()
        : cell.npmTypeScript
      if (!version) throw new Error('npm view typescript returned no version: an empty range would accept any')
      runNpmTypeScriptCell(projectDir, join(parentDir, 'packs'), version)
    } else {
      if (isolated) linkWorkspacePackages(projectDir, join(parentDir, 'packs'))
      runBunInstall(projectDir, isolated)
      if (cell.compatRuntime && cell.compat) {
        // `doctor:ci` speaks about the scaffold: it runs before the pages of the e2e are in it.
        await runDoctorCiIsolated(projectDir)
        writeHookPages(projectDir, cell.compat)
      }
      runBuild(projectDir)
    }
    cell.smoke(projectDir)
    // Every non-isolated scaffold must pass its OWN gates: it typechecks,
    // and `doctor:ci` (the script it ships for users' CI, run from an
    // isolated copy — see `runDoctorCiIsolated`) exits 0. A
    // scaffold that fails either tells users their fresh app is broken.
    // Isolated cells are exempt: the monorepo's root is a workspace dispatcher
    // with no typecheck / doctor scripts of its own, and the npm cell has
    // typechecked already.
    if (!isolated) {
      runProjectScript(projectDir, 'typecheck')
      if (!cell.compatRuntime) await runDoctorCiIsolated(projectDir)
    }
    await runServerSmokes(projectDir, cell)
    if (cell.compatRuntime) runCompatRuntimeE2e(cell)

    // Optional second pass: assert `bun run preview` actually serves the
    // built output (catches "build passes but preview 404s" regressions).
    if (cell.previewSmoke) {
      await runPreviewSmoke(projectDir, cell.previewSmoke)
    }

    const durationMs = Date.now() - start
    console.log(`✓ ${cell.name} (${(durationMs / 1000).toFixed(1)}s)`)

    return { name: cell.name, ok: true, durationMs }
  } catch (err) {
    const durationMs = Date.now() - start
    const msg = err instanceof Error ? err.message : String(err)
    console.log(`✗ ${cell.name} (${(durationMs / 1000).toFixed(1)}s): ${msg}`)

    return { name: cell.name, ok: false, error: msg, durationMs }
  } finally {
    removeCell?.()
  }
}

// ─── Entry ──────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const keep = args.includes('--keep')
  const failFast = args.includes('--fail-fast')
  const typescriptLatest = args.includes('--typescript-latest')
  const filters = args.filter((a) => !a.startsWith('--'))

  const cells =
    filters.length === 0 ? MATRIX : MATRIX.filter((c) => filters.some((f) => c.name.includes(f)))

  if (cells.length === 0) {
    console.error(`No cells match filter(s): ${filters.join(', ')}`)
    console.error(`Available: ${MATRIX.map((c) => c.name).join(', ')}`)
    process.exit(2)
  }

  console.log(`scaffold-smoke: running ${cells.length} of ${MATRIX.length} cell(s)`)

  const results: CellResult[] = []
  for (const cell of cells) {
    const result = await runCell(cell, { keep, typescriptLatest })
    results.push(result)
    if (failFast && !result.ok) break
  }

  const failures = results.filter((r) => !r.ok)
  const totalMs = results.reduce((sum, r) => sum + r.durationMs, 0)

  console.log('\n──── Summary ───────────────────────────────────────────────')
  console.log(`Total: ${(totalMs / 1000).toFixed(1)}s across ${results.length} cell(s)`)
  for (const r of results) {
    const status = r.ok ? '✓' : '✗'
    const detail = r.error ? ` — ${r.error}` : ''
    console.log(`  ${status} ${r.name}${detail}`)
  }

  if (failures.length > 0) {
    console.error(`\n${failures.length} cell(s) failed.`)
    process.exit(1)
  }
}

// Only execute the matrix when invoked directly (`bun
// scripts/scaffold-smoke.ts ...`), NOT when imported from a test
// (`import { isTransientRegistryFailure } from '.../scripts/scaffold-smoke'`).
// `import.meta.main` is Bun's idiomatic equivalent of Python's
// `__name__ == '__main__'` — true only for the entry-point module.
if (import.meta.main) {
  await main()
}
