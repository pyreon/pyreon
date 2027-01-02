/**
 * The real OkHttp jars that `run-kotlin-tests.ts` runs `PyreonHttpOkHttpTest.kt` with: one set per supported major.
 *
 * Every jar is pinned by sha256 and looked up in this order:
 *   1. the Gradle cache (a machine that has built an Android app with that version),
 *   2. `~/.cache/pyreon-dl/okhttp-<version>/`, where a download is kept,
 *   3. Maven Central, then Google's mirror of it. Only with `PYREON_REQUIRE_NATIVE_VALIDATE=1` (CI): a local test run
 *      never downloads anything by itself.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

interface Jar {
  group: string
  artifact: string
  version: string
  sha256: string
}

/** The JVM artifacts. An Android app on 5.x gets `okhttp-android`, which holds the same request code. */
export const OKHTTP_SETS: { version: string; jars: Jar[] }[] = [
  {
    version: '4.12.0',
    jars: [
      {
        group: 'com.squareup.okhttp3',
        artifact: 'okhttp',
        version: '4.12.0',
        sha256: 'b1050081b14bb7a3a7e55a4d3ef01b5dcfabc453b4573a4fc019767191d5f4e0',
      },
      {
        group: 'com.squareup.okio',
        artifact: 'okio-jvm',
        version: '3.6.0',
        sha256: '67543f0736fc422ae927ed0e504b98bc5e269fda0d3500579337cb713da28412',
      },
    ],
  },
  {
    version: '5.5.1',
    jars: [
      {
        group: 'com.squareup.okhttp3',
        artifact: 'okhttp-jvm',
        version: '5.5.1',
        sha256: '4039527bd1f2e40b66e20b0e52c689cf56074b938ea02678141495f5160f1047',
      },
      {
        group: 'com.squareup.okio',
        artifact: 'okio-jvm',
        version: '3.18.1',
        sha256: 'b97b640557a650d15411f2be29aef558c4e422a83653cb18ba494311dbed18be',
      },
    ],
  },
]

const MIRRORS = [
  'https://repo1.maven.org/maven2',
  'https://maven-central.storage-download.googleapis.com/maven2',
]

const matches = (path: string, sha256: string): boolean =>
  createHash('sha256').update(readFileSync(path)).digest('hex') === sha256

function inGradleCache(jar: Jar): string | undefined {
  const dir = join(
    homedir(),
    '.gradle/caches/modules-2/files-2.1',
    jar.group,
    jar.artifact,
    jar.version,
  )
  if (!existsSync(dir)) return undefined
  return readdirSync(dir)
    .map((hash) => join(dir, hash, `${jar.artifact}-${jar.version}.jar`))
    .find((path) => existsSync(path) && matches(path, jar.sha256))
}

/**
 * One try to get `target` from `url`. `curl` writes a file with a name of its own, and only one with the pinned sum gets
 * the name `target`: nobody reads half a file or a wrong one. Every other file is deleted.
 */
export function fetchPinned(url: string, sha256: string, target: string): boolean {
  const part = `${target}.${process.pid}`
  try {
    mkdirSync(dirname(target), { recursive: true })
    execFileSync('curl', ['-fsSL', '--max-time', '60', '-o', part, url], { stdio: 'pipe' })
    if (matches(part, sha256)) {
      renameSync(part, target)
      return true
    }
    console.warn(`[okhttp-jars] wrong sha256: ${url}`)
  } catch (error) {
    console.warn(`[okhttp-jars] ${String(error)}`)
  } finally {
    rmSync(part, { force: true })
  }
  return false
}

async function download(jar: Jar, target: string): Promise<string | undefined> {
  const path = `${jar.group.replaceAll('.', '/')}/${jar.artifact}/${jar.version}/${jar.artifact}-${jar.version}.jar`
  for (let round = 0; round < 3; round++) {
    if (MIRRORS.some((mirror) => fetchPinned(`${mirror}/${path}`, jar.sha256, target))) return target
    await new Promise((resolve) => setTimeout(resolve, 5_000 * (round + 1)))
  }
  return undefined
}

/** The paths of a set's jars, or the names of those that are not there. */
export async function resolveJars(
  jars: readonly Jar[],
  mayDownload: boolean,
): Promise<{ paths: string[]; missing: string[] }> {
  const paths: string[] = []
  const missing: string[] = []
  for (const jar of jars) {
    const name = `${jar.artifact}-${jar.version}.jar`
    const kept = join(homedir(), '.cache/pyreon-dl', `okhttp-${jars[0]?.version}`, name)
    const found =
      inGradleCache(jar) ??
      (existsSync(kept) && matches(kept, jar.sha256) ? kept : undefined) ??
      (mayDownload ? await download(jar, kept) : undefined)
    if (found === undefined) missing.push(name)
    else paths.push(found)
  }
  return { paths, missing }
}
