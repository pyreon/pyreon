/**
 * Publish all @pyreon/* packages via `npm publish --provenance`.
 * Resolves `workspace:` ranges before publish, restores after. Each one is
 * published as the exact version (scripts/publish-ranges.ts).
 * Skips already-published versions.
 *
 * Usage: bun run scripts/publish.ts [--dry-run] [--tag <tag>] [--otp=<code>] [--only=<pkg>]
 *
 *   --tag <tag>   npm dist-tag for the published version. Without it the
 *                 tag follows the version (scripts/release-channel.ts):
 *                 a stable version goes to `latest`, a pre-mode version
 *                 (`1.0.0-rc.2`) to the tag in `.changeset/pre.json` (`rc`),
 *                 so `npm i @pyreon/core` keeps resolving to the last
 *                 stable release during a release-candidate series. Any
 *                 other prerelease is refused. The `release/**` snapshot
 *                 job passes `--tag next`; `--tag latest` with a
 *                 prerelease version is refused.
 */

import { writeFileSync } from 'node:fs'
import { appendFile, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PUBLISH_ATTEMPTS, PUBLISH_BACKOFF_MS, isTransientPublishError } from './publish-retry'
import { topoSortByWorkspaceDeps } from './publish-order'
import { runPool } from './run-pool'
import { classifyPublishFailure } from './publish-classify'
import { isReleaseRepository, RELEASE_REPOSITORY_URL } from './release-repository'
import { readPreState, resolvePublishTag, type PreState } from './release-channel'
import { publishedRange } from './publish-ranges'
import { missingPlatformPackages, platformPackages } from './platform-packages'
import { chainDefinedFor } from './heal-release-chain'
import {
  packageBuildsToLib,
  stripBunCondition,
  stripSrcFromFiles,
} from './strip-bun-condition'

const PACKAGES_DIR = join(import.meta.dirname, '..', 'packages')

// Pinned npm version for publishing. UNPINNED `bunx npm` floats to
// `npm@latest`, which is how the 0.42.0 native-binary release broke — a
// freshly-published npm shipped a `--provenance`-breaking regression and the
// release ran on the wrong side of that clock. An EXACT pin removes the drift;
// running via `bunx npm@<ver>` (not `npm install -g`) keeps npm's bundled deps
// (incl. `sigstore`, which `--provenance` needs) intact. 11.16.0 is the version
// that published the 0.42.0 JS packages with OIDC+provenance via bunx — proven.
// BUMP DELIBERATELY (not automatically) — a bump wants a dry-run publish
// rehearsal to verify before it reaches a real release. Keep in sync with the
// pin in `.github/workflows/release-native.yml`.
const NPM_PIN = '11.16.0'
const dryRun = process.argv.includes('--dry-run')
const otpArg = process.argv.find((a) => a.startsWith('--otp='))
const otp = otpArg?.split('=')[1]
// Bootstrap a SINGLE package. The first publish of a new scoped package cannot
// go through OIDC (a trusted publisher can only be attached to a package that
// already exists), so it has to be run by hand with a token — and the obvious
// hand-command, `bun publish` from the package directory, ships a manifest
// this script would have REWRITTEN: `workspace:*` dependencies left verbatim
// (`npm i` then hard-fails with EUNSUPPORTEDPROTOCOL — the 0.18.0 compiler
// incident), the `bun` export condition still pointing at `src/index.ts`, and
// `src/` still in `files`. Routing the bootstrap through this flag makes that
// first tarball identical in shape to every release that follows it.
const onlyArg = process.argv.find((a) => a.startsWith('--only='))
const only = onlyArg?.slice('--only='.length)
const tagFlagIndex = process.argv.indexOf('--tag')
const explicitTag = tagFlagIndex >= 0 ? process.argv[tagFlagIndex + 1] : undefined
// Read once. A malformed pre.json throws here, before any manifest is touched:
// a release must not guess which dist-tag it ships on.
const preState: PreState | null = readPreState(join(import.meta.dirname, '..'))

// Per-platform npm stub packages — published exclusively by
// .github/workflows/release-native.yml on tag push (the workflow downloads
// the platform-specific binary, drops it into the stub, and runs `npm
// publish` per cell). Skip them here to avoid duplicate-publish errors
// (npm rejects republishing the same version) and the deeper bug shape
// where this script would publish empty stubs (no binary inside) BEFORE
// the workflow's matrix even starts.
const PLATFORM_STUB_PACKAGES = new Set(platformPackages())

// Collect all package directories (packages/*/*)
const packageDirs: { path: string; name: string }[] = []
const categories = await readdir(PACKAGES_DIR, { withFileTypes: true })

