/**
 * check-export-entries — release-build guard for the export/entry convention.
 *
 * The shared build tool (`@vitus-labs/tools-rolldown` → `vl_rolldown_build`)
 * derives every JS **and** DTS entry from the package.json `exports` KEY by
 * convention — `"./X"` → `src/X.ts` — and IGNORES the `bun`/`import`/`types`
 * targets. So a subpath export `"./matchers"` whose source file is actually
 * `src/matchers-register.ts` (no `src/matchers.ts`) builds fine on every
 * INCREMENTAL/cached CI build but fails the RELEASE's clean `build-batched`
 * with `[UNRESOLVED_ENTRY] Cannot resolve entry module src/matchers` —
 * aborting the publish of every package. (That is exactly what blocked the
 * 0.40.0 release; see PR that added this gate.)
 *
 * This gate reproduces the tool's entry derivation statically, in <1s, so the
 * mismatch fails the PR that introduces it instead of the release weeks later.
 *
 * Six invariants per published package whose `build` uses `vl_rolldown_build`:
 *   1. BUILD  — every subpath export `"./X"` (conditions-object value) has a
 *      `src/X.{ts,tsx,js,jsx}` entry (what the tool feeds rolldown).
 *   2. DEV    — the `bun` condition target file exists (the dev/workspace
 *      resolution path; a dangling target breaks `bun run dev`).
 *   3. SAME   — the `bun` target IS that convention entry. The workspace
 *      (tests, examples, `bun run dev`) resolves `bun`; consumers get what the
 *      tool built from the KEY. When the two files differ, every in-repo check
 *      exercises code that never ships. `@pyreon/runtime-dom/transition` shipped
 *      without `TransitionGroup` this way (`bun` → `transition-entry.ts`, built
 *      from `transition.ts`).
 *   4. UNIQUE — no two export keys share an output (`import`/`types`) target.
 *      The tool builds one entry per key and names the output after the target,
 *      so two keys writing one file means one entry silently replaces the other.
 *      Every compat package shipped `./jsx-runtime` and `./jsx-dev-runtime` →
 *      `lib/jsx-runtime.js`, and 0.53.0's file held the DEV entry, which had no
 *      `jsxDEV` — so `vite` dev failed on the published packages (#4283).
 *   5. BUILT  — every OTHER condition target (`browser`, `workerd`, `worker`,
 *      `edge-light`, `deno`, …) is the `import` target of some export key. The
 *      tool ignores those conditions, so a target no key builds would be a
 *      dangling file in the tarball. A split package (`@pyreon/query`: a
 *      `browser` build without its server-only part) gives the browser build
 *      its own key (`"./browser"`), which the tool builds into the same
 *      shared-chunk graph, and points `.`'s `browser` condition at it. `node`
 *      is refused: the tool builds a `node` target as a SECOND, separate
 *      platform-`node` bundle written to the same file, outside the shared
 *      chunks, so which build lands last decides what ships.
 *      Node and Bun never match `browser`, so the `import` fallback serves them.
 *   6. ORDER  — resolution follows the KEY ORDER of a conditions object, so in
 *      an export with a `browser` condition, `pyreon-server` (the condition
 *      Pyreon's tooling sets for server code) is present and the first key
 *      after `bun`, every other server condition (`workerd`, `worker`,
 *      `edge-light`, `deno`) comes before `browser` AND points at the same
 *      file as `import`, and `browser` comes before `import` / `default`. Wrangler resolves `workerd, worker,
 *      browser`; a server key after `browser` would hand it the browser build.
 *
 * String-valued passthrough exports (e.g. `"./package.json"`) are skipped,
 * mirroring the tool. Packages that don't use `vl_rolldown_build` (e.g.
 * `@pyreon/typescript`, an `echo 'nothing to build'` JSON-preset package) are
 * skipped — the convention doesn't apply to them.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(HERE, '..')
const PACKAGES_DIR = join(REPO_ROOT, 'packages')

const SOURCE_EXTS = ['.ts', '.tsx', '.js', '.jsx'] as const

export interface Violation {
  pkg: string
  exportKey: string
  kind:
    | 'missing-build-entry'
    | 'missing-bun-target'
    | 'bun-target-not-build-entry'
    | 'shared-output-target'
    | 'unbuilt-condition-target'
    | 'condition-order'
  detail: string
}

/** Mirror of the tool's `resolveSubpathInput`: "." → src/index, "./X" → src/X. */
function conventionEntry(sourceDir: string, exportKey: string): string {
  if (exportKey === '.') return join(sourceDir, 'index')
  return join(sourceDir, exportKey.slice(2)) // strip leading "./"
}

