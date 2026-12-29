// The two reporters native-device.yml leans on:
//
//   scripts/native-ios-uitest.ts — counted, targeted XCUITest retries. Before it,
//   `-retry-tests-on-failure -test-iterations 3` re-ran the WHOLE suite for one
//   failed test (run 43120354638: 28 → 56 → 84 test results, +18 macOS minutes)
//   and a retry that passed left no trace.
//
//   scripts/native-android-connected-failures.ts — names the failed instrumented
//   tests, which `gradle connectedCheck` never prints (runs 43195120647,
//   43171644513).
//
//   scripts/native-gradle.sh — retries a failed dependency DOWNLOAD and only
//   that, with a warning per attempt (run 43158195101 went red on "Could not
//   resolve org.jetbrains.kotlin:kotlin-gradle-plugin").

import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { collectFailures, parseClassReport } from '../../../../../scripts/native-android-connected-failures'
import { parseTestResults, report, runSuite, withAction } from '../../../../../scripts/native-ios-uitest'

const done = (cls: string, name: string, status: 'passed' | 'failed', s = '1.000') =>
  `Test Case '-[AppUITests.${cls} ${name}]' ${status} (${s} seconds).`

/** A fake xcodebuild: `plan[i]` is the output + exit code of the i-th invocation. */
function fakeExec(plan: Array<{ code: number; output: string }>) {
  const calls: string[][] = []
  const exec = async (argv: string[]) => {
    calls.push(argv)
    const step = plan[calls.length - 1]
    if (!step) throw new Error(`unexpected xcodebuild call #${calls.length}: ${argv.join(' ')}`)
    return step
  }
  return { calls, exec }
}

const COMMAND = ['xcodebuild', 'test', '-project', 'App.xcodeproj', '-scheme', 'App']
const run = (plan: Array<{ code: number; output: string }>, extra: { maxRetriedTests?: number } = {}) => {
  const fake = fakeExec(plan)
  const outcome = runSuite({
    command: COMMAND,
    results: '/r/app',
    maxAttempts: 3,
    maxRetriedTests: extra.maxRetriedTests ?? 5,
    exec: fake.exec,
    log: () => {},
  })
  return { fake, outcome }
}

describe('parseTestResults', () => {
  it('reads module, class, method, status and duration', () => {
    const r = parseTestResults(
      [done('Suite', 'test_a', 'passed', '12.345'), 'noise', done('Other', 'test_b', 'failed', '0.5')].join('\n'),
    )
    expect(r).toEqual([
      { id: 'AppUITests/Suite/test_a', status: 'passed', seconds: 12.345 },
      { id: 'AppUITests/Other/test_b', status: 'failed', seconds: 0.5 },
    ])
  })

  it('reads a skipped test as skipped, never as failed', () => {
    // The two lines xcodebuild printed on run 43217949673 for a deliberate XCTSkip.
    const out = [
      "Test Case '-[AppUITests.Suite test_geo]' started.",
      "Test Case '-[AppUITests.Suite test_geo]' skipped (0.212 seconds).",
    ].join('\n')
    expect(parseTestResults(out, true)).toEqual([{ id: 'AppUITests/Suite/test_geo', status: 'skipped', seconds: 0.212 }])
  })

  it('does not infer a crash unless asked to', () => {
    expect(parseTestResults("Test Case '-[AppUITests.Suite test_x]' started.")).toEqual([])
  })

  it('counts a test that started and never finished as failed', () => {
    const r = parseTestResults(
      [done('Suite', 'test_a', 'passed'), "Test Case '-[AppUITests.Suite test_crash]' started."].join('\n'),
      true,
    )
    expect(r.find((t) => t.id.endsWith('test_crash'))).toEqual({
      id: 'AppUITests/Suite/test_crash',
      status: 'failed',
      seconds: 0,
    })
  })
})

describe('withAction', () => {
  it('swaps only the action word', () => {
    expect(withAction(COMMAND, 'build-for-testing')).toEqual([
      'xcodebuild',
      'build-for-testing',
      '-project',
      'App.xcodeproj',
      '-scheme',
      'App',
    ])
  })
  it('rejects a command without the test action', () => {
    expect(() => withAction(['xcodebuild', 'build'], 'x')).toThrow(/must contain the `test` action/)
  })
})