for (const cat of categories.filter((d) => d.isDirectory())) {
  const subs = await readdir(join(PACKAGES_DIR, cat.name), { withFileTypes: true })
  for (const sub of subs.filter((d) => d.isDirectory())) {
    packageDirs.push({ path: join(PACKAGES_DIR, cat.name, sub.name), name: sub.name })
  }
}

const versionMap = new Map<string, string>()

for (const dir of packageDirs) {
  try {
    const pkg = JSON.parse(await readFile(join(dir.path, 'package.json'), 'utf-8'))
    if (pkg.name) versionMap.set(pkg.name, pkg.version)
  } catch {
    // skip directories without package.json
  }
}

// The 7 `@pyreon/compiler-<triple>` native stub packages live one level
// DEEPER (`packages/core/compiler/npm/<triple>`) than the `packages/*/*`
// discovery above, so they were absent from `versionMap`. Once PR #644
// started routing `optionalDependencies` through `resolveWorkspaceDeps()`
// (the right fix for the `workspace:^` leak), `@pyreon/compiler`'s
// optional deps had no resolvable version → `resolveWorkspaceDeps`
// hit `Cannot resolve @pyreon/compiler-darwin-arm64` and `process.exit(1)`
// MID-RELEASE, after ~N packages had already published (immutable
// partial release). These stubs are published by `release-native.yml`,
// not here (see PLATFORM_STUB_PACKAGES skip below) — but their versions
// MUST be known so the parent's `optionalDependencies` resolve to
// `X.Y.Z`. They version-lock to the parent via changesets.
const stubBase = join(PACKAGES_DIR, 'core', 'compiler', 'npm')

try {
  const stubDirs = (await readdir(stubBase, { withFileTypes: true })).filter((d) => d.isDirectory())
  for (const sub of stubDirs) {
    try {
      const pkg = JSON.parse(await readFile(join(stubBase, sub.name, 'package.json'), 'utf-8'))
      if (pkg.name) versionMap.set(pkg.name, pkg.version)
    } catch {
      // skip a stub dir without package.json
    }
  }
} catch {
  // npm/ dir absent (non-monorepo checkout) — nothing to add
}

// Collects failures into `errors` instead of `process.exit(1)`. The old
// exit-on-first-failure ran INSIDE the publish loop, so an unresolvable
// workspace dep on package N aborted AFTER 1..N-1 had already published
// (an immutable partial release — exactly what broke 0.19.0). Phase 1
// below resolves the whole set first and aborts as a batch before any
// `npm publish`, so a pre-detectable manifest problem can never leave a
// partial release.
function resolveWorkspaceDeps(
  deps: Record<string, string> | undefined,
  pkgName: string,
  errors: string[],
): Record<string, string> | undefined {
  if (!deps) return deps
  const resolved = { ...deps }
  for (const [name, range] of Object.entries(resolved)) {
    if (range.startsWith('workspace:')) {
      const version = versionMap.get(name)
      if (!version) {
        errors.push(
          `${pkgName}: cannot resolve workspace dependency "${name}" ` +
            `(no version found in the workspace) — range "${range}"`,
        )
        continue
      }
      resolved[name] = publishedRange(range, version)
    }
  }

  return resolved
}

// ── Signal-safe manifest restore ─────────────────────────────────────────────
//
// The publish loop REWRITES each package.json (resolving `workspace:` ranges to
// `X.Y.Z`) and restores it in a `finally`. A `finally` covers a thrown error —
// it does not cover the process being KILLED, and this script gets killed in
// ordinary circumstances: a cancelled CI job, a Ctrl-C, a step timeout.
//
// When that happens the working tree is left with resolved manifests, which is
// committable and wrong: `@pyreon/create-zero` would ship declaring
// `"@pyreon/tsconfig": "0.50.1"` instead of `workspace:*`, silently installing
// the REGISTRY copy instead of linking the workspace. Found exactly that way —
// a killed dry-run left one manifest rewritten and `loom-scan` caught it.
//
// Restores are SYNCHRONOUS: an async write queued from a signal handler is not
// guaranteed to flush before the process goes away, and a half-restored tree is
// the thing being prevented.
const openManifests = new Map<string, string>()
let restoring = false

function restoreOpenManifests(): void {
  if (restoring) return
  restoring = true
  for (const [path, original] of openManifests) {
    try {
      writeFileSync(path, original)
    } catch {
      // Best effort — report what could not be put back rather than throwing
      // from a signal handler, which would lose the remaining restores.
      console.error(`⚠️  could not restore ${path} — check \`git status\``)
    }
  }
  openManifests.clear()
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.on(signal, () => {
    restoreOpenManifests()
    // Re-raise with the conventional 128+n so callers see a real signal exit
    // rather than a masked success.
    process.exit(signal === 'SIGINT' ? 130 : signal === 'SIGTERM' ? 143 : 129)
  })
}

