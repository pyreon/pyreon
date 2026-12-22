// vitest globalSetup: run-wide toolchain state, created once in the main vitest
// process before any worker forks, so what it publishes through `process.env`
// is inherited by every test file process (`pool: 'forks'` starts a fresh
// process per file).
//
// - Warm Kotlin compilers, one per worker. Each worker attaches to the JVM its
//   `VITEST_POOL_ID` names; the JVM start and the cold first compile are paid
//   once per worker slot instead of once per file. See kotlin-daemon.ts for the
//   transport and the fallback contract — a run where this cannot start is
//   exactly the run without it: each worker tries its own daemon, then plain
//   `kotlinc`.
// - One Swift module cache for the run (`SWIFT_MODULE_CACHE_ENV`, see
//   `swiftModuleCache` in validate.ts): Foundation's and SwiftUI's Clang
//   modules are built once per run instead of once per check. Removed when
//   the run ends, however it ends (teardown, exit or a signal), so no run
//   reads another's and an interrupted run leaves nothing behind.

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { TestProject } from 'vitest/node'
import { JAVA_ENV, resolveJava } from '../../../runtime-kotlin/scripts/java-runtime'
import { onProcessEnd } from '../exit-cleanup'
import { SHARED_SPOOL_ENV, startSharedKotlinDaemons } from '../kotlin-daemon'
import { kotlinLibDir } from '../kotlin-home'
import { KOTLIN_COMPOSE_STUBS } from '../kotlin-stubs'
import { isKotlincAvailable, kotlincVersionForDaemon, SWIFT_MODULE_CACHE_ENV } from '../validate'

export default function setup(project: TestProject): () => void {
  // Resolve the JDK once for the whole run: every test file is a fresh process, and the last-resort lookup (asking
  // kotlinc which JVM it runs on) starts a JVM. Inherited through the env, like the daemon spools below.
  if (process.env[JAVA_ENV] === undefined) process.env[JAVA_ENV] = resolveJava() ?? ''
  const teardown: Array<() => void> = []
  const stop = (): void => {
    for (const t of teardown.splice(0).reverse()) t()
  }
  if (process.env.PYREON_SKIP_NATIVE_VALIDATE === '1') return stop

  if (process.env[SWIFT_MODULE_CACHE_ENV] === undefined) {
    const moduleCache = mkdtempSync(join(tmpdir(), 'pyreon-swift-module-cache-'))
    process.env[SWIFT_MODULE_CACHE_ENV] = moduleCache
    let removed = false
    const remove = (): void => {
      if (removed) return
      removed = true
      delete process.env[SWIFT_MODULE_CACHE_ENV]
      rmSync(moduleCache, { recursive: true, force: true })
    }
    // Vitest answers SIGINT / SIGTERM with process.exit(), so the teardown
    // below never runs on Ctrl-C or the pre-push time cap; without this the
    // cache (66 MB for Foundation + SwiftUI) stayed behind. Same contract as
    // the daemon spools (spawnDaemon). Both paths remove it at most once.
    const release = onProcessEnd(remove)
    teardown.push(() => {
      release()
      remove()
    })
  }

  if (process.env.PYREON_KOTLIN_DAEMON === '0' || !isKotlincAvailable()) return stop
  // The RESOLVED worker count: 1 under `--no-file-parallelism`, else the
  // config's `maxWorkers` or a `--maxWorkers` override.
  const workers = Math.max(1, project.config.maxWorkers)
  const started = startSharedKotlinDaemons(
    workers,
    kotlincVersionForDaemon(),
    KOTLIN_COMPOSE_STUBS,
    150_000,
  )
  if ('reason' in started) {
    process.stderr.write(
      `[pyreon] kotlin daemon not started for this run: ${started.reason}. Each Kotlin check starts its own kotlinc JVM (seconds per check instead of ~0.1 s).\n`,
    )
    return stop
  }
  // One line that says the warm path is in use, so a run's output answers
  // "is the daemon running?" without reading the process table.
  process.stderr.write(
    `[pyreon] kotlin daemon: ${started.spools.length} warm compiler JVM(s) for ${workers} worker(s), jars from ${kotlinLibDir() ?? '?'}\n`,
  )
  if (started.shortfall !== undefined) {
    process.stderr.write(
      `[pyreon] ${started.spools.length} of ${workers} kotlin daemons running — ${started.shortfall}; the remaining workers share\n`,
    )
  }
  process.env[SHARED_SPOOL_ENV] = started.spools.join(delimiter)
  teardown.push(() => {
    started.stop()
    delete process.env[SHARED_SPOOL_ENV]
  })

  return stop
}