function resolvesToSource(pathNoExt: string): boolean {
  return SOURCE_EXTS.some((ext) => existsSync(`${pathNoExt}${ext}`))
}

/** The convention entry's actual file (with extension), or undefined. */
function sourceFileOf(pathNoExt: string): string | undefined {
  for (const ext of SOURCE_EXTS) if (existsSync(`${pathNoExt}${ext}`)) return `${pathNoExt}${ext}`
  return undefined
}

function collectPackageDirs(): string[] {
  const out: string[] = []
  for (const cat of readdirSync(PACKAGES_DIR)) {
    const catPath = join(PACKAGES_DIR, cat)
    if (!statSync(catPath).isDirectory()) continue
    for (const pkg of readdirSync(catPath)) {
      const pkgPath = join(catPath, pkg)
      if (!statSync(pkgPath).isDirectory()) continue
      if (existsSync(join(pkgPath, 'package.json'))) out.push(pkgPath)
    }
  }
  return out
}

/** Server conditions, in the order a split export lists them (all before `browser`). */
const SERVER_CONDITIONS = ['pyreon-server', 'workerd', 'worker', 'edge-light', 'deno'] as const

/** Invariant 6 for one key: server conditions before `browser` and aimed at the `import` build, `browser` before the fallbacks. */
export function conditionOrderViolations(pkg: string, exportKey: string, cond: Record<string, unknown>): Violation[] {
  const keys = Object.keys(cond).filter((k) => k !== 'bun' && k !== 'types')
  const browser = keys.indexOf('browser')
  if (browser === -1) return []
  const problems: string[] = []
  if (keys[0] !== 'pyreon-server') problems.push('`pyreon-server` must be its first condition after `bun`')
  for (const server of SERVER_CONDITIONS) {
    const at = keys.indexOf(server)
    if (at > browser) problems.push(`\`${server}\` must come before \`browser\``)
    if (at !== -1 && cond[server] !== cond.import) {
      problems.push(`\`${server}\` must point at the same file as \`import\` (the server build), not "${String(cond[server])}"`)
    }
  }
  for (const fallback of ['import', 'default']) {
    const at = keys.indexOf(fallback)
    if (at !== -1 && at < browser) problems.push(`\`browser\` must come before \`${fallback}\``)
  }

  return problems.map((problem) => ({
    pkg,
    exportKey,
    kind: 'condition-order' as const,
    detail: `exports["${exportKey}"]: ${problem}. Resolution follows key order, so a runtime that also matches \`browser\` (Wrangler, Vercel Edge, a test runner) would get the browser build on a server`,
  }))
}

/** Every file some export key's `import` condition builds (absolute paths). */
function importTargets(pkgDir: string, exportsObj: Record<string, unknown>): Set<string> {
  const built = new Set<string>()
  for (const v of Object.values(exportsObj)) {
    const target = v !== null && typeof v === 'object' ? (v as Record<string, unknown>).import : undefined
    if (typeof target === 'string') built.add(resolve(pkgDir, target))
  }

  return built
}

/** Invariant 5 for one key: its other conditions point at files some key builds, and none is `node`. */
function conditionTargetViolations(
  pkg: string,
  exportKey: string,
  cond: Record<string, unknown>,
  pkgDir: string,
  builtTargets: Set<string>,
): Violation[] {
  const out: Violation[] = []
  for (const [condName, target] of Object.entries(cond)) {
    if (['bun', 'import', 'types', 'default'].includes(condName) || typeof target !== 'string') continue
    if (condName === 'node') {
      out.push({
        pkg,
        exportKey,
        kind: 'unbuilt-condition-target',
        detail: `exports["${exportKey}"].node: the build tool turns a \`node\` condition into a SECOND, separate platform-node bundle written to "${target}", outside the shared chunks (every class inlined again); which of the two builds lands last decides what ships. Remove it: Node and Bun fall through to \`import\`, and a \`browser\` condition never matches them`,
      })
    } else if (target.endsWith('.js') && !builtTargets.has(resolve(pkgDir, target))) {
      out.push({
        pkg,
        exportKey,
        kind: 'unbuilt-condition-target',
        detail: `exports["${exportKey}"].${condName} → "${target}" is not the \`import\` target of any export key, so the build never produces it (the tool ignores the "${condName}" condition). Give it its own key, e.g. "./${target.replace(/^\.\/lib\//, '').replace(/\.js$/, '')}": { bun: ./src/….ts, import: "${target}", types: … }`,
      })
    }
  }

  return out
}