// Covers a throw that escapes the loop entirely (nothing else would run).
process.on('exit', restoreOpenManifests)

const failed: string[] = []
const published: string[] = []
const skipped: string[] = []
/**
 * Packages that 404'd on `npm publish` because they don't exist on npm
 * yet — the OIDC trusted-publisher chicken-and-egg constraint:
 * `id-token`-based publish requires the package to already exist on npm
 * with a Trusted Publisher attached. The very first publish of any new
 * scoped package can't go through OIDC and must be bootstrapped
 * manually with a classic npm token.
 *
 * Tracked SEPARATELY from `failed` so the release pipeline can:
 *   1. continue publishing the other packages cleanly,
 *   2. exit 0 (so changesets-action's `outputs.published === 'true'`
 *      gate fires, the umbrella `v<version>` tag pushes, and
 *      `release-native.yml` runs to publish native compiler binaries),
 *   3. surface the bootstrap-needed packages as a clear, actionable
 *      WARNING — not a release-blocking error.
 *
 * This is the systemic fix to the cascade failure observed on PR #1153's
 * release: 3 new packages (@pyreon/validate, @pyreon/primitives,
 * @pyreon/create-multiplatform) needed first-publish bootstrap, the
 * old behavior exited 1 on the first 404 → blocked the umbrella tag →
 * blocked release-native.yml → native binaries stuck at 0.24.2 on npm
 * even though the local source is at 0.26.x. Categorizing 404-on-PUT
 * as "needs manual bootstrap" (not a real failure) breaks the cascade.
 */
const needsBootstrap: string[] = []

// ── Phase 1 — resolve + validate EVERY manifest. No `npm publish`
// happens here. Skip logic (private / stub / already-published) is
// applied so the plan reflects exactly what Phase 2 will publish. Any
// deterministic manifest problem (unresolvable workspace dep, or a
// `workspace:` range surviving resolution) is COLLECTED, not exited on
// — Phase 1 reports every problem at once and aborts the whole release
// BEFORE a single package publishes. This is the structural guarantee
// that a pre-detectable failure can never leave an immutable partial
// release (the failure mode that broke 0.19.0 mid-loop).
type PlanEntry = {
  dirPath: string
  pkgPath: string
  raw: string
  pkg: { name: string; version: string }
  resolved: Record<string, unknown>
  /** npm dist-tag this version ships on — see scripts/release-channel.ts. */
  distTag: string
}

const plan: PlanEntry[] = []
const resolveErrors: string[] = []

// ── Registry pre-check, in parallel ──────────────────────────────────────────
//
// Every package asks npm whether its version is already published. That is 75
// network round-trips, and measured they run at 24-49% CPU — almost entirely
// waiting. Sequentially that is ~67s of dead time on `Release Build`, which at
// 449s is the longest job in CI and a required check.
//
// Hoisted here rather than parallelising the loop below: these are pure READS
// with no ordering between them, while the loop that consumes them has real
// sequencing (it builds the topo-sorted plan). Keeping the loop's logic
// untouched means this speedup cannot change what gets published.
//
// A failed lookup is indistinguishable from "not published" for our purposes —
// npm view exits non-zero for an absent version, which is exactly the case we
// want to publish. So a network error degrades to "attempt the publish", which
// npm itself will then reject; it never silently SKIPS a package.
const registryVersions = new Map<string, string>()
/** Does the package exist on npm at ANY version? `undefined` = lookup could not answer. */
const existsOnNpm = new Map<string, boolean | undefined>()

