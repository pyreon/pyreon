/**
 * Publish-state verification — the structural fix for the silent-dead-release
 * class (v0.31.0: the version PR merged, the publish step died on a GHA OOM,
 * and npm `latest` silently stayed at 0.30.0 for a week — shipping users a
 * version missing HIGH-severity fixes, with no alarm anywhere).
 *
 * Compares the repo's fixed-group version against the npm dist-tag that
 * version ships on, for a set of SENTINEL packages (cheap — N registry
 * lookups, not 60). A stable version is compared with `latest`; a pre-mode
 * version (`1.0.0-rc.2`) with the pre-mode tag from `.changeset/pre.json`
 * (`rc`), because a release candidate never moves `latest`. Before the first
 * candidate of a series is published the tag does not exist yet; the lookup
 * then falls back to `latest`, which the repo version is ahead of — the
 * correct "not published yet" verdict. See scripts/release-channel.ts.
 *
 * Exit codes:
 *   0 — npm latest matches the last RELEASED repo version (or repo is ahead
 *       only by pending changesets, which is the normal between-releases state)
 *   1 — DEAD RELEASE: a `chore: version packages` commit landed but npm
 *       latest is ≥1 version behind the repo's package.json version → the
 *       publish step never completed. Loud, actionable failure.
 *       ALSO 1 — MISSING PACKAGE: a publishable package does not exist on npm
 *       at all (first-publish bootstrap pending). OIDC trusted publishing
 *       cannot CREATE a package, so publish.ts warn-and-skips it — correct for
 *       the release run, but 0.46.0 proved the skip is invisible in a 65-pkg
 *       log: @pyreon/rich-text was silently skipped from EVERY release for 3
 *       weeks while the docs advertised it (`npm install` never worked). The
 *       existence sweep turns that standing state into a red, actionable run.
 *   2 — registry/network error (warn, don't false-alarm)
 *
 * Wire-up:
 *   - last step of release.yml (post-publish verify — catches in-run failures;
 *     JS sentinels only, since native binaries publish later via the tag)
 *   - scheduled published-state.yml (daily — passes `--native` so it ALSO
 *     catches a native-binary cascade failure, by which time native has caught
 *     up on npm)
 *
 *   bun scripts/check-published-state.ts [--json] [--native] [--wait-for-publish]
 */
import { fileURLToPath } from 'node:url'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parsePublishResult } from './heal-release-chain'
import { REGISTRY_LOOKUP_CONCURRENCY, REGISTRY_VISIBILITY_TIMEOUT_MS, waitForRegistryVisibility } from './wait-for-registry'
import { compareSemver, DIST_TAG_RE, distTagFor, readPreState } from './release-channel'

export const SENTINELS = ['@pyreon/reactivity', '@pyreon/core', '@pyreon/zero'] as const

// Native compiler binaries publish in a SEPARATE workflow (release-native.yml,
// triggered by the `v<version>` tag) AFTER the JS packages — so the in-release
// post-publish check (release.yml) can NOT include them: they aren't on npm yet
// when it runs, and would false-fail. The DAILY scheduled check runs long after,
// when native has caught up, so it passes `--native` to ALSO guard the
// native-binary cascade (JS published, but the tag→native step failed or the tag
// never pushed — the historical skew class where `@pyreon/compiler-*` lagged a
// version behind). EVERY binary is a sentinel, not one representative: the
// release-native publish MATRIX is `fail-fast: false` per target, so one
// target can be a version behind while the others published — and on that
// platform `@pyreon/compiler`'s optionalDependency then resolves to a stale
// binary, i.e. the 3.7-8.9× slower JS fallback, silently. The set is READ from
// the parent package's `optionalDependencies` so a new target cannot be
// forgotten here (the one hand-maintained list this gate used to carry).
export const NATIVE_SENTINELS: readonly string[] = readNativeSentinels()