describe('runSuite', () => {
  it('builds once and tests once when everything passes', async () => {
    const { fake, outcome } = run([
      { code: 0, output: '' },
      { code: 0, output: [done('S', 'test_a', 'passed'), done('S', 'test_b', 'passed')].join('\n') },
    ])
    const out = await outcome
    expect(out.ok).toBe(true)
    expect(out.retried.size).toBe(0)
    expect(fake.calls.map((c) => c[1])).toEqual(['build-for-testing', 'test-without-building'])
    expect(fake.calls[1]).toContain('/r/app.xcresult')
    expect(fake.calls[1]!.some((a) => a.startsWith('-only-testing:'))).toBe(false)
  })

  it('passes a green run that contains skipped tests, and lists the skips', async () => {
    const { fake, outcome } = run([
      { code: 0, output: '' },
      {
        code: 0,
        output: [
          done('S', 'test_a', 'passed'),
          "Test Case '-[AppUITests.S test_geo]' started.",
          "Test Case '-[AppUITests.S test_geo]' skipped (0.212 seconds).",
        ].join('\n'),
      },
    ])
    const out = await outcome
    expect(out.ok).toBe(true)
    expect(fake.calls).toHaveLength(2)
    const { annotations, summary } = report('app', out)
    expect(annotations).toEqual([])
    expect(summary).toContain('2 tests (1 skipped)')
    expect(summary).toContain('- skipped: `AppUITests/S/test_geo`')
  })

  it('trusts a zero exit code over a test that started and printed no result', async () => {
    const { outcome } = run([
      { code: 0, output: '' },
      { code: 0, output: "Test Case '-[AppUITests.S test_quiet]' started." },
    ])
    expect((await outcome).ok).toBe(true)
  })

  it('re-runs ONLY the failed test, in its own result bundle, and reports the retry', async () => {
    const { fake, outcome } = run([
      { code: 0, output: '' },
      {
        code: 65,
        output: [done('S', 'test_a', 'passed'), done('S', 'test_flaky', 'failed'), done('S', 'test_c', 'passed')].join(
          '\n',
        ),
      },
      { code: 0, output: done('S', 'test_flaky', 'passed') },
    ])
    const out = await outcome
    expect(out.ok).toBe(true)
    expect([...out.retried]).toEqual([['AppUITests/S/test_flaky', 2]])
    expect(fake.calls).toHaveLength(3)
    const retry = fake.calls[2]!
    expect(retry.filter((a) => a.startsWith('-only-testing:'))).toEqual(['-only-testing:AppUITests/S/test_flaky'])
    expect(retry).toContain('/r/app-attempt2.xcresult')

    const { annotations, summary } = report('app', out)
    expect(annotations).toEqual([
      '::warning::app: RETRIED AppUITests/S/test_flaky: failed, then passed on attempt 2. A flake, or a race worth a fix.',
    ])
    expect(summary).toContain('| `AppUITests/S/test_flaky` | retried, passed on attempt 2 |')
    expect(summary).toContain('3 tests (0 skipped)')
  })

  it('fails, naming the test, when it fails every attempt', async () => {
    const failing = { code: 65, output: done('S', 'test_broken', 'failed') }
    const { fake, outcome } = run([{ code: 0, output: '' }, failing, failing, failing])
    const out = await outcome
    expect(out.ok).toBe(false)
    expect(out.reason).toBe('failed-every-attempt')
    expect(out.failed).toEqual(['AppUITests/S/test_broken'])
    expect(fake.calls).toHaveLength(4)
    expect(report('app', out).annotations).toEqual([
      '::error::app: FAILED AppUITests/S/test_broken on every one of 3 attempt(s).',
    ])
  })

  it('does not retry a broad failure', async () => {
    const { fake, outcome } = run(
      [
        { code: 0, output: '' },
        { code: 65, output: ['a', 'b', 'c'].map((n) => done('S', `test_${n}`, 'failed')).join('\n') },
      ],
      { maxRetriedTests: 2 },
    )
    const out = await outcome
    expect(out.ok).toBe(false)
    expect(out.reason).toBe('broad-failure')
    expect(out.failed).toHaveLength(3)
    expect(fake.calls).toHaveLength(2)
  })

  it('never retries a build failure', async () => {
    const { fake, outcome } = run([{ code: 65, output: '' }])
    const out = await outcome
    expect(out).toMatchObject({ ok: false, reason: 'build-failed' })
    expect(fake.calls).toHaveLength(1)
    expect(report('app', out).annotations[0]).toMatch(/build-for-testing failed/)
  })

  it('re-runs the suite, counted, when a run fails without naming a test', async () => {
    const { fake, outcome } = run([
      { code: 0, output: '' },
      { code: 65, output: '' }, // the runner never attached
      { code: 0, output: done('S', 'test_a', 'passed') },
    ])
    const out = await outcome
    expect(out.ok).toBe(true)
    expect([...out.retried]).toEqual([['<suite>', 2]])
    expect(fake.calls[2]!.some((a) => a.startsWith('-only-testing:'))).toBe(false)
  })

  it('keeps the same targets when a targeted retry dies without naming a test', async () => {
    const { fake, outcome } = run([
      { code: 0, output: '' },
      { code: 65, output: done('S', 'test_flaky', 'failed') },
      { code: 65, output: '' },
      { code: 0, output: done('S', 'test_flaky', 'passed') },
    ])
    const out = await outcome
    expect(out.ok).toBe(true)
    expect([...out.retried]).toEqual([['AppUITests/S/test_flaky', 3]])
    expect(fake.calls[3]!.filter((a) => a.startsWith('-only-testing:'))).toEqual([
      '-only-testing:AppUITests/S/test_flaky',
    ])
  })

  it('is not a pass when xcodebuild exits non-zero with every named test green', async () => {
    const red = { code: 65, output: done('S', 'test_a', 'passed') }
    const { outcome } = run([{ code: 0, output: '' }, red, red, red])
    const out = await outcome
    expect(out.ok).toBe(false)
    expect(out.failed).toEqual(['<suite>'])
  })
})