{
  const candidates = await Promise.all(
    packageDirs.map(async (dir) => {
      const pkgPath = join(dir.path, 'package.json')
      try {
        const pkg = JSON.parse(await readFile(pkgPath, 'utf-8'))
        if (pkg.private || !pkg.name || PLATFORM_STUB_PACKAGES.has(pkg.name)) return undefined
        return { key: dir.path, name: pkg.name as string, spec: `${pkg.name}@${pkg.version}` }
      } catch {
        return undefined
      }
    }),
  )
  const wanted = candidates.filter(
    (c): c is { key: string; name: string; spec: string } => c !== undefined,
  )
  const found = await runPool(
    wanted,
    async ({ spec }) => {
      const proc = Bun.spawn(['npm', 'view', spec, 'version'], {
        stdout: 'pipe',
        stderr: 'ignore',
      })
      const text = await new Response(proc.stdout).text()
      await proc.exited

      return text.trim()
    },
    // Latency-bound, so the limit is about being a good citizen to the registry
    // rather than about local cores.
    { concurrency: 10 },
  )
  wanted.forEach((w, i) => registryVersions.set(w.key, found[i] ?? ''))

  // Does the package EXIST on npm at all (any version)? This is a different
  // question from "is THIS version published", and it is the one that
  // disambiguates npm's 404-on-PUT — see `classifyPublishFailure`. An E404
  // from `npm view <name>` is a definitive "absent"; any other failure leaves
  // the answer `undefined` (unknown), which keeps the historical lenient
  // routing rather than failing a release on an unproven claim.
  const latest = await runPool(
    wanted,
    async ({ name }) => {
      const proc = Bun.spawn(['npm', 'view', name, 'version'], {
        stdout: 'pipe',
        stderr: 'pipe',
      })
      const [out, err] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
      ])
      await proc.exited
      if (out.trim()) return true
      if (/E404|404 Not Found/i.test(err)) return false

      return undefined
    },
    { concurrency: 10 },
  )
  wanted.forEach((w, i) => existsOnNpm.set(w.key, latest[i]))
}

for (const dir of packageDirs) {
  const pkgPath = join(dir.path, 'package.json')
  const raw = await readFile(pkgPath, 'utf-8')
  const pkg = JSON.parse(raw)
  if (pkg.private || !pkg.name) continue
  if (only && pkg.name !== only) continue
  if (PLATFORM_STUB_PACKAGES.has(pkg.name)) {
    console.log(`⏭️  ${pkg.name}@${pkg.version} — published by release-native.yml`)
    skipped.push(pkg.name)
    continue
  }

  // Answered by the parallel pre-check above; the decision is unchanged.
  if (registryVersions.get(dir.path) === pkg.version) {
    console.log(`⏭️  ${pkg.name}@${pkg.version} — already published`)
    skipped.push(pkg.name)
    continue
  }

  // Validate every selected manifest before Phase 2 can publish ANY package.
  // npm rejects missing or mismatched repository identity deterministically;
  // discovering that inside the publish loop creates an immutable partial release.
  if (!isReleaseRepository(pkg.repository)) {
    resolveErrors.push(
      `${pkg.name}: repository.url is missing or does not identify ${RELEASE_REPOSITORY_URL} — ` +
        `npm provenance rejects this metadata. Set repository.url to git+${RELEASE_REPOSITORY_URL}.git`,
    )
  }

  // The dist-tag is decided per version in Phase 1, so a prerelease with no
  // channel (or `--tag latest` on a prerelease) aborts the whole plan before
  // anything publishes — never 75 identical npm errors mid-release.
  let distTag = 'latest'
  try {
    distTag = resolvePublishTag(pkg.version, explicitTag, preState)
  } catch (err) {
    resolveErrors.push(`${pkg.name}@${pkg.version}: ${err instanceof Error ? err.message : String(err)}`)
  }

  const resolved = {
    ...pkg,
    // Strip the `bun` condition from `exports` AND `src` from `files`
    // at publish time. See `stripBunCondition` JSDoc for the full
    // rationale — eliminates the dual-resolution module-duplication
    // bug class at the source. Stripping `src` from `files` makes the
    // tarball lean (only `lib/` is reachable post-strip, so shipping
    // `src/` is pure waste) — but ONLY for a package that actually
    // builds to `lib/`. A source-shipping package (the Kotlin runtimes,
    // consumed as a Gradle `srcDir`) has `src/` as its product; see
    // `packageBuildsToLib`.
    ...(pkg.exports ? { exports: stripBunCondition(pkg.exports) } : {}),
    ...(pkg.files && packageBuildsToLib(pkg) ? { files: stripSrcFromFiles(pkg.files) } : {}),
    dependencies: resolveWorkspaceDeps(pkg.dependencies, pkg.name, resolveErrors),
    peerDependencies: resolveWorkspaceDeps(pkg.peerDependencies, pkg.name, resolveErrors),
    devDependencies: resolveWorkspaceDeps(pkg.devDependencies, pkg.name, resolveErrors),
    // `optionalDependencies` is the field that broke the 0.18.0 compiler
    // release (shipped as literal `"workspace:^"` → `npm i` hard-fails
    // with `EUNSUPPORTEDPROTOCOL`). Must be resolved too.
    optionalDependencies: resolveWorkspaceDeps(pkg.optionalDependencies, pkg.name, resolveErrors),
  }

  // Defense-in-depth: a `workspace:` range surviving into ANY dep field
  // (e.g. a new field added to package.json but not to the resolve list
  // above — exactly how `optionalDependencies` slipped through). Collect,
  // don't exit — batched + aborted in Phase 1 before any publish.
  for (const field of [
    'dependencies',
    'devDependencies',
    'peerDependencies',
    'optionalDependencies',
  ] as const) {
    const deps = resolved[field] as Record<string, string> | undefined
    if (!deps) continue
    for (const [name, range] of Object.entries(deps)) {
      if (typeof range === 'string' && range.startsWith('workspace:')) {
        resolveErrors.push(
          `${pkg.name}: unresolved \`workspace:\` range for ${name} in ` +
            `${field} ("${range}") — add ${field} to resolveWorkspaceDeps() ` +
            `in scripts/publish.ts`,
        )
      }
    }
  }

  plan.push({ dirPath: dir.path, pkgPath, raw, pkg, resolved, distTag })
}