function readNativeSentinels(): string[] {
  const manifest = join(findRepoRoot(), 'packages', 'core', 'compiler', 'package.json')
  const pkg = JSON.parse(readFileSync(manifest, 'utf8')) as { optionalDependencies?: Record<string, string> }
  const names = Object.keys(pkg.optionalDependencies ?? {}).filter((n) => n.startsWith('@pyreon/compiler-'))
  if (names.length === 0) throw new Error(`[check-published-state] no @pyreon/compiler-* optionalDependencies in ${manifest}`)
  return names.sort()
}

/** Walk up from this script to the `.changeset/config.json` marker. */
function findRepoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url))
  for (let i = 0; i < 6; i++) {
    if (existsSync(join(dir, '.changeset', 'config.json'))) return dir
    dir = dirname(dir)
  }
  throw new Error('[check-published-state] repo root not found')
}

/**
 * The sentinel set to verify. `--native` adds the native compiler binary(ies)
 * — the daily scheduled run passes it (see the NATIVE_SENTINELS comment).
 */
export function resolveSentinels(includeNative: boolean): readonly string[] {
  return includeNative ? [...SENTINELS, ...NATIVE_SENTINELS] : SENTINELS
}

const repoRoot = new URL('..', import.meta.url).pathname

export function repoVersion(pkg: string, root: string = repoRoot): string {
  const [, name] = pkg.split('/')
  // Resolve via the workspace layout (packages/<cat>/<dir>) — read from the
  // sentinel's own package.json so we never trust a stale node_modules copy.
  const candidates = [
    `packages/core/${name}`,
    `packages/zero/${name}`,
    `packages/fundamentals/${name}`,
    `packages/tools/${name}`,
    `packages/ui-system/${name}`,
    // Native compiler binary stubs: `@pyreon/compiler-<target>` lives at
    // packages/core/compiler/npm/<target>, not packages/core/compiler-<target>.
    // (Harmless for non-native names — the path won't exist and the `p.name ===
    // pkg` guard below rejects any accidental match.)
    `packages/core/compiler/npm/${(name ?? '').replace(/^compiler-/, '')}`,
  ]
  for (const c of candidates) {
    try {
      const p = JSON.parse(readFileSync(join(root, c, 'package.json'), 'utf-8')) as {
        name: string
        version: string
      }
      if (p.name === pkg) return p.version
    } catch {
      /* try next */
    }
  }
  throw new Error(`[check-published-state] cannot locate ${pkg} in the workspace`)
}

/**
 * Every publishable (non-private) `@pyreon/*` package in the workspace —
 * `packages/<category>/<dir>/package.json`, two levels exactly. The native
 * compiler binary stubs live a level deeper (`packages/core/compiler/npm/<t>/`)
 * and are deliberately NOT enumerated: they publish via release-native.yml
 * AFTER the JS release, so an existence sweep during release.yml's post-publish
 * step would false-fail on them (same reasoning as the sentinel `--native` gate).
 */
/**
 * Every publishable package WITH its repo version — the input the lag sweep
 * needs. Same enumeration as `enumeratePublishable`, kept as one walk.
 */
export function enumeratePublishableVersions(
  root: string = repoRoot,
): Array<{ pkg: string; repo: string }> {
  const out: Array<{ pkg: string; repo: string }> = []
  const packagesDir = join(root, 'packages')
  for (const category of readdirSync(packagesDir)) {
    const catDir = join(packagesDir, category)
    let entries: string[]
    try {
      entries = readdirSync(catDir)
    } catch {
      continue
    }
    for (const dir of entries) {
      try {
        const p = JSON.parse(readFileSync(join(catDir, dir, 'package.json'), 'utf-8')) as {
          name?: string
          private?: boolean
          version?: string
        }
        if (p.name?.startsWith('@pyreon/') && p.private !== true && typeof p.version === 'string')
          out.push({ pkg: p.name, repo: p.version })
      } catch {
        /* no package.json at this level */
      }
    }
  }
  return out.sort((a, b) => a.pkg.localeCompare(b.pkg))
}

