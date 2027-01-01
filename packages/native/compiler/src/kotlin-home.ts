// Where the kotlinc install keeps its jars. Node built-ins only: the
// compiler's warm daemon (kotlin-daemon.ts) and the repo's pre-push hook
// (scripts/pre-push-plan.ts) both read it, so there is ONE answer to "which
// kotlinc install is this" — two copies had already drifted (the hook's did
// not follow a wrapper script and did not check for the stdlib).

import { execFileSync } from 'node:child_process'
import { accessSync, constants, existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'

/** The env var that names the kotlinc install home (the directory holding `lib/kotlin-compiler.jar`). */
export const KOTLIN_HOME_ENV = 'KOTLIN_HOME'

/** The jars the warm compiler needs from the install. */
const REQUIRED_JARS = ['kotlin-compiler.jar', 'kotlin-stdlib.jar'] as const

export interface KotlinLibSearch {
  /** The install's `lib/` directory, or null when no candidate holds both jars. */
  lib: string | null
  /** Every `lib/` directory looked at, in order — what a "not found" message names. */
  searched: string[]
  /** `kotlinc` as found on PATH (before symlinks are resolved), or null when it is not on PATH. */
  kotlinc: string | null
  /** The value of `KOTLIN_HOME` the search used, or null when unset. */
  kotlinHome: string | null
}

/**
 * The first `kotlinc` on PATH, or null. Resolved in-process on POSIX (no
 * `which` spawn, so it works on a PATH without /usr/bin too).
 */
function kotlincOnPath(): string | null {
  if (process.platform === 'win32') {
    try {
      const found = execFileSync('where', ['kotlinc'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      })
        .trim()
        .split('\n')[0]

      return found ? found.trim() : null
    } catch {
      return null
    }
  }
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!dir) continue
    const candidate = join(dir, 'kotlinc')
    try {
      accessSync(candidate, constants.X_OK)
      if (statSync(candidate).isFile()) return candidate
    } catch {
      // Not here; keep looking.
    }
  }

  return null
}

/**
 * Find the kotlinc install's `lib/`. Candidates, in order:
 *
 * 1. `$KOTLIN_HOME/lib`.
 * 2. Beside the RESOLVED `kotlinc` (symlinks followed): `<bin>/../lib` — the
 *    distribution zip (`kotlinc/bin/kotlinc`, `kotlinc/lib/`), SDKMAN, the
 *    ubuntu runner image's `/usr/share/kotlinc` — and `<bin>/../libexec/lib`,
 *    Homebrew's layout (`<cellar>/bin/kotlinc` is a wrapper, the real install
 *    is `<cellar>/libexec`).
 * 3. Any `<home>/bin/kotlinc` a wrapper SCRIPT names (Homebrew's wrapper execs
 *    `<cellar>/libexec/bin/kotlinc`; so do hand-written shims).
 *
 * A candidate counts only when it holds both `kotlin-compiler.jar` and
 * `kotlin-stdlib.jar`. `options` replace the environment for tests.
 */
export function findKotlinLib(
  options: { kotlinHome?: string | undefined; kotlinc?: string | null } = {},
): KotlinLibSearch {
  const kotlinHome = ('kotlinHome' in options ? options.kotlinHome : process.env[KOTLIN_HOME_ENV]) || null
  const kotlinc = 'kotlinc' in options ? (options.kotlinc ?? null) : kotlincOnPath()
  const candidates: string[] = []
  if (kotlinHome) candidates.push(join(kotlinHome, 'lib'))
  if (kotlinc) {
    let script = kotlinc
    try {
      script = realpathSync(kotlinc)
    } catch {
      // A dangling link: the layout candidates below still name where it pointed.
    }
    const bin = dirname(script)
    candidates.push(resolve(bin, '..', 'lib'), resolve(bin, '..', 'libexec', 'lib'))
    try {
      for (const m of readFileSync(script, 'utf8').matchAll(/(\/[^\s"']+)\/bin\/kotlinc\b/g)) {
        candidates.push(join(m[1]!, 'lib'))
      }
    } catch {
      // Unreadable (or binary) launcher; the layout candidates still apply.
    }
  }
  const searched = [...new Set(candidates)]
  const lib = searched.find((c) => REQUIRED_JARS.every((j) => existsSync(join(c, j)))) ?? null

  return { lib, searched, kotlinc, kotlinHome }
}

/** The install's `lib/` directory, or null (see `findKotlinLib`). */
export function kotlinLibDir(): string | null {
  return findKotlinLib().lib
}

/** The install home (the parent of its `lib/`), or null (see `findKotlinLib`). */
export function kotlinHomeDir(): string | null {
  const { lib } = findKotlinLib()
  return lib ? dirname(lib) : null
}

/**
 * One line saying what was looked for, where, and how to fix it — for a
 * search that found nothing.
 */
export function kotlinLibNotFound(search: KotlinLibSearch): string {
  const where = search.searched.length > 0 ? search.searched.join(', ') : '(no candidate directory)'
  const from = [
    `${KOTLIN_HOME_ENV}=${search.kotlinHome ?? '(unset)'}`,
    `kotlinc on PATH: ${search.kotlinc ?? '(none)'}`,
  ].join(', ')

  return `${REQUIRED_JARS.join(' + ')} not found in ${where} (${from}); set ${KOTLIN_HOME_ENV} to the kotlinc install directory whose lib/ holds kotlin-compiler.jar`
}

/** The first `x.y.z` in a version string, or null. */
function semver(text: string): string | null {
  return /\b(\d+\.\d+\.\d+)\b/.exec(text)?.[1] ?? null
}

/**
 * The Kotlin version of the install that holds `lib`, from its `build.txt`
 * (`2.3.21-release-298`; the distribution zip and Homebrew's `libexec` both
 * ship it beside `lib/`). Null when there is no readable `build.txt`.
 */
export function kotlinInstallVersion(lib: string): string | null {
  try {
    return semver(readFileSync(join(dirname(lib), 'build.txt'), 'utf8'))
  } catch {
    return null
  }
}

/**
 * Why the jars in `lib` must not serve the daemon, or null when they may.
 *
 * `KOTLIN_HOME` wins over the `kotlinc` on PATH, so the jars can belong to a
 * different Kotlin than the `kotlinc -version` that keys the verdict cache: a
 * verdict compiled by one compiler would be stored under another's version.
 * A mismatch is refused; an install or a version string without a readable
 * version cannot be compared and is allowed.
 */
export function kotlinVersionMismatch(lib: string, kotlincVersion: string): string | null {
  const install = kotlinInstallVersion(lib)
  const onPath = semver(kotlincVersion)
  if (install === null || onPath === null || install === onPath) return null

  return `the jars in ${lib} are Kotlin ${install} but kotlinc reports ${onPath}; set ${KOTLIN_HOME_ENV} to the install kotlinc runs from (or unset it)`
}