if (resolveErrors.length > 0) {
  console.error(
    `\n✗ Refusing to publish — ${resolveErrors.length} manifest problem(s) ` +
      `detected BEFORE any package was published. ZERO packages published:\n`,
  )
  for (const e of resolveErrors) console.error(`  • ${e}`)
  console.error(
    `\nFix the above and re-run. publish.ts skips already-published ` +
      `versions, so a re-run resumes cleanly.`,
  )
  process.exit(1)
}

{
  const tags = [...new Set(plan.map((e) => e.distTag))]
  const versions = [...new Set(plan.map((e) => e.pkg.version))]
  console.log(
    `🏷️  ${plan.length} package(s) at ${versions.join(', ') || '(none)'} → npm dist-tag ${tags.join(', ') || '(none)'}` +
      (preState ? ` (changesets pre mode "${preState.tag}", ${preState.mode})` : ''),
  )
}

// ── The platform packages come first. `release.ts` waits for them; this is the
// lock for every other way to get here (a run by hand, the resume job). It
// stands before the first publish: a package on npm cannot be taken back.
//   - A dry run publishes nothing.
//   - `--only` is the first publish of one new package; for the compiler itself
//     they are needed all the same.
//   - A `release/**` snapshot has no platform packages (`chainDefinedFor`).
const compilerEntry = plan.find((entry) => entry.pkg.name === '@pyreon/compiler') ?? plan[0]
if (compilerEntry && !dryRun && (!only || only === '@pyreon/compiler') && chainDefinedFor(compilerEntry.pkg.version, preState)) {
  const { version } = compilerEntry.pkg
  const missing = await missingPlatformPackages(version)
  if (missing.length > 0) {
    console.error(
      `❌ Nothing was published. npm has no ${missing.join(', ')} at ${version}, and an install of @pyreon/compiler without them writes a broken lockfile. Let release-native.yml publish them first: re-run the failed jobs of its v${version} run, then run the release again.`,
    )
    process.exit(1)
  }
}

// ── Phase 2 — publish the fully-validated plan LEAF-FIRST. A package is
// published only AFTER every intra-workspace `@pyreon/*` package it depends
// on, so a dependent is never on npm asking for the exact version of a sibling
// that hasn't published yet (which made `bun install` unresolvable in the
// window — see scripts/publish-order.ts). Directory/alphabetical order was
// NOT dependency-safe (e.g. `@pyreon/feature` sorts before its dep
// `@pyreon/form`). Only `dependencies` + `peerDependencies` gate the order
// (install-time requirements); devDependencies are stripped from the tarball
// and never affect a consumer's resolution.
const planNames = new Set(plan.map((e) => e.pkg.name))
// Per package: the intra-PLAN workspace deps (being released this run) whose
// range must resolve at install time. Used by the dangling-constraint guard
// in the loop below.
const workspaceDepsOf = new Map<string, string[]>()

const publishOrder = topoSortByWorkspaceDeps(
  plan.map((entry) => {
    const r = entry.resolved as {
      dependencies?: Record<string, string>
      peerDependencies?: Record<string, string>
    }
    const deps = [...Object.keys(r.dependencies ?? {}), ...Object.keys(r.peerDependencies ?? {})]
    workspaceDepsOf.set(
      entry.pkg.name,
      deps.filter((d) => planNames.has(d)),
    )

    return { name: entry.pkg.name, deps, entry }
  }),
).map((node) => node.entry)

// Packages skipped because a workspace dep did NOT publish this run — see the
// guard at the top of the loop.
const blocked: string[] = []