// The markup Gradle 9.8.2 wrote for run 43195120647 (native-tasks-android).
const CLASS_REPORT = `<h1>Class com.pyreon.TasksAppInstrumentedTest</h1>
<div id="tab0" class="tab">
<h2>Failed tests</h2>
<div class="test">
<a name="hostedEditorsRoundTrip"></a>
<h3 class="failures">hostedEditorsRoundTrip</h3>
<span class="code">
<pre>androidx.compose.ui.test.ComposeTimeoutException: Condition still not satisfied after 15000 ms
	at androidx.compose.ui.test.AndroidComposeUiTestEnvironment$AndroidComposeUiTestImpl.waitUntil(ComposeUiTest.android.kt:901)
	at com.pyreon.TasksAppInstrumentedTest.hostedEditorsRoundTrip(TasksAppInstrumentedTest.kt:538)
</pre>
</span>
</div>
<div class="test">
<h3 class="failures">second</h3>
<span class="code">
<pre>java.lang.AssertionError: expected &lt;1&gt; &amp; got &quot;2&quot;
</pre>
</span>
</div>
</div>
<td class="failures">failed (1m17.72s)</td>`

describe('android-connected-failures', () => {
  it('names each failed test with the head of its own trace', () => {
    const f = parseClassReport(CLASS_REPORT)
    expect(f.map((x) => `${x.className}.${x.test}`)).toEqual([
      'com.pyreon.TasksAppInstrumentedTest.hostedEditorsRoundTrip',
      'com.pyreon.TasksAppInstrumentedTest.second',
    ])
    expect(f[0]!.trace).toContain('Condition still not satisfied after 15000 ms')
    expect(f[0]!.trace).toContain('TasksAppInstrumentedTest.kt:538')
    expect(f[0]!.trace).not.toContain('AssertionError')
    expect(f[1]!.trace).toBe('java.lang.AssertionError: expected <1> & got "2"')
  })

  it('finds nothing in a green class report', () => {
    expect(parseClassReport('<h1>Class com.pyreon.Ok</h1><td class="success">passed (2.000s)</td>')).toEqual([])
  })

  it('walks every native-*-android report tree and skips index pages', () => {
    const root = mkdtempSync(join(tmpdir(), 'pyreon-connected-'))
    const dir = join(root, 'examples/native-tasks-android/app/build/reports/androidTests/connected/debug')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'com.pyreon.TasksAppInstrumentedTest.html'), CLASS_REPORT)
    writeFileSync(join(dir, 'index.html'), CLASS_REPORT)
    mkdirSync(join(root, 'examples/native-tasks-ios'), { recursive: true })
    const all = collectFailures(root)
    expect(all).toHaveLength(2)
    expect(all[0]!.report).toBe(
      'examples/native-tasks-android/app/build/reports/androidTests/connected/debug/com.pyreon.TasksAppInstrumentedTest.html',
    )
  })
})

describe('collectFailures — the one-directory layout', () => {
  it('also reads examples/native-<app>/android report trees (a host that carries settings.gradle.kts)', () => {
    const root = mkdtempSync(join(tmpdir(), 'pyreon-connected-single-'))
    mkdirSync(join(root, 'examples/native-counter/android'), { recursive: true })
    writeFileSync(join(root, 'examples/native-counter/android/settings.gradle.kts'), '')
    const dir = join(root, 'examples/native-counter/android/app/build/reports/androidTests/connected/debug')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'com.pyreon.CounterInstrumentedTest.html'), CLASS_REPORT)
    const all = collectFailures(root)
    expect(all.length).toBeGreaterThan(0)
    expect(all[0]!.report).toBe(
      'examples/native-counter/android/app/build/reports/androidTests/connected/debug/com.pyreon.CounterInstrumentedTest.html',
    )
  })
})