/**
 * The PARTIAL-RELEASE class: a package that EXISTS on npm but whose latest is
 * behind the version the repo has already cut. The sentinel check above sees
 * only 3-4 packages; this sees all of them. It is what the 0.51.0 release
 * needed — npm returned E422 (sigstore provenance verification) on four
 * native packages, a fifth was correctly blocked behind them, and for a month
 * the daily gate reported "OK 4/4 sentinels" while every fresh multiplatform
 * scaffold installed a 0.50.0 native compiler against a 0.51.0 core.
 */
export function classifyLag(
  sweep: ReadonlyArray<{ pkg: string; npm: string | null }>,
  repo: ReadonlyArray<{ pkg: string; repo: string }>,
): Array<{ pkg: string; repo: string; npm: string }> {
  const byPkg = new Map(repo.map((r) => [r.pkg, r.repo]))
  const out: Array<{ pkg: string; repo: string; npm: string }> = []
  for (const s of sweep) {
    const r = byPkg.get(s.pkg)
    if (s.npm === null || r === undefined) continue
    if (cmpSemver(r, s.npm) > 0) out.push({ pkg: s.pkg, repo: r, npm: s.npm })
  }
  return out.sort((a, b) => a.pkg.localeCompare(b.pkg))
}

export function enumeratePublishable(root: string = repoRoot): string[] {
  const names: string[] = []
  const packagesDir = join(root, 'packages')
  for (const category of readdirSync(packagesDir)) {
    const catDir = join(packagesDir, category)
    let entries: string[]
    try {
      entries = readdirSync(catDir)
    } catch {
      continue // not a directory
    }
    for (const dir of entries) {
      try {
        const p = JSON.parse(readFileSync(join(catDir, dir, 'package.json'), 'utf-8')) as {
          name?: string
          private?: boolean
        }
        if (p.name?.startsWith('@pyreon/') && p.private !== true) names.push(p.name)
      } catch {
        /* no package.json at this level — skip */
      }
    }
  }
  return names.sort()
}

/**
 * Pure classification for the existence sweep: packages whose npm lookup
 * returned null have NEVER been published — the first-publish-bootstrap class.
 */
export function classifyExistence(results: ReadonlyArray<{ pkg: string; npm: string | null }>): {
  absent: string[]
} {
  return { absent: results.filter((r) => r.npm === null).map((r) => r.pkg) }
}

/**
 * The npm package-name grammar (optionally scoped, lowercase, no leading
 * dot/underscore, one `/` only as the scope separator). Validated BEFORE a
 * name read from a local `package.json` is embedded in the registry URL —
 * the URL is then safe by construction (no `..`, `?`, `#`, or extra path
 * segments can reach `fetch`), which is what CodeQL `js/file-access-to-http`
 * flags on this file→network flow. Exported for the unit test.
 */
export const NPM_NAME_RE = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/

/** Only this checkout's successfully submitted packages receive a visibility grace. */
export function publicationVisibilityTargets(
  receipt: string | null,
  version: string,
  publishable: ReadonlyArray<{ pkg: string; repo: string }>,
): string[] {
  const result = parsePublishResult(receipt)
  if (!result || result.version !== version) return []
  const eligible = new Set(publishable.filter((p) => p.repo === version).map((p) => p.pkg))
  const failed = new Set(result.incomplete)
  return [...new Set(result.published)].filter((pkg) => eligible.has(pkg) && !failed.has(pkg))
}

/**
 * The version npm serves for `pkg` on the channel `tag`, or null when the
 * package has never been published. A non-`latest` tag that does not exist
 * yet (the first release candidate of a series is not out) falls back to
 * `latest`: the repo version is then ahead of it, which is the truth.
 */