// Phase 2 (continued). Every manifest here is guaranteed `workspace:`-free.
// Local manifest-resolution and repository-identity errors have already been
// rejected. Remaining registry/authorization failures are reported via
// `failed[]` + exit 1; a re-run resumes (skip-if-published).
/**
 * A bootstrap (`--only`) is the package's first publish: record its version
 * as the floor for manifest `since`, and resolve `since: 'next'` in its
 * manifest to it (npm now has those APIs at this version; the next Version PR
 * would stamp them with a later one). Never fails the publish, which has
 * already happened: a failure is printed with the command that does it by
 * hand. See scripts/first-published.ts.
 */
async function recordFirstPublish(name: string, version: string, pkgDir: string): Promise<void> {
  try {
    // Loaded here, not at the top: a release run (no `--only`) never loads the parser it pulls in.
    const { recordBootstrap } = await import('./first-published')
    const { recorded, rewritten } = recordBootstrap(join(import.meta.dirname, '..'), name, version, pkgDir)
    if (!recorded) return
    console.log(`📝 scripts/first-published.json: ${name} first published at ${recorded}`)
    for (const { file, count } of rewritten) console.log(`📝 ${file}: ${count} × since 'next' → '${recorded}'`)
    console.log('   Commit these (and run `bun run gen-docs` if a manifest changed) in a PR.')
  } catch (error) {
    console.warn(
      `⚠️  ${name} published, but recording its first version failed (${(error as Error).message}). Run: bun scripts/first-published.ts --record ${name} ${version}, and replace since: 'next' in its manifest with ${version}.`,
    )
  }
}