// #5124: the Android nightly restored the dependency store as an exact hit and still fetched a plugin marker
// from the network. Two suspects are closed here: a store saved by a failed job (and never saved again, because
// an exact hit skips the save), and a key that did not name the Gradle version its metadata format belongs to.
describe('the Gradle dependency store in the workflows', () => {
  const workflow = (name: string) => readFileSync(resolve(import.meta.dirname, '../../../../../.github/workflows', name), 'utf8')
  const KEY = /key: gradle-deps-\$\{\{ runner\.os \}\}-g\$\{\{ env\.GRADLE_VERSION \}\}-\$\{\{ hashFiles\(/g
  // The device lane's Android shards keep one store each (see native-macos-lane.test.ts).
  const SHARD_KEY = /key: gradle-deps-\$\{\{ runner\.os \}\}-g\$\{\{ env\.GRADLE_VERSION \}\}-\$\{\{ matrix\.shard \}\}-\$\{\{ hashFiles\(/g
  const RESTORE_PREFIX = 'gradle-deps-${{ runner.os }}-g${{ env.GRADLE_VERSION }}-\n'

  it('is saved only by a job that succeeded', () => {
    const device = workflow('native-device.yml')
    const save = device.slice(device.indexOf('- name: Save Gradle dependency cache (main only)'))
    expect(save.split('\n')[1]).toBe("        if: success() && github.ref == 'refs/heads/main' && steps.gradle-cache.outputs.cache-hit != 'true'")
  })

  it('is used without the network when it was saved for exactly these Gradle files', () => {
    const device = workflow('native-device.yml')
    const at = device.indexOf('- name: Choose between the store alone and the network\n')
    const step = device.slice(at, device.indexOf('\n      # No bun tarball-store', at))
    expect(step).toContain('EXACT_HIT: ${{ steps.gradle-cache.outputs.cache-hit }}\n')
    expect(at).toBeGreaterThan(device.indexOf('id: gradle-cache\n'))
    expect(at).toBeLessThan(device.indexOf('bash "$GITHUB_WORKSPACE/scripts/native-gradle.sh"'))

    const script = step.slice(step.indexOf('run: |\n') + 'run: |\n'.length).replace(/^ {10}/gm, '')
    const run = (hit: string) => {
      const home = mkdtempSync(join(tmpdir(), 'pyreon-gradle-home-'))
      const { status, stdout } = spawnSync('bash', ['-e', '-c', script], { encoding: 'utf8', env: { ...process.env, HOME: home, EXACT_HIT: hit } })
      const file = join(home, '.gradle/init.d/store-only.init.gradle.kts')

      return { status, lines: stdout.trim().split('\n'), init: existsSync(file) ? readFileSync(file, 'utf8') : undefined }
    }
    expect(run('true')).toEqual({
      status: 0,
      lines: [expect.stringMatching(/^::notice::Gradle modules: from the restored store alone/)],
      init: 'gradle.startParameter.isOffline = true\n',
    })
    for (const miss of ['false', '']) {
      expect(run(miss)).toEqual({ status: 0, lines: [expect.stringMatching(/^::notice::Gradle modules: from the network/)], init: undefined })
    }
  })

  // A version the key does not see would leave an exact hit without the module, on every run after it.
  it('is keyed on every file of an app that can name a version', () => {
    const device = workflow('native-device.yml')
    const globs = [...device.matchAll(/hashFiles\(('examples\/native-[^)]+)\)/g)].map((m) => [...m[1]!.matchAll(/'([^']+)'/g)].map((g) => g[1]!))
    expect(globs).toHaveLength(2)
    expect(globs[0]).toEqual(globs[1])
    const patterns = globs[0]!.map((g) => new RegExp(`^${g.replaceAll('.', '\\.').replaceAll('**/', '(?:.+/)?').replace(/(?<!\))\*/g, '[^/]*')}$`))
    const root = resolve(import.meta.dirname, '../../../../..')
    const files = spawnSync('git', ['ls-files', 'examples/native-*'], { cwd: root, encoding: 'utf8' }).stdout.split('\n')
    const named = files.filter((f) => /\/android\//.test(f) && /\.gradle(?:\.kts)?$|\.toml$|\.properties$|\.lockfile$|\/buildSrc\//.test(f))
    expect(named.length).toBeGreaterThan(20)
    expect(named.filter((f) => !patterns.some((p) => p.test(f)))).toEqual([])
    // Offline, `1.+` would stay at the version the store happens to hold.
    expect(named.filter((f) => /:[\d.]*\+"|latest\.(?:release|integration)|-SNAPSHOT"/.test(readFileSync(join(root, f), 'utf8')))).toEqual([])
  })

  it('is keyed on the Gradle version wherever it is restored or saved', () => {
    expect(workflow('native-device.yml').match(SHARD_KEY)).toHaveLength(2)
    expect(workflow('scaffold-gradle.yml').match(KEY)).toHaveLength(1)
    for (const name of ['native-device.yml', 'scaffold-gradle.yml']) {
      const text = workflow(name)
      expect(text).toContain(RESTORE_PREFIX)
      expect(text).not.toContain('gradle-deps-${{ runner.os }}-${{ hashFiles(')
      expect(text).toMatch(/GRADLE_VERSION: '\d+\.\d+(\.\d+)?'/)
    }
  })
})

describe('native-gradle.sh', () => {
  const SCRIPT = resolve(import.meta.dirname, '../../../../../scripts/native-gradle.sh')

  /** Put a fake `gradle` first on PATH: attempt N prints `outputs[N-1]` and exits `codes[N-1]`. */
  function runWithFakeGradle(outputs: string[], codes: number[], env: Record<string, string> = {}, storeOnly = false) {
    const dir = mkdtempSync(join(tmpdir(), 'pyreon-gradle-'))
    const initFile = join(dir, 'init.d/store-only.init.gradle.kts')
    mkdirSync(join(dir, 'init.d'))
    if (storeOnly) writeFileSync(initFile, 'gradle.startParameter.isOffline = true\n')
    const counter = join(dir, 'count')
    writeFileSync(counter, '0')
    outputs.forEach((o, i) => writeFileSync(join(dir, `out-${i + 1}`), o))
    writeFileSync(
      join(dir, 'gradle'),
      `#!/usr/bin/env bash\nn=$(( $(cat "${counter}") + 1 ))\necho "$n" > "${counter}"\ncat "${dir}/out-$n"\ncodes=(${codes.join(' ')})\nexit "\${codes[$((n-1))]}"\n`,
    )
    chmodSync(join(dir, 'gradle'), 0o755)
    // A fake `curl` for the repository probe: answers by host, and records each URL it was asked for.
    writeFileSync(
      join(dir, 'curl'),
      `#!/usr/bin/env bash\nfor a in "$@"; do url="$a"; done\necho "$url" >> "${dir}/probed"\ncase "$url" in *dl.google.com*) printf 404;; *repo.maven.apache.org*) printf 429;; *) exit 28;; esac\n`,
    )
    chmodSync(join(dir, 'curl'), 0o755)
    // A fake `sleep`, so the real back-off can be asserted without waiting for it.
    writeFileSync(join(dir, 'sleep'), `#!/usr/bin/env bash\necho "$1" >> "${dir}/slept"\n`)
    chmodSync(join(dir, 'sleep'), 0o755)
    const r = spawnSync('bash', [SCRIPT, 'assembleDebug', '--stacktrace'], {
      encoding: 'utf8',
      // spawnSync blocks the event loop, so vitest's own timeout cannot fire.
      timeout: 15_000,
      env: { ...process.env, PYREON_ALLOW_KOTLIN_WARNINGS: '', PATH: `${dir}:${process.env.PATH}`, PYREON_GRADLE_RETRY_SLEEP: '0', PYREON_GRADLE_PROBE: '0', GRADLE_USER_HOME: dir, ...env },
    })
    const probed = existsSync(join(dir, 'probed')) ? readFileSync(join(dir, 'probed'), 'utf8').trim().split('\n') : []

    const slept = existsSync(join(dir, 'slept')) ? readFileSync(join(dir, 'slept'), 'utf8').trim().split('\n') : []

    return { status: r.status, stdout: r.stdout, calls: Number(readFileSync(counter, 'utf8')), probed, slept, offline: existsSync(initFile) }
  }

  const RESOLVE_FAILURE = [
    "A problem occurred configuring root project 'PyreonTodoMVC'.",
    "> Could not resolve all artifacts for configuration 'classpath'.",
    '   > Could not resolve org.jetbrains.kotlin:kotlin-gradle-plugin:2.4.21.',
  ].join('\n')

  it('runs gradle once when it succeeds', () => {
    const r = runWithFakeGradle(['BUILD SUCCESSFUL in 2s'], [0])
    expect(r).toMatchObject({ status: 0, calls: 1 })
    expect(r.stdout).not.toContain('::warning::')
  })

  it('retries a dependency download failure and reports the attempt', () => {
    const r = runWithFakeGradle([RESOLVE_FAILURE, 'BUILD SUCCESSFUL in 2s'], [1, 0])
    expect(r).toMatchObject({ status: 0, calls: 2 })
    expect(r.stdout).toContain(
      "::warning::gradle assembleDebug --stacktrace: dependency download failed on attempt 1 of 5 (Could not resolve all artifacts for configuration 'classpath'.); retrying in 0s",
    )
  })

  // A plugin MARKER that cannot be fetched is reported differently: Gradle words it in lower case inside the
  // plugin-not-found message, so the pattern above missed it and #5096's Android job failed in 13 s with no retry
  // (twice) while a main run in the same minute, on the same dependency cache, resolved the same plugin.
  const PLUGIN_RESOLVE_FAILURE = [
    "Build file '/w/examples/native-todomvc/android/build.gradle.kts' line: 13",
    '* What went wrong:',
    "Plugin [id: 'org.jetbrains.kotlin.plugin.serialization', version: '2.4.21', apply: false] was not found in any of the following sources:",
    "- Plugin Repositories (could not resolve plugin artifact 'org.jetbrains.kotlin.plugin.serialization:org.jetbrains.kotlin.plugin.serialization.gradle.plugin:2.4.21')",
  ].join('\n')

  it('retries a plugin artifact that could not be resolved', () => {
    const r = runWithFakeGradle([PLUGIN_RESOLVE_FAILURE, 'BUILD SUCCESSFUL in 2s'], [1, 0])
    expect(r).toMatchObject({ status: 0, calls: 2 })
    expect(r.stdout).toContain('dependency download failed on attempt 1 of 5')
  })

  // What Gradle prints offline for a module the store does not hold.
  const STORE_LACKS_MODULE = [
    "Execution failed for task ':app:compileDebugKotlin'.",
    "> Could not resolve all files for configuration ':app:debugCompileClasspath'.",
    '      > No cached version of com.google.code.gson:gson:2.11.0 available for offline mode.',
  ].join('\n')

  it('keeps a job that builds from the store off the network', () => {
    expect(runWithFakeGradle(['BUILD SUCCESSFUL in 2s'], [0], {}, true)).toMatchObject({ status: 0, calls: 1, offline: true })
  })

  // The Android plugin installs a missing SDK part online only.
  const SDK_PART_MISSING = ["Failed to find target with hash string 'android-37.0' in: /usr/local/lib/android/sdk", 'Failed to find Build Tools revision 36.0.0'].map(
    (reason) => `Could not determine the dependencies of task ':app:compileDebugJavaWithJavac'.\n> ${reason}`,
  )

  it('goes online at once, for the rest of the job, when a module or an SDK part is missing', () => {
    for (const missing of [STORE_LACKS_MODULE, PLUGIN_RESOLVE_FAILURE, ...SDK_PART_MISSING]) {
      const r = runWithFakeGradle([missing, 'BUILD SUCCESSFUL in 2s'], [1, 0], { PYREON_GRADLE_PROBE: '1' }, true)
      expect(r).toMatchObject({ status: 0, calls: 2, offline: false, slept: [], probed: [] })
      expect(r.stdout).toContain('::warning::gradle assembleDebug --stacktrace: something is missing offline (')
    }
  })

  it('still has five attempts with the network after that', () => {
    const r = runWithFakeGradle([STORE_LACKS_MODULE, ...Array(5).fill(PLUGIN_RESOLVE_FAILURE)], [1, 1, 1, 1, 1, 1], {}, true)
    expect(r).toMatchObject({ status: 1, calls: 6, offline: false })
    expect(r.stdout).toContain('still failing after 5 attempt(s)')
  })

  it('stays offline when the build fails for another reason', () => {
    const r = runWithFakeGradle(["e: Foo.kt:3:1 Unresolved reference 'bar'.\n> Task :app:compileDebugKotlin FAILED"], [1], {}, true)
    expect(r).toMatchObject({ status: 1, calls: 1, offline: true })
  })

  // The nightlies of 2026-12-13 and 2026-12-19 failed three attempts inside 75 s on this marker and left no
  // trace of what the repositories had answered.
  it('doubles the wait between attempts: 30, 60, 120 and 240 s', () => {
    const r = runWithFakeGradle(Array(4).fill(PLUGIN_RESOLVE_FAILURE).concat('BUILD SUCCESSFUL in 2s'), [1, 1, 1, 1, 0], {
      PYREON_GRADLE_RETRY_SLEEP: '',
    })
    expect(r).toMatchObject({ status: 0, calls: 5 })
    expect([...r.stdout.matchAll(/retrying in (\d+)s/g)].map((m) => m[1])).toEqual(['30', '60', '120', '240'])
    expect(r.slept).toEqual(['30', '60', '120', '240'])
  })

  it('prints what each plugin repository answers for the artifact Gradle could not resolve', () => {
    const r = runWithFakeGradle([PLUGIN_RESOLVE_FAILURE, 'BUILD SUCCESSFUL in 2s'], [1, 0], { PYREON_GRADLE_PROBE: '1' })
    expect(r).toMatchObject({ status: 0, calls: 2 })
    const pom =
      'org/jetbrains/kotlin/plugin/serialization/org.jetbrains.kotlin.plugin.serialization.gradle.plugin/2.4.21/org.jetbrains.kotlin.plugin.serialization.gradle.plugin-2.4.21.pom'
    expect(r.probed).toEqual([
      `https://dl.google.com/dl/android/maven2/${pom}`,
      `https://repo.maven.apache.org/maven2/${pom}`,
      `https://plugins.gradle.org/m2/${pom}`,
    ])
    expect(r.stdout).toContain(
      '::warning::gradle assembleDebug --stacktrace: repository probe for org.jetbrains.kotlin.plugin.serialization:org.jetbrains.kotlin.plugin.serialization.gradle.plugin:2.4.21 (HTTP status of its .pom; 000 = no connection): Google 404, Maven Central 429, Gradle Plugin Portal no answer',
    )
  })

  it('probes a library coordinate without its trailing full stop, and on the last attempt too', () => {
    const r = runWithFakeGradle(Array(5).fill(RESOLVE_FAILURE), [1, 1, 1, 1, 1], { PYREON_GRADLE_PROBE: '1' })
    expect(r).toMatchObject({ status: 1, calls: 5 })
    expect(r.probed).toHaveLength(15)
    expect(r.probed[0]).toBe(
      'https://dl.google.com/dl/android/maven2/org/jetbrains/kotlin/kotlin-gradle-plugin/2.4.21/kotlin-gradle-plugin-2.4.21.pom',
    )
  })

  it('never probes when the build fails for another reason', () => {
    const r = runWithFakeGradle(["e: Foo.kt:3:1 Unresolved reference 'bar'.\n> Task :app:compileDebugKotlin FAILED"], [1], {
      PYREON_GRADLE_PROBE: '1',
    })
    expect(r).toMatchObject({ status: 1, calls: 1 })
    expect(r.probed).toEqual([])
  })

  it('never retries a plugin that no repository has (no resolution failure named)', () => {
    const missing = "Plugin [id: 'com.example.nope', version: '1.0'] was not found in any of the following sources:\n- Gradle Core Plugins (plugin is not in 'org.gradle' namespace)"
    const r = runWithFakeGradle([missing], [1])
    expect(r).toMatchObject({ status: 1, calls: 1 })
  })

  it('never retries a compile error', () => {
    const r = runWithFakeGradle(["e: Foo.kt:3:1 Unresolved reference 'bar'.\n> Task :app:compileDebugKotlin FAILED"], [1])
    expect(r).toMatchObject({ status: 1, calls: 1 })
    expect(r.stdout).not.toContain('::warning::')
  })

  // #4946: a fresh app's build printed six Kotlin warnings (deprecated srcDir in
  // the build script, three in the runtime sources every app compiles).
  it('fails a successful build that printed a compiler warning, naming each', () => {
    const r = runWithFakeGradle(
      [
        [
          "w: file:///w/packages/native/runtime-kotlin/src/main/kotlin/com/pyreon/runtime/PyreonHttpOkHttp.kt:136:37 Unnecessary safe call on a non-null receiver of type 'ResponseBody'.",
          "w: file:///w/examples/native-tasks/android/app/build.gradle.kts:83:17: 'fun srcDir(srcDir: Any): Any' is deprecated. Use `directories` mutable set instead.",
          'BUILD SUCCESSFUL in 2s',
        ].join('\n'),
      ],
      [0],
    )
    expect(r).toMatchObject({ status: 1, calls: 1 })
    expect(r.stdout).toContain(
      "::error::Kotlin compiler warning: file:///w/packages/native/runtime-kotlin/src/main/kotlin/com/pyreon/runtime/PyreonHttpOkHttp.kt:136:37 Unnecessary safe call on a non-null receiver of type 'ResponseBody'.",
    )
    expect(r.stdout).toContain('::error::Kotlin compiler warning: file:///w/examples/native-tasks/android/app/build.gradle.kts:83:17:')
    expect(r.stdout).toContain('::error::gradle assembleDebug --stacktrace: the build succeeded with 2 compiler warning(s)')
  })

  it('does not fail on the generated PMTC code, which the compiler emit owns', () => {
    const r = runWithFakeGradle(
      ['w: file:///w/examples/native-counter/android/app/src/main/kotlin/com/pyreon/generated/Counter.kt:9:3 Redundant call of conversion method.\nBUILD SUCCESSFUL in 2s'],
      [0],
    )
    expect(r).toMatchObject({ status: 0, calls: 1 })
    expect(r.stdout).not.toContain('::error::')
  })

  it('never fails on a w: line that is not a compiler warning about a source file', () => {
    const r = runWithFakeGradle(['w: Kotlin daemon fell back to in-process compilation\nBUILD SUCCESSFUL in 2s'], [0])
    expect(r).toMatchObject({ status: 0, calls: 1 })
    expect(r.stdout).toContain('::warning::gradle assembleDebug --stacktrace: a w: line that is not a compiler warning about a source file')
    expect(r.stdout).not.toContain('::error::')
  })

  it('fails under CI when a Kotlin compile did not run, so the check cannot pass on silence', () => {
    const out = '> Task :app:compileDebugKotlin FROM-CACHE\nBUILD SUCCESSFUL in 2s'
    const r = runWithFakeGradle([out], [0], { CI: 'true' })
    expect(r).toMatchObject({ status: 1, calls: 1 })
    expect(r.stdout).toContain('::error::gradle assembleDebug --stacktrace: a Kotlin compile did not run (> Task :app:compileDebugKotlin FROM-CACHE)')
    // Locally an incremental build is normal.
    expect(runWithFakeGradle([out], [0], { CI: '' })).toMatchObject({ status: 0 })
  })

  // A retry after a download failure finds the compile attempt 1 ran UP-TO-DATE: not a cache restore, and the
  // warnings attempt 1 printed still count.
  it('a retry whose compile is up to date because attempt 1 ran it is not a stale compile', () => {
    const first = `> Task :app:compileDebugKotlin\n${RESOLVE_FAILURE}`
    const second = '> Task :app:compileDebugKotlin UP-TO-DATE\nBUILD SUCCESSFUL in 2s'
    const r = runWithFakeGradle([first, second], [1, 0], { CI: 'true' })
    expect(r).toMatchObject({ status: 0, calls: 2 })
    expect(r.stdout).not.toContain('did not run')
  })

  it('keeps the warnings of the attempt that compiled when a retry succeeds', () => {
    const first = `> Task :app:compileDebugKotlin\nw: file:///w/packages/a/X.kt:3:4 Redundant call of conversion method.\n${RESOLVE_FAILURE}`
    const second = '> Task :app:compileDebugKotlin UP-TO-DATE\nBUILD SUCCESSFUL in 2s'
    const r = runWithFakeGradle([first, second], [1, 0], { CI: 'true' })
    expect(r).toMatchObject({ status: 1, calls: 2 })
    expect(r.stdout).toContain('::error::Kotlin compiler warning: file:///w/packages/a/X.kt:3:4 Redundant call of conversion method.')
    expect(r.stdout).not.toContain('did not run')
  })

  it('PYREON_ALLOW_KOTLIN_WARNINGS=1 (a Kotlin/AGP bump) reports the warnings and passes', () => {
    const r = runWithFakeGradle(
      ["w: file:///w/packages/a/X.kt:1:2 'foo' is deprecated.\nBUILD SUCCESSFUL in 2s"],
      [0],
      { PYREON_ALLOW_KOTLIN_WARNINGS: '1' },
    )
    expect(r).toMatchObject({ status: 0, calls: 1 })
    expect(r.stdout).toContain("::warning::Kotlin compiler warning: file:///w/packages/a/X.kt:1:2 'foo' is deprecated.")
    expect(r.stdout).not.toContain('::error::')
  })

  it('gives up after five attempts with gradle\'s exit code', () => {
    const r = runWithFakeGradle(Array(5).fill(RESOLVE_FAILURE), [1, 1, 1, 1, 7])
    expect(r).toMatchObject({ status: 7, calls: 5 })
    expect(r.stdout).toContain('::error::gradle assembleDebug --stacktrace: still failing after 5 attempt(s)')
  })
})