function checkPackage(pkgDir: string): Violation[] {
  const pkgJsonPath = join(pkgDir, 'package.json')
  const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8')) as {
    name?: string
    private?: boolean
    scripts?: Record<string, string>
    exports?: Record<string, unknown>
  }
  const name = pkg.name ?? pkgDir

  // Only packages that actually run the convention-based build tool.
  const buildScript = pkg.scripts?.build ?? ''
  if (!buildScript.includes('vl_rolldown_build')) return []

  const exportsObj = pkg.exports
  if (!exportsObj || typeof exportsObj !== 'object') return []

  const sourceDir = join(pkgDir, 'src')
  const violations: Violation[] = []
  // Invariant 5 bookkeeping: every file some key's `import` builds.
  const builtTargets = importTargets(pkgDir, exportsObj)
  // Invariant 4 bookkeeping: output target → the first key that claimed it.
  const outputOwners = new Map<string, string>()

  for (const [exportKey, exportVal] of Object.entries(exportsObj)) {
    // Passthrough exports (string value, e.g. "./package.json") — the tool
    // skips them, so do we.
    if (typeof exportVal === 'string') continue
    if (exportKey === './package.json') continue

    // Invariant 1 — the BUILD entry the tool derives from the KEY must exist.
    const entry = conventionEntry(sourceDir, exportKey)
    if (!resolvesToSource(entry)) {
      const rel = entry.replace(`${REPO_ROOT}/`, '')
      violations.push({
        pkg: name,
        exportKey,
        kind: 'missing-build-entry',
        detail: `exports["${exportKey}"] → the build tool needs ${rel}.{ts,tsx} but no such file exists (it derives the entry from the export KEY, not the target)`,
      })
      // A missing build entry is the release-blocker; skip the dev check for
      // this key (it'd be noise).
      continue
    }

    const cond = exportVal as Record<string, unknown>

    // Invariant 5 — every other condition points at a file some key builds.
    violations.push(...conditionTargetViolations(name, exportKey, cond, pkgDir, builtTargets))
    // Invariant 6 — server conditions before `browser`, `browser` before the fallbacks.
    violations.push(...conditionOrderViolations(name, exportKey, cond))

    // Invariant 4 — one output file per key.
    for (const condName of ['import', 'types'] as const) {
      const target = cond[condName]
      if (typeof target !== 'string') continue
      const normalized = resolve(pkgDir, target)
      const owner = outputOwners.get(normalized)
      if (owner !== undefined) {
        violations.push({
          pkg: name,
          exportKey,
          kind: 'shared-output-target',
          detail: `exports["${exportKey}"].${condName} → "${target}" is also exports["${owner}"].${condName}; the build writes one entry per key to that file, so one of them silently replaces the other. Give "${exportKey}" its own src/${exportKey.slice(2)}.ts and lib/${exportKey.slice(2)}.js`,
        })
      } else {
        outputOwners.set(normalized, exportKey)
      }
    }

    // Invariant 2 — the `bun` (dev/workspace) target must resolve to a file.
    const bunTarget = cond.bun
    if (typeof bunTarget === 'string') {
      const bunPath = resolve(pkgDir, bunTarget)
      if (!existsSync(bunPath)) {
        violations.push({
          pkg: name,
          exportKey,
          kind: 'missing-bun-target',
          detail: `exports["${exportKey}"].bun → "${bunTarget}" does not exist (breaks dev/workspace resolution)`,
        })
      } else if (bunPath !== sourceFileOf(entry)) {
        // Invariant 3 — the workspace must run the file that ships.
        const rel = (sourceFileOf(entry) ?? entry).replace(`${pkgDir}/`, './')
        violations.push({
          pkg: name,
          exportKey,
          kind: 'bun-target-not-build-entry',
          detail: `exports["${exportKey}"].bun → "${bunTarget}", but the build ships ${rel} for this key; the workspace would test code that is never published. Point "bun" at ${rel} (and move the subpath's exports into it)`,
        })
      }
    }
  }

  return violations
}

function main(): void {
  const violations = collectPackageDirs().flatMap(checkPackage)

  if (violations.length === 0) {
    console.log(
      '✓ check-export-entries: every published package\'s subpath exports resolve to a build entry.',
    )
    return
  }

  console.error(
    `\n✗ check-export-entries found ${violations.length} export/entry violation(s) that WILL fail the release build:\n`,
  )
  for (const v of violations) {
    console.error(`  ${v.pkg}  [${v.kind}]`)
    console.error(`    ${v.detail}`)
  }
  console.error(
    '\nFix: rename the source file to match the export subpath (./X → src/X.ts),\n' +
      'or change the export key to match the file. The build tool derives entries\n' +
      'from the export KEY by convention and names each output after its import/types\n' +
      'target, so "./X" should read { bun: ./src/X.ts, import: ./lib/X.js, types: ./lib/types/X.d.ts }.\n',
  )
  process.exit(1)
}

if (import.meta.main) main()