for (const { dirPath, pkgPath, raw, pkg, resolved, distTag } of publishOrder) {
  // Dangling-constraint guard. Topo order guarantees every workspace dep was
  // PROCESSED before this package — so if a dep landed in `failed` /
  // `needsBootstrap` / `blocked`, it is NOT (yet) on npm. Publishing this
  // package would ask for a version that can't resolve — the
  // exact failure the leaf-first order exists to prevent (which topo order
  // alone can't stop once a dep FAILS mid-run). Skip it instead; a re-run
  // after the dep is fixed/bootstrapped publishes it. Propagates transitively
  // (a blocked dep blocks its own dependents).
  const unmetDeps = (workspaceDepsOf.get(pkg.name) ?? []).filter(
    (d) => failed.includes(d) || needsBootstrap.includes(d) || blocked.includes(d),
  )
  if (unmetDeps.length > 0) {
    console.error(
      `⛔ Skipping ${pkg.name}@${pkg.version} — workspace dep(s) not published this run: ${unmetDeps.join(', ')}. Publishing would ask for a version that is not on npm. Fix/bootstrap the dep(s) and re-run.`,
    )
    blocked.push(pkg.name)
    continue
  }
  console.log(`📦 ${pkg.name}@${pkg.version} (${distTag})`)
  // Registered BEFORE the write: a kill between the two would otherwise leave
  // a rewritten manifest nothing knows to put back.
  openManifests.set(pkgPath, raw)
  await writeFile(pkgPath, `${JSON.stringify(resolved, null, 2)}\n`)

  try {
    const isCI = !!process.env.CI
    const args = ['bunx', `npm@${NPM_PIN}`, 'publish', '--access', 'public', '--ignore-scripts']
    // Provenance attests a real published artifact — it is meaningless for a
    // `--dry-run` (nothing is uploaded to attest) and requires an OIDC token
    // the dry-run gate (Release Build CI job) deliberately does NOT grant.
    // Gate it on a real publish so the dry-run stays auth-free.
    if (isCI && !dryRun) args.push('--provenance')
    if (otp) args.push(`--otp=${otp}`)
    if (dryRun) args.push('--dry-run')
    // Always explicit: npm's default is `latest`, which is right only for a
    // stable version, and npm 11 rejects a prerelease without `--tag`.
    args.push('--tag', distTag)
    // `pipe` (not `inherit`) so we can categorize npm errors as
    // "first-publish needs bootstrap" vs real failures. The captured
    // stderr is forwarded verbatim so the user still sees npm's full
    // output in CI logs (no loss of diagnostic info).
    // Retry TRANSIENT npm-side failures (see scripts/publish-retry.ts for the
    // classification and the release it would have saved). Never on --dry-run:
    // a dry run has no transient failure mode worth waiting 60 s on.
    let result: ReturnType<typeof Bun.spawnSync> = Bun.spawnSync(args, {
      cwd: dirPath,
      stdout: 'pipe',
      stderr: 'pipe',
    })
    let stdoutText = new TextDecoder().decode(result.stdout)
    let stderrText = new TextDecoder().decode(result.stderr)
    for (
      let attempt = 1;
      result.exitCode !== 0 &&
      !dryRun &&
      attempt < PUBLISH_ATTEMPTS &&
      isTransientPublishError(stderrText);
      attempt++
    ) {
      if (stderrText) process.stderr.write(stderrText)
      const wait = PUBLISH_BACKOFF_MS[attempt] ?? 0
      console.warn(
        `🔁 ${pkg.name}@${pkg.version} — transient npm error on attempt ${attempt}/${PUBLISH_ATTEMPTS}; retrying in ${wait / 1000}s`,
      )
      Bun.sleepSync(wait)
      result = Bun.spawnSync(args, { cwd: dirPath, stdout: 'pipe', stderr: 'pipe' })
      stdoutText = new TextDecoder().decode(result.stdout)
      stderrText = new TextDecoder().decode(result.stderr)
    }
    // Forward npm's output so CI logs / interactive runs still show it.
    if (stdoutText) process.stdout.write(stdoutText)
    if (stderrText) process.stderr.write(stderrText)

    if (result.exitCode !== 0) {
      // Categorize: already-published (skip), a genuine first-publish
      // bootstrap (warn, release continues), or a real failure (block).
      //
      // `existsOnNpm` is what makes npm's 404-on-PUT decidable — the same
      // message covers "package never existed" and "you may not publish to
      // this existing package". See `classifyPublishFailure`.
      const verdict = classifyPublishFailure(stderrText, existsOnNpm.get(dirPath))
      if (verdict.kind === 'alreadyPublished') {
        console.log(`⏭️  ${pkg.name}@${pkg.version} — ${verdict.reason}`)
        skipped.push(pkg.name)
      } else if (verdict.kind === 'needsBootstrap') {
        console.warn(`⚠️  ${pkg.name} ${verdict.reason}`)
        needsBootstrap.push(pkg.name)
      } else {
        console.error(`❌ Failed to publish ${pkg.name} — ${verdict.reason}`)
        failed.push(pkg.name)
      }
    } else {
      // Create the local git tag for this package@version. changesets/action
      // parses every `New tag: …` line below, populates outputs.published +
      // outputs.publishedPackages, AND issues `git push origin <name>@<ver>`
      // per parsed entry — expecting the local tag to already exist (this is
      // what `changeset publish` from the CLI does natively). Without the
      // local tag, push fails with `src refspec X does not match any`, the
      // changesets/action step exits non-zero, and the gated umbrella
      // GitHub Release step (which creates v<version> tag → release-native.yml)
      // silently skips. Skip the create if the tag already exists locally
      // (retried run, etc.) — push of an existing tag with the same target
      // is a no-op anyway. Annotated tag (-a -m) so it carries a timestamp
      // and a clear release message, matching the per-package tag style
      // `changesets/cli` emits.
      const tagName = `${pkg.name}@${pkg.version}`
      // Not under --dry-run: a dry run must be SIDE-EFFECT-FREE — `npm publish
      // --dry-run` exits 0, so this success branch runs for every package and
      // would otherwise mint real local tags for a release that never happened
      // (the Release Build CI job dry-runs this script on every push).
      if (!dryRun) {
        const exists = Bun.spawnSync(['git', 'tag', '-l', tagName], { stdout: 'pipe' })
        if (exists.stdout.toString().trim() === '') {
          Bun.spawnSync(['git', 'tag', '-a', tagName, '-m', `Release ${tagName}`])
        }
      }

      // Emit the line format changesets/action parses to populate
      // outputs.published + outputs.publishedPackages. The action's
      // src/run.ts matches /New tag:\s+(@[^/]+\/[^@]+|[^/]+)@([^\s]+)/
      // per-line; without this, outputs.published stays 'false' and the
      // umbrella GitHub Release step (gated on it) silently skips.
      console.log(`New tag: ${pkg.name}@${pkg.version}`)
      published.push(pkg.name)
      if (only && !dryRun) await recordFirstPublish(pkg.name, pkg.version, dirPath)
    }
  } finally {
    await writeFile(pkgPath, raw)
    openManifests.delete(pkgPath)
  }
}

console.log(
  `\n📊 Published: ${published.length}, Skipped: ${skipped.length}, Failed: ${failed.length}, Needs bootstrap: ${needsBootstrap.length}, Blocked (unmet dep): ${blocked.length}`,
)

