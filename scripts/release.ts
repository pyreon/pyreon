/**
 * `bun run release`: publish the version this repository carries, the platform
 * packages of `@pyreon/compiler` first (why: `platform-packages.ts`).
 *
 *   1. The tag `v<version>` goes on this checkout, and `release-native.yml`
 *      builds and publishes the platform packages from it. Not always on the
 *      version commit: when something held that back, the release goes out from
 *      the commit that fixed it (0.59.0). Always a commit of `main`, because
 *      what is built from the tag cannot be taken back.
 *   2. The JavaScript packages are built meanwhile.
 *   3. Five minutes after npm can install every platform package, `publish.ts`
 *      runs.
 *
 * Three more cases end without publishing:
 *   - npm has a newer version, because this is an old run started again. To
 *     publish would move `latest` back. Exit 1.
 *   - The tag is on another commit (`main` went on since). The `Resume partial
 *     release` job of `release.yml` publishes from the tag. Exit 0.
 *   - A platform package is still missing after `WAIT_MS`. Exit 1, and nothing
 *     is on npm that a user can get. `release-native.yml` starts `release.yml`
 *     again as soon as it has published all of them.
 *
 * So a tag does not mean "released": npm and the GitHub Release do.
 */

import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { npmChannelVersion, repoVersion, SENTINELS } from './check-published-state'
import { ensureNativeRun, ensureUmbrellaTag, validateReleaseVersion } from './heal-release-chain'
import { canInstall, missingPlatformPackages, withRetries } from './platform-packages'
import { compareSemver, distTagFor, readPreState } from './release-channel'
import { waitForRegistryVisibility } from './wait-for-registry'

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * The binaries of the ten releases from 0.51.0 to 0.59.1 took 3 to 19 minutes.
 * The `Release` job needs a `timeout-minutes` above this, the build and the
 * publish (about 14 minutes) together.
 */
export const WAIT_MS = 25 * 60_000

/**
 * npm's package lists may be cached for five minutes (`max-age=300`), so an
 * install elsewhere can still get the list without the newest platform package.
 */
export const CACHE_MS = 5 * 60_000

export interface ReleaseSteps {
  /** The newest version npm has on the dist-tag `version` goes to; null when it has none. */
  newest(): Promise<string | null>
  /** Platform packages npm cannot install yet. */
  missing(): Promise<string[]>
  /** The commit `v<version>` points at on origin, or null without a tag. */
  taggedCommit(): string | null
  head(): string
  /** Is `commit` on `main`? */
  onMain(commit: string): boolean
  tag(commit: string): Promise<void>
  startPlatformBuild(): Promise<void>
  build(): number
  /** Waits for `packages`; returns those still missing. */
  waitFor(packages: string[]): Promise<string[]>
  /** Waits `CACHE_MS`. */
  letCachesExpire(): Promise<void>
  publish(): number
}

export async function release(version: string, steps: ReleaseSteps): Promise<number> {
  const newest = await steps.newest()
  if (newest !== null && compareSemver(newest, version) > 0) {
    console.error(`::error title=${version} is not published::npm already has ${newest}. Publishing ${version} now would make it the version users get. Nothing was tagged or published.`)
    return 1
  }

  const missing = await steps.missing()
  const tagged = steps.taggedCommit()
  const head = steps.head()

  if (tagged === null) {
    if (!steps.onMain(head)) {
      console.error(
        `::error title=${version} is not released::${head.slice(0, 10)} is not a commit of origin/main, and a release goes out from main only. Nothing was tagged or published.`,
      )
      return 1
    }
    await steps.tag(head)
  }
  if (missing.length > 0) await steps.startPlatformBuild()

  if (tagged !== null && tagged !== head) {
    console.log(
      `::notice title=${version} is published from its tag::This checkout is ${head.slice(0, 10)}, v${version} is ${tagged.slice(0, 10)}. The "Resume partial release" job publishes from the tag when npm has the platform packages.`,
    )
    return 0
  }

  const built = steps.build()
  if (built !== 0) return built

  const late = missing.length > 0 ? await steps.waitFor(missing) : []
  if (late.length > 0) {
    console.error(
      `::error title=${version} is not published::npm has no ${late.join(', ')} at ${version}, and without ${late.length === 1 ? 'it' : 'them'} an install of @pyreon/compiler writes a broken lockfile. Nothing was published. Re-run the failed jobs of the "Release Native Binaries" run of v${version}: it starts this workflow again when all platform packages are out. If they cannot pass, merge the fix with a changeset: the next version PR brings the next number, and v${version} stays a tag without a release.`,
    )
    return 1
  }
  if (missing.length > 0) await steps.letCachesExpire()

  return steps.publish()
}

/** The newest version on the dist-tag of `version`. More than one package is asked, because the newer release may be half out. */
async function newestOnNpm(version: string): Promise<string | null> {
  const tag = distTagFor(version, readPreState(REPO_ROOT))
  const found = await Promise.all(SENTINELS.map((pkg) => withRetries(() => npmChannelVersion(pkg, tag))))

  return found.filter((v) => v !== null).sort(compareSemver).at(-1) ?? null
}

const run = (command: string, args: string[]): number =>
  spawnSync(command, args, { cwd: REPO_ROOT, stdio: 'inherit' }).status ?? 1

function git(...args: string[]): string {
  const r = spawnSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`[Pyreon] git ${args.join(' ')} failed: ${r.stderr}`)

  return r.stdout.trim()
}

if (import.meta.main) {
  const version = validateReleaseVersion(repoVersion('@pyreon/core'))
  if (version === null) throw new Error('[Pyreon] @pyreon/core has no release version')
  const tag = `v${version}`

  process.exitCode = await release(version, {
    newest: () => newestOnNpm(version),
    missing: () => missingPlatformPackages(version),
    // An annotated tag has a second line, `<tag>^{}`, with the commit.
    taggedCommit: () => git('ls-remote', 'origin', `refs/tags/${tag}`, `refs/tags/${tag}^{}`).split('\n').pop()?.split('\t')[0] || null,
    head: () => git('rev-parse', 'HEAD'),
    onMain: (commit) => spawnSync('git', ['merge-base', '--is-ancestor', commit, 'origin/main'], { cwd: REPO_ROOT }).status === 0,
    tag: (commit) => ensureUmbrellaTag(tag, commit),
    startPlatformBuild: () => ensureNativeRun(tag),
    build: () => run('bun', ['scripts/build-batched.ts']),
    waitFor: async (packages) => {
      const seen = await waitForRegistryVisibility(
        packages,
        async (pkg, signal) => {
          try {
            return await canInstall(pkg, version, fetch, signal)
          } catch (error) {
            // A failed lookup is not an answer: ask again until the time is up.
            console.warn((error as Error).message)
            return false
          }
        },
        { timeoutMs: WAIT_MS, intervalMs: 20_000, onPending: (left) => console.log(`waiting for npm to have ${left.join(', ')}`) },
      )

      return seen.pending
    },
    letCachesExpire: () => {
      console.log('npm has the platform packages; publishing in five minutes, when no cache holds an older list')

      return new Promise((resolve) => setTimeout(resolve, CACHE_MS))
    },
    publish: () => run('bun', ['run', 'scripts/publish.ts']),
  })
}