export async function npmChannelVersion(
  pkg: string,
  tag: string,
  lookup: (pkg: string, tag: string, signal?: AbortSignal) => Promise<string | null> = npmDistTag,
  signal?: AbortSignal,
  /** Told which dist-tag the returned version came from (for messages). */
  onAnswer?: (tag: string) => void,
): Promise<string | null> {
  const v = await lookup(pkg, tag, signal)
  if (v !== null || tag === 'latest') {
    onAnswer?.(tag)
    return v
  }
  onAnswer?.('latest')
  return lookup(pkg, 'latest', signal)
}

async function npmDistTag(pkg: string, tag: string, signal?: AbortSignal): Promise<string | null> {
  if (!NPM_NAME_RE.test(pkg)) {
    throw new Error(
      `invalid npm package name read from a workspace package.json: ${JSON.stringify(pkg)}`,
    )
  }
  if (!DIST_TAG_RE.test(tag)) throw new Error(`invalid dist-tag ${JSON.stringify(tag)}`)
  const res = await fetch(`https://registry.npmjs.org/${pkg}/${tag}`, {
    headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(10_000)])
      : AbortSignal.timeout(10_000),
  })
  if (res.status === 404) return null // never published, or this dist-tag does not exist
  if (!res.ok) throw new Error(`registry HTTP ${res.status} for ${pkg}`)
  const body = (await res.json()) as { version?: string }
  return body.version ?? null
}

/**
 * Full semver precedence. It used to drop the prerelease suffix, which made
 * `1.0.0-rc.1` (repo) EQUAL `1.0.0-rc.0` (npm): an rc that never reached npm
 * passed as published, and `1.0.0-rc.0` compared equal to `1.0.0`.
 */
export const cmpSemver = compareSemver