// Publish-result manifest — the LOCAL source of truth for the post-publish
// chain (umbrella tag, GitHub Release, native build). The chain used to key on
// changesets/action's outputs, which are set only after the action's own
// per-package tag pushes — so one transient push failure erased the fact that
// 75 packages had published (the v0.50.0 hole). This file exists the moment
// publishing finishes, regardless of what happens to any step afterward;
// `heal-release-chain.ts` (if: always()) reads it and completes the chain
// without asking the registry. Written UNCONDITIONALLY — a partially-failed
// run's published packages still deserve their tags.
// NEVER on --dry-run: a dry-run's `npm publish --dry-run` exits 0, so
// `published[]` fills exactly as in a real release — a manifest written here
// would claim a publish that never happened, and phase 1 of the finalize step
// would tag HEAD for it. The absence of the file IS the dry-run signal.
if (!dryRun) {
  const anchorEntry = plan.find((e) => e.pkg.name === '@pyreon/core') ?? plan[0]
  await writeFile(
    'publish-result.json',
    `${JSON.stringify(
      {
        version: anchorEntry?.pkg.version ?? null,
        published,
        failed,
        needsBootstrap,
        blocked,
      },
      null,
      2,
    )}\n`,
  )
}

if (blocked.length > 0) {
  console.warn(
    `\n⛔ Skipped (a workspace dep did not publish this run — would ask for a version that is not on npm):`,
  )
  for (const name of blocked) console.warn(`   - ${name}`)
  console.warn('   Re-run the release after the blocking dep(s) are published/bootstrapped.')
}

// `needsBootstrap` is non-blocking — surface as a WARNING so the
// maintainer sees the actionable list, but exit 0 (or fall through to
// the real-failure check below). This keeps the umbrella tag step
// firing → release-native.yml runs → native binaries publish, even
// when a brand-new package needs manual bootstrap.
if (needsBootstrap.length > 0) {
  console.warn(`\n⚠️  Needs manual bootstrap (NOT release-blocking):`)
  for (const name of needsBootstrap) {
    console.warn(`   - ${name}`)
    // GitHub Actions annotation — shows on the RUN PAGE, not buried in the
    // 65-package log. 0.46.0 proved a console.warn-only skip is invisible:
    // @pyreon/rich-text was skipped from every release for 3 weeks unnoticed.
    console.log(
      `::warning title=First-publish bootstrap needed::${name} was NOT published — OIDC cannot create a package. Bootstrap it with 'bun scripts/publish.ts --only=${name}' (NOT a bare 'bun publish' — that ships workspace:* deps and src/), then add a Trusted Publisher on npmjs.com (GitHub Actions → pyreon/pyreon → release.yml).`,
    )
  }
  // Run-summary block (the Actions run's Summary tab) — same visibility goal.
  const summaryPath = process.env.GITHUB_STEP_SUMMARY
  if (summaryPath) {
    await appendFile(
      summaryPath,
      `\n## ⚠️ First-publish bootstrap needed (${needsBootstrap.length})\n\n` +
        needsBootstrap.map((n) => `- \`${n}\``).join('\n') +
        `\n\nOIDC trusted publishing cannot CREATE a package. One-time, per package:\n` +
        // NOT `${name}`: the loop variable is out of scope here, and a Node
        // script inheriting the DOM lib resolves the bare identifier to
        // `window.name` at typecheck and to a ReferenceError at runtime — a
        // crash reachable ONLY under Actions (`GITHUB_STEP_SUMMARY` is unset
        // locally), which failed the release step this block is documented as
        // non-blocking for.
        needsBootstrap
          .map((n) => `1. from the REPO ROOT: \`bun scripts/publish.ts --only=${n}\` (your npm auth)\n`)
          .join('') +
        `   Do NOT run a bare \`bun publish\` from the package directory — it skips\n` +
        `   this script's manifest rewrite, so the tarball ships \`workspace:*\`\n` +
        `   dependencies (\`npm i\` then fails with EUNSUPPORTEDPROTOCOL), the \`bun\`\n` +
        `   export condition pointing at src/, and src/ itself.\n` +
        `2. npmjs.com → package → Settings → add a Trusted Publisher (GitHub Actions, \`pyreon/pyreon\`, \`release.yml\`)\n\n` +
        `The post-publish \`check-published-state\` existence sweep fails until this is done.\n`,
    )
  }
  console.warn(
    '\n   For each, from the REPO ROOT: `bun scripts/publish.ts --only=<pkg>`\n' +
      '   (a bare `bun publish` skips the manifest rewrite — see above)',
  )
  console.warn('   with a classic npm token, then add a Trusted Publisher on npmjs.com')
  console.warn('   (GitHub Actions → pyreon/pyreon → release.yml, no environment).')
  console.warn('   Subsequent publishes go through OIDC like the rest of the suite.')
}

if (failed.length > 0) {
  console.error(`\n❌ Failed packages: ${failed.join(', ')}`)
  process.exit(1)
}

console.log('✅ Done')