if (import.meta.main) {
  const json = process.argv.includes('--json')
  const includeNative = process.argv.includes('--native')
  const sentinels = resolveSentinels(includeNative)
  // Outside the try: a prerelease version with no pre mode, or a malformed
  // pre.json, is a broken release state — exit 1 loudly, not 2 ("registry
  // unreachable, not failing").
  const preState = readPreState(repoRoot)
  const repoVersions = enumeratePublishableVersions()
  const tagOf = new Map(repoVersions.map((r) => [r.pkg, distTagFor(r.repo, preState)]))
  const tagFor = (pkg: string): string => tagOf.get(pkg) ?? distTagFor(repoVersion(pkg), preState)
  // Which dist-tag actually answered: `latest` while the rc tag does not exist yet.
  const answeredBy = new Map<string, string>()
  const npmLatest = (pkg: string, signal?: AbortSignal) =>
    npmChannelVersion(pkg, tagFor(pkg), npmDistTag, signal, (tag) => answeredBy.set(pkg, tag))
  const shownTag = (pkg: string): string => {
    const asked = tagFor(pkg)
    const got = answeredBy.get(pkg) ?? asked
    return got === asked ? asked : `${got} (no ${asked} tag yet)`
  }

  try {
    if (process.argv.includes('--wait-for-publish')) {
      const receiptPath = join(repoRoot, 'publish-result.json')
      const version = repoVersion('@pyreon/core')
      const targets = publicationVisibilityTargets(
        existsSync(receiptPath) ? readFileSync(receiptPath, 'utf8') : null,
        version,
        repoVersions,
      )
      // npm accepted native-cli@0.52.0 at 16:45:37, but its visibility
      // timestamp was 16:48:13. Verification at 16:45:48 falsely failed.
      // Wait only for accepted submissions, then perform the FULL gate below:
      // missing, failed and permanently lagging packages remain failures.
      const settled = await waitForRegistryVisibility(
        targets,
        async (pkg, signal) => {
          const latest = await npmLatest(pkg, signal)
          return latest !== null && cmpSemver(version, latest) <= 0
        },
        {
          onPending: (pending) => console.warn(
            `[check-published-state] npm is processing accepted publication(s); waiting up to ${REGISTRY_VISIBILITY_TIMEOUT_MS / 60_000}m: ${pending.join(', ')}`,
          ),
        },
      )
      if (settled.timedOut) {
        console.warn(
          `[check-published-state] npm visibility deadline expired for ${settled.pending.join(', ')}; running the full verification gate.`,
        )
      }
    }
    const results = await Promise.all(
      sentinels.map(async (pkg) => {
        const repo = repoVersion(pkg)
        const npm = await npmLatest(pkg)
        return { pkg, repo, npm }
      }),
    )

    // ── Existence sweep (the first-publish-bootstrap class) ───────────
    // Every publishable package must EXIST on npm. OIDC cannot create a
    // package, so publish.ts warn-and-skips first-publishes — correct for
    // the release run, but silent: 0.46.0 shipped with @pyreon/rich-text
    // (3 weeks of releases) and @pyreon/testing never on npm while the
    // docs advertised both. This sweep makes that a red, actionable run
    // wherever this script is wired (release.yml post-publish + the daily
    // published-state.yml).
    const all = enumeratePublishable()
    // Bounded concurrency + one retry: 65 simultaneous fetches to the npm
    // registry get ECONNRESET-throttled (observed live) — walk in pools of 8.
    const sweep: Array<{ pkg: string; npm: string | null }> = []
    for (let i = 0; i < all.length; i += REGISTRY_LOOKUP_CONCURRENCY) {
      const batch = all.slice(i, i + REGISTRY_LOOKUP_CONCURRENCY)
      sweep.push(
        ...(await Promise.all(
          batch.map(async (pkg) => {
            try {
              return { pkg, npm: await npmLatest(pkg) }
            } catch {
              await new Promise((r) => setTimeout(r, 500))
              return { pkg, npm: await npmLatest(pkg) } // retry once; throw → outer catch (exit 2)
            }
          }),
        )),
      )
    }
    // `--lag-json` is emitted FIRST: release.yml's resume-detect reads this
    // one stdout line to republish a partial release from the tag, and the
    // DEAD-RELEASE verdict below exits 1 — so an ENTIRELY dead release (the
    // case a resume is most needed for) used to print nothing and the resume
    // step read "registry lookup failed — not resuming".
    if (process.argv.includes('--lag-json')) {
      const lagNow = classifyLag(sweep, repoVersions)
      const repoNow = repoVersion('@pyreon/core')
      const current = lagNow.filter((l) => l.repo === repoNow)
      console.log(JSON.stringify({ version: current.length > 0 ? repoNow : '', packages: current.map((l) => l.pkg) }))
    }

    // DEAD-RELEASE detection: the repo's package.json version is only ever
    // bumped by a MERGED `chore: version packages` commit — i.e. a release
    // that was CUT. If npm latest is behind that version, the publish never
    // landed. (Repo == npm is the healthy released state; pending changesets
    // don't move package.json until versioning, so "work merged but not yet
    // versioned" still reports healthy here — that's `changeset status`'s
    // job, not this gate's.)
    const dead = results.filter((r) => r.npm !== null && cmpSemver(r.repo, r.npm!) > 0)
    const unpublished = results.filter((r) => r.npm === null)

    if (json) {
      console.warn(JSON.stringify({ results, dead, unpublished }, null, 2))
    }

    if (dead.length > 0) {
      console.error(
        `[check-published-state] DEAD RELEASE DETECTED — the repo carries a versioned release that npm never received:`,
      )
      for (const r of dead) {
        console.error(`  ${r.pkg}: repo=${r.repo} but npm ${shownTag(r.pkg)}=${r.npm}`)
      }
      console.error(
        `  A "chore: version packages" commit merged but the publish step did not complete.\n` +
          `  Users on npm are missing released fixes. Re-run the release workflow\n` +
          `  (scripts/publish.ts is idempotent — already-published versions are skipped),\n` +
          `  or cut the next release. See .agents/guides/ci/README.md "Release".`,
      )
      process.exit(1)
    }

    for (const r of unpublished) {
      console.warn(
        `[check-published-state] note: ${r.pkg} has never been published (first-publish bootstrap pending)`,
      )
    }
    console.warn(
      `[check-published-state] OK — npm ${tagFor(SENTINELS[0])} matches the released repo version (${results[0]?.repo}) for ${results.length - unpublished.length}/${results.length} sentinels${includeNative ? ' (incl. native compiler binary)' : ''}.`,
    )

    const { absent } = classifyExistence(sweep)
    // ── Lag sweep (the partial-release class) — over EVERY package ─────
    const lagging = classifyLag(sweep, repoVersions)
    if (json) console.warn(JSON.stringify({ lagging }, null, 2))
    // (`--lag-json` was already emitted above, before any verdict could exit.)
    if (lagging.length > 0) {
      console.error(
        `[check-published-state] PARTIAL RELEASE — ${lagging.length} package(s) exist on npm but lag the version the repo has cut:`,
      )
      for (const r of lagging) console.error(`  ${r.pkg}: repo=${r.repo} but npm ${shownTag(r.pkg)}=${r.npm}`)
      const version = lagging[0]!.repo
      console.error(
        `  The publish step of release ${version} did not complete for these packages\n` +
          `  Inspect the failed publish logs before choosing a recovery:\n` +
          `    - Transient 5xx/socket failures: release.yml can resume from v${version}\n` +
          `      after its tagged-manifest preflight passes: gh workflow run release.yml\n` +
          `    - E404/403: check npm permissions and the package's Trusted Publisher\n` +
          `      (GitHub Actions → pyreon/pyreon → release.yml).\n` +
          `    - E422 provenance verification is deterministic. Inspect repository\n` +
          `      metadata in the TAGGED manifests. A tag missing that metadata cannot\n` +
          `      be repaired by changes on main or replaying it; cut a new release\n` +
          `      with corrected metadata instead.`,
      )
      console.error(
        `::error title=Partial release ${version}::${lagging.map((r) => r.pkg).join(', ')} lag on npm`,
      )
    }
    if (absent.length > 0) {
      console.error(
        `[check-published-state] MISSING PACKAGE(S) — publishable in the repo but do not exist on npm (first-publish bootstrap pending):`,
      )
      for (const pkg of absent) {
        console.error(`  - ${pkg}`)
        console.error(
          `::warning title=First-publish bootstrap needed::${pkg} is not on npm — OIDC cannot create a package. Bootstrap it from the REPO ROOT with 'bun scripts/publish.ts --only=${pkg}' (with your npm auth), then add a Trusted Publisher on npmjs.com (GitHub Actions → pyreon/pyreon → release.yml). A bare 'bun publish' would ship workspace:* deps and src/.`,
        )
      }
      console.error(
        `  OIDC trusted publishing cannot CREATE a package. One-time manual fix per package:\n` +
          `    1. from the REPO ROOT: bun scripts/publish.ts --only=<pkg>   (classic/granular npm token or npm login)\n` +
          `       NOT a bare \`bun publish\` from the package directory: that skips the\n` +
          `       manifest rewrite every release publish applies, so the tarball would\n` +
          `       carry \`workspace:*\` dependencies (\`npm i\` fails with\n` +
          `       EUNSUPPORTEDPROTOCOL), the \`bun\` export condition pointing at src/,\n` +
          `       and untransformed src/ files.\n` +
          `    2. on npmjs.com → the package → Settings → add a Trusted Publisher\n` +
          `       (GitHub Actions, repo pyreon/pyreon, workflow release.yml, no environment)\n` +
          `  Subsequent releases publish it via OIDC like the rest of the suite.`,
      )
      process.exit(1)
    }
    if (lagging.length > 0) process.exit(1)
    console.warn(
      `[check-published-state] existence + lag sweep OK — all ${all.length} publishable packages exist on npm at the repo version.`,
    )
  } catch (err) {
    console.error(`[check-published-state] registry/lookup error (not failing):`, err)
    process.exit(2)
  }
}
