// Which pull requests start a macOS runner. A macOS minute is the scarcest one
// the org has (about three concurrent runners; on 2026-11-16 three jobs ran
// while eight queued), so `Validate emitted Swift (real-SDK typecheck, macOS)`
// and `iOS — xcodebuild` must start only when the change can reach what they
// read. The decision fails CLOSED: every doubt runs the job, because a skipped
// required check reports success.

import { describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import {
  classifyMacosLane,
  decideDevice,
  deriveAppSurfaces,
  isAndroidGradleConfig,
  isDeviceTestSource,
  lockfileInertForNative,
  macosGraphFiles,
  type AppSurface,
  type SelfWorkflow,
} from '../../../../../scripts/native-surface-touched'
import { workflowScripts } from '../../../../../scripts/native-inputs-fingerprint'
import { laneChanged, laneSurface, normalize } from '../../../../../scripts/native-workflow-surface'
import { computeAffectedFlags, discoverWorkspaces } from '../../../../../scripts/affected'

const REPO = resolve(__dirname, '../../../../..')
const read = (rel: string): string => readFileSync(resolve(REPO, rel), 'utf8')
const noFs = () => null
const MAC_JOBS = ['validate-swift-typecheck']
const DEVICE_JOBS = { ios: ['ios-shard', 'ios-build'], android: ['android-shard', 'android-build'] }
const VALIDATE = '.github/workflows/native-validate.yml'
const DEVICE = '.github/workflows/native-device.yml'

const validateText = read(VALIDATE)
const deviceText = read(DEVICE)
const CLASSIFIER = read('scripts/native-surface-touched.ts')

/** The shard jobs that fail when they were planned but select no app; `app` is any app key. */
const SELECT_GUARDS = [
  { job: 'ios-shard', v: 'IOS', planned: 'ios-shards', app: 'tasks' },
  { job: 'android-shard', v: 'ANDROID', planned: 'android-shards', app: 'todomvc' },
]

const same = (file: string, text: string): SelfWorkflow => ({ file, head: text, base: text })
const edited = (file: string, base: string, head: string): SelfWorkflow => ({ file, head, base })

/** Replace the first occurrence INSIDE a job block; fails the test when the anchor moved. */
function editJob(text: string, job: string, from: string, to: string): string {
  const start = text.indexOf(`\n  ${job}:\n`)
  expect(start, `job ${job} present`).toBeGreaterThan(-1)
  const next = text.slice(start + 1).search(/\n {2}[A-Za-z_][\w-]*:\n/)
  const end = next === -1 ? text.length : start + 1 + next
  const block = text.slice(start, end)
  expect(block.includes(from), `anchor in ${job}: ${from}`).toBe(true)

  return text.slice(0, start) + block.replace(from, to) + text.slice(end)
}

const mac = (files: string[], self: SelfWorkflow = same(VALIDATE, validateText), manifests: Record<string, string> = {}) =>
  classifyMacosLane(files, (p) => manifests[p] ?? null, self, MAC_JOBS, { pluginSurface: new Set(), readBase: () => null })

describe('macOS typecheck — what must NOT start it', () => {
  it('a Gradle-only change to an Android example (the Dependabot gradle bump)', () => {
    const files = [
      'examples/native-counter-android/build.gradle.kts',
      'examples/native-counter-android/app/build.gradle.kts',
      'examples/native-tasks-android/settings.gradle.kts',
      'examples/native-tasks-android/gradle.properties',
    ]
    expect(mac(files).run).toBe(false)
  })
  it('the same Gradle change in a one-folder app (native-<app>/android)', () => {
    const files = [
      'examples/native-counter/android/build.gradle.kts',
      'examples/native-counter/android/app/build.gradle.kts',
      'examples/native-counter/android/settings.gradle.kts',
      'examples/native-counter/android/gradle.properties',
    ]
    expect(mac(files).run).toBe(false)
  })
  it('an unrelated workflow bump (ci.yml, or another workflow pinning trufflehog)', () => {
    expect(mac(['.github/workflows/ci.yml']).run).toBe(false)
    expect(mac(['.github/workflows/secret-scan.yml']).run).toBe(false)
  })
  it('a bump of ci.yml together with a Gradle bump', () => {
    expect(mac(['.github/workflows/ci.yml', 'examples/native-counter-android/build.gradle.kts']).run).toBe(false)
  })
  it('an edit to the Linux validate job of this workflow', () => {
    const head = editJob(validateText, 'validate', 'timeout-minutes:', 'timeout-minutes: 1 #')
    expect(mac([VALIDATE], edited(VALIDATE, validateText, head)).run).toBe(false)
  })
  it('an edit to the decide job of this workflow', () => {
    const head = editJob(validateText, 'decide', 'timeout-minutes: 5', 'timeout-minutes: 6')
    expect(mac([VALIDATE], edited(VALIDATE, validateText, head)).run).toBe(false)
  })
  it('a comment-only edit, even inside the macOS job block', () => {
    const head = editJob(validateText, 'validate-swift-typecheck', '    runs-on: macos-15', '    # a new comment\n    runs-on: macos-15')
    expect(mac([VALIDATE], edited(VALIDATE, validateText, head)).run).toBe(false)
  })
  it('web-only package source and docs', () => {
    expect(mac(['packages/core/runtime-dom/src/mount.ts', 'docs/x.md']).run).toBe(false)
  })
})

describe('macOS typecheck — what MUST start it', () => {
  it('an edit inside the macOS job block', () => {
    const head = editJob(validateText, 'validate-swift-typecheck', 'timeout-minutes:', 'timeout-minutes: 1 #')
    const d = mac([VALIDATE], edited(VALIDATE, validateText, head))
    expect(d.run).toBe(true)
    expect(d.reasons[0]).toContain('definition changed')
  })
  it('an edit to the top-level env the job inherits', () => {
    const head = validateText.replace("SWIFT_VERSION: '6.4'", "SWIFT_VERSION: '6.5'")
    expect(head).not.toBe(validateText)
    expect(mac([VALIDATE], edited(VALIDATE, validateText, head)).run).toBe(true)
  })
  it('a script the macOS job runs, even when it is not a native-* script', () => {
    expect(mac(['scripts/snapshot-native-verdict-cache.ts']).run).toBe(true)
  })
  it.each([
    ['packages/native/compiler/src/emit-swift.ts'],
    ['packages/native/runtime-swift/Sources/PyreonRuntime/Signal.swift'],
    ['packages/fundamentals/flow/native/swift/PyreonFlowState.swift'],
    ['packages/fundamentals/form/src/native-plugin/emit.ts'],
    ['examples/native-tasks-ios/src/TasksApp.tsx'],
    ['examples/native-counter-ios/scripts/build.sh'],
    ['examples/native-counter-android/scripts/build.sh'],
    ['examples/native-tasks-android/app/src/androidTest/kotlin/com/pyreon/IntlDifferentialCases.kt'],
    ['scripts/native-macos-test-files.ts'],
    ['bun.lock'],
    ['.bun-version'],
  ])('%s', (file) => {
    expect(mac([file]).run).toBe(true)
  })
  it('a Gradle file mixed with an iOS source file', () => {
    expect(mac(['examples/native-counter-android/build.gradle.kts', 'examples/native-counter-ios/src/Counter.tsx']).run).toBe(true)
  })
})

describe('macOS typecheck — device tests and inert lockfile changes', () => {
  const UITEST = 'examples/native-counter-ios/iosUITests/PyreonCounterUITests.swift'
  const KTTEST = 'examples/native-tasks-android/app/src/androidTest/kotlin/com/pyreon/TasksAppInstrumentedTest.kt'
  const INTL = 'examples/native-tasks-android/app/src/androidTest/kotlin/com/pyreon/IntlDifferentialCases.kt'
  const run = (files: string[], present: string[]) =>
    classifyMacosLane(files, (p) => (present.includes(p) ? 'x' : null), same(VALIDATE, validateText), MAC_JOBS, { pluginSurface: new Set(), readBase: () => null })
  it('an XCUITest / instrumented-test edit that still exists starts no macOS job', () => {
    expect(run([UITEST, KTTEST], [UITEST, KTTEST]).run).toBe(false)
  })
  it('the same edit in a one-folder app (native-<app>/ios/UITests, native-<app>/android/…/androidTest)', () => {
    const ui = 'examples/native-counter/ios/UITests/PyreonCounterUITests.swift'
    const kt = 'examples/native-counter/android/app/src/androidTest/kotlin/com/pyreon/CounterInstrumentedTest.kt'
    expect(run([ui, kt], [ui, kt]).run).toBe(false)
  })
  it('a deleted device-test file still starts it (the directory may be gone)', () => {
    expect(run([UITEST], []).run).toBe(true)
  })
  it('the androidTest file the macOS suite reads by name still starts it', () => {
    expect(isDeviceTestSource(INTL)).toBe(false)
    expect(run([INTL], [INTL]).run).toBe(true)
  })
  it('only the device-test directories are exempt', () => {
    for (const f of [
      'examples/native-counter-ios/src/Counter.tsx',
      'examples/native-counter-ios/ios/AppDelegate.swift',
      'examples/native-counter-android/app/src/main/kotlin/com/pyreon/MainActivity.kt',
      'examples/native-counter-ios/iosUITests/../src/Counter.tsx',
    ]) {
      expect(isDeviceTestSource(f), f).toBe(false)
    }
  })
  it('only the device-test directories are exempt in a one-folder app', () => {
    for (const f of [
      'examples/native-counter/src/Counter.tsx',
      'examples/native-counter/ios/Sources/App.swift',
      'examples/native-counter/ios/UITests/../Sources/App.swift',
      'examples/native-counter/android/app/src/main/kotlin/com/pyreon/MainActivity.kt',
    ]) {
      expect(isDeviceTestSource(f), f).toBe(false)
    }
  })

  const lock = (csstype: string, bench = '1.0.0'): string => `{
  "lockfileVersion": 1,
  "workspaces": {
    "": { "name": "root" },
    "packages/native/compiler": { "name": "@pyreon/native-compiler", "dependencies": { "csstype": "^3" } },
    "packages/bench/bench": { "name": "@pyreon/bench", "devDependencies": { "tinybench": "^2" } },
  },
  "packages": {
    "@pyreon/native-compiler": ["@pyreon/native-compiler@workspace:packages/native/compiler"],
    "csstype": ["csstype@${csstype}", "", {}, "sha512-c${csstype}"],
    "tinybench": ["tinybench@${bench}", "", {}, "sha512-t${bench}"],
  },
}
`
  const manifest = (extra: Record<string, unknown> = {}): string =>
    JSON.stringify({ name: 'root', scripts: { a: 'x' }, devDependencies: { vitest: '5' }, ...extra })
  const files = (head: Record<string, string | null>, base: Record<string, string | null>) => [
    (p: string) => head[p] ?? null,
    (p: string) => base[p] ?? null,
  ]
  it('a web-only dependency bump with a new root script is inert', () => {
    const [h, b] = files(
      { 'bun.lock': lock('3.1.0', '2.0.0'), 'package.json': manifest({ scripts: { a: 'x', b: 'y' } }) },
      { 'bun.lock': lock('3.1.0'), 'package.json': manifest() },
    )
    expect(lockfileInertForNative(h!, b!)).toBe(true)
    expect(macosGraphFiles(['bun.lock', 'package.json', '.github/workflows/ci.yml', 'docs/x.md'], h!, b!)).toEqual(['docs/x.md'])
    expect(classifyMacosLane(['bun.lock'], h!, same(VALIDATE, validateText), MAC_JOBS, { pluginSurface: new Set(), readBase: b! }).run).toBe(false)
  })
  it.each([
    ['a native workspace dependency moved', { 'bun.lock': lock('3.2.0'), 'package.json': manifest() }],
    ['a root dependency moved', { 'bun.lock': lock('3.1.0'), 'package.json': manifest({ devDependencies: { vitest: '6' } }) }],
    ['a root override was added', { 'bun.lock': lock('3.1.0'), 'package.json': manifest({ overrides: { csstype: '3' } }) }],
    ['the lockfile does not parse', { 'bun.lock': '{nope', 'package.json': manifest() }],
    ['the root manifest does not parse', { 'bun.lock': lock('3.1.0'), 'package.json': '{nope' }],
    ['the lockfile is missing at the head', { 'package.json': manifest() }],
  ])('%s: not inert, the job runs', (_label, head) => {
    const [h, b] = files(head, { 'bun.lock': lock('3.1.0'), 'package.json': manifest() })
    expect(lockfileInertForNative(h!, b!)).toBe(false)
    expect(macosGraphFiles(['bun.lock', 'package.json'], h!, b!)).toEqual(['bun.lock', 'package.json'])
    expect(classifyMacosLane(['bun.lock'], h!, same(VALIDATE, validateText), MAC_JOBS, { pluginSurface: new Set(), readBase: b! }).run).toBe(true)
  })
  it('no readable base is never inert', () => {
    expect(lockfileInertForNative(() => 'x', undefined)).toBe(false)
  })
})

describe('macOS typecheck — unknown or malformed input runs it (fail-closed)', () => {
  it('an empty file list', () => {
    expect(mac([]).run).toBe(true)
  })
  it.each([
    ['base file missing', { file: VALIDATE, head: validateText, base: null }],
    ['base unreadable', { file: VALIDATE, head: validateText, base: new Error('git show failed') }],
    ['head unreadable', { file: VALIDATE, head: new Error('ENOENT'), base: validateText }],
    ['the job is gone from the head', { file: VALIDATE, head: 'jobs:\n  other:\n    runs-on: x\n', base: validateText }],
    ['the job is gone from the base', { file: VALIDATE, head: validateText, base: 'jobs:\n  other:\n    runs-on: x\n' }],
    ['the head is not a workflow at all', { file: VALIDATE, head: '\u0000\u0000', base: validateText }],
  ] as const)('%s', (_label, self) => {
    expect(mac([VALIDATE], self as SelfWorkflow).run).toBe(true)
  })
  it('an unreadable package manifest', () => {
    expect(mac(['packages/fundamentals/toast/package.json'], same(VALIDATE, validateText), { 'packages/fundamentals/toast/package.json': '{not json' }).run).toBe(true)
  })
  it('a plugin surface that could not be derived', () => {
    const d = classifyMacosLane(['packages/fundamentals/toast/src/index.ts'], noFs, same(VALIDATE, validateText), MAC_JOBS, { pluginSurface: new Error('boom'), readBase: () => null })
    expect(d.run).toBe(true)
  })
  it('the gradle exemption is exact: lookalike paths are not exempt', () => {
    for (const f of [
      'examples/native-counter-android/app/src/main/kotlin/build.gradle.kts.kt',
      'examples/native-counter-ios/build.gradle.kts',
      'examples/native-counter-android/gradle/../scripts/build.sh',
    ]) {
      expect(isAndroidGradleConfig(f), f).toBe(false)
    }
  })
  it('the gradle exemption is exact in a one-folder app too', () => {
    for (const f of [
      'examples/native-counter/ios/build.gradle.kts',
      'examples/native-counter/android/gradle/../../scripts/build-android.sh',
      'examples/native-counter/build.gradle.kts',
    ]) {
      expect(isAndroidGradleConfig(f), f).toBe(false)
    }
  })
})

const SURFACES: AppSurface[] = [
  { platform: 'ios', app: 'counter', roots: ['examples/native-counter-ios/', 'examples/native-counter/'] },
  { platform: 'android', app: 'counter', roots: ['examples/native-counter-android/', 'examples/native-counter/'] },
  { platform: 'android', app: 'tasks', roots: ['examples/native-tasks-android/'] },
]

const device = (files: string[], self: SelfWorkflow = same(DEVICE, deviceText)) =>
  decideDevice(files, noFs, self, DEVICE_JOBS, { pluginSurface: new Set(), readBase: () => null, surfaces: () => SURFACES })

describe('iOS lane (native-device.yml)', () => {
  it('a Gradle-only change selects Android and never iOS', () => {
    const d = device(['examples/native-counter-android/build.gradle.kts'])
    expect(d.selection.ios).toBe('none')
    expect(d.selection.android).toEqual(['counter'])
  })
  it('an unrelated workflow bump selects nothing', () => {
    const d = device(['.github/workflows/ci.yml', '.github/workflows/native-validate.yml'])
    expect(d.run).toBe(false)
    expect(d.selection.ios).toBe('none')
    expect(d.selection.android).toBe('none')
  })
  it.each(['android-shard', 'android-build'])('an edit to the Android lane job %s leaves iOS alone', (job) => {
    const android = editJob(deviceText, job, 'timeout-minutes:', 'timeout-minutes: 1 #')
    const d = device([DEVICE], edited(DEVICE, deviceText, android))
    expect(d.selection.ios).toBe('none')
    expect(d.selection.android).toBe('all')
  })
  it('an edit to a decide job leaves both lanes alone', () => {
    const changes = editJob(deviceText, 'changes', 'timeout-minutes: 48', 'timeout-minutes: 49')
    const e = device([DEVICE], edited(DEVICE, deviceText, changes))
    expect(e.run).toBe(false)
    expect(e.selection.ios).toBe('none')
    expect(e.selection.android).toBe('none')
  })
  it.each(['ios-shard', 'ios-build'])('an edit inside the iOS lane job %s selects every iOS app and no Android app', (job) => {
    const ios = editJob(deviceText, job, 'timeout-minutes:', 'timeout-minutes: 1 #')
    const d = device([DEVICE], edited(DEVICE, deviceText, ios))
    expect(d.run).toBe(true)
    expect(d.selection.ios).toBe('all')
    expect(d.selection.android).toBe('none')
  })
  it('an iOS example change selects its app', () => {
    const d = device(['examples/native-counter-ios/src/Counter.tsx'])
    expect(d.selection.ios).toEqual(['counter'])
  })
  it('a file claimed by no app, an empty list and an unreadable base run every lane', () => {
    expect(device(['bun.lock']).selection.ios).toBe('all')
    expect(device([]).selection.ios).toBe('all')
    const d = device([DEVICE], { file: DEVICE, head: deviceText, base: new Error('x') })
    expect(d.selection.ios).toBe('all')
    expect(d.selection.android).toBe('all')
  })
})

describe('the workflow reader', () => {
  it('finds the three lane jobs in the real workflows', () => {
    expect(laneSurface(validateText, MAC_JOBS)).not.toBeNull()
    expect(laneSurface(deviceText, ['ios-shard', 'ios-build'])).not.toBeNull()
    expect(laneSurface(deviceText, ['android-shard', 'android-build'])).not.toBeNull()
  })
  it('names the scripts the macOS job runs', () => {
    const named = laneSurface(validateText, MAC_JOBS)!.named
    expect(named).toContain('scripts/bootstrap.ts')
    expect(named).toContain('scripts/snapshot-native-verdict-cache.ts')
    expect(named).toContain('scripts/check-native-coverage.ts')
  })
  it('is identical for an unchanged file and ignores trailing whitespace and comment lines', () => {
    expect(laneChanged(validateText, validateText, MAC_JOBS).changed).toBe(false)
    expect(normalize(['a: 1  ', '# c', '', 'b: |', '  # kept', '  x', 'c: 2'])).toEqual([
      'a: 1',
      'b: |',
      '  # kept',
      '  x',
      'c: 2',
    ])
  })
  it('a comment inside a shell block scalar IS part of the surface', () => {
    const base = 'jobs:\n  j:\n    steps:\n      - run: |\n          echo a\n'
    const head = 'jobs:\n  j:\n    steps:\n      - run: |\n          echo a\n          # more\n'
    expect(laneChanged(head, base, ['j']).changed).toBe(true)
  })
  it('keeps the required check names byte-identical', () => {
    expect(validateText).toContain('    name: Validate emitted Swift (real-SDK typecheck, macOS)\n')
    expect(validateText).toContain('    name: Validate emitted Swift + Kotlin\n')
    expect(validateText).toContain('    name: Decide (native paths touched?)\n')
    expect(deviceText).toContain('    name: iOS — xcodebuild (Simulator SDK)\n')
    expect(deviceText).toContain('    name: Android — gradlew assembleDebug\n')
    expect(deviceText).toContain('    name: Changes (decide native)\n')
  })
})

describe('the workflows are wired to the decision (a skipped job still reports success)', () => {
  const macJob = (): string => {
    const start = validateText.indexOf('\n  validate-swift-typecheck:\n')
    return validateText.slice(start, start + 4000)
  }
  it('the macOS job is gated on macos / graph-macos and only an explicit false skips it', () => {
    expect(macJob()).toContain(
      "needs.decide.outputs.macos != 'false' || needs.decide.outputs['graph-macos'] != 'false'",
    )
    expect(macJob()).toContain("failure() && needs.decide.result != 'success'")
  })
  it('decide drops workflow files from the macOS graph input and answers a workflow-only diff itself', () => {
    expect(validateText).toContain('--macos-graph-files="$FILES_MAC"')
    expect(validateText).toContain('elif [ -s "$FILES" ]; then\n            GRAPH_MAC=\'\'')
    expect(validateText).toContain('--macos-jobs=validate-swift-typecheck')
    expect(validateText).toMatch(/echo "macos=true" >> "\$GITHUB_OUTPUT"\n\s+echo "graph-macos=true"/)
  })
  it('a lathe-only change starts the macOS job for the Lathe step alone', () => {
    // Lathe's swiftc / real-SDK tests run nowhere else (the Linux test cells
    // have no Swift toolchain). The path classifier and the native-compiler
    // graph both say no for a lathe-only change; `lathe` says yes.
    const changed = ['packages/tools/lathe/src/index.ts']
    const workspaces = discoverWorkspaces(REPO)
    expect(classifyMacosLane(changed, noFs, same(VALIDATE, validateText), MAC_JOBS).run).toBe(false)
    expect(computeAffectedFlags({ changed, workspaces, category: 'native/compiler', root: REPO })).toBe('')
    expect(computeAffectedFlags({ changed, workspaces, category: 'tools/lathe', root: REPO })).toContain(
      '@pyreon/lathe',
    )
    // A change that reaches lathe only through a dependency selects it too.
    expect(
      computeAffectedFlags({
        changed: ['packages/native/compiler/src/index.ts'],
        workspaces,
        category: 'tools/lathe',
        root: REPO,
      }),
    ).toContain('@pyreon/lathe')
    // The workflow computes and reads that output.
    expect(validateText).toContain('lathe: ${{ steps.diff.outputs.lathe }}')
    expect(validateText).toContain('bun scripts/affected.ts --files-from-stdin --category=tools/lathe < "$FILES_MAC"')
    expect(validateText).toMatch(/echo "graph-macos=true" >> "\$GITHUB_OUTPUT"\n\s+echo "lathe=true"/)
    expect(macJob()).toContain("|| needs.decide.outputs.lathe != 'false'))")
    const jobStart = validateText.indexOf('\n  validate-swift-typecheck:\n')
    const job = validateText.slice(jobStart)
    const step = (name: string): string => {
      const at = job.indexOf(`      - name: ${name}`)
      expect(at, `step ${name}`).toBeGreaterThan(-1)
      return job.slice(at, job.indexOf('\n      - name:', at + 1))
    }
    const nativeOnly = "needs.decide.outputs.macos != 'false' || needs.decide.outputs['graph-macos'] != 'false'"
    expect(step('Run native-compiler tests')).toContain(`        if: ${nativeOnly}\n`)
    // The steps after it also run when an earlier one failed, so one run shows
    // every fault. `!cancelled()` must not widen WHICH changes start them.
    const alsoAfterAFailure = (condition: string): string => `        if: \${{ !cancelled() && (${condition}) }}\n`
    for (const name of ['Native coverage', 'Scaffold + example iOS projects', 'Co-located native sources']) {
      expect(step(name)).toContain(alsoAfterAFailure(nativeOnly))
    }
    const lathe = step('Lathe — Swift tests')
    expect(lathe).toContain(
      alsoAfterAFailure("needs.decide.outputs.lathe != 'false' || needs.decide.outputs.macos != 'false'"),
    )
    expect(lathe).toContain("git grep -l -E 'isSwiftcAvailable|isSwiftUIAvailable'")
  })
  it('the Linux validate job keeps the old whole-file rule', () => {
    expect(validateText).toContain("needs.decide.outputs.run == 'true' || needs.decide.outputs.graph == 'true'")
  })
  it('the device workflow names both lane jobs to the classifier', () => {
    expect(deviceText).toContain('--ios-jobs=ios-shard,ios-build --android-jobs=android-shard,android-build')
  })
})


// Each device lane is two shards behind a Linux aggregator that carries the
// required check name: iOS on macOS, Android on Linux with an emulator. A
// skipped required check reports success, so each aggregator must fail
// closed, and each lane's shards must cover every app of that platform. One
// planner serves both: scripts/native-shards.sh <ios|android>.

/** The text of one job block (from `  <id>:` to the next job). */
function jobBlock(id: string): string {
  const start = deviceText.indexOf(`\n  ${id}:\n`)
  expect(start, `job ${id}`).toBeGreaterThan(-1)
  const next = deviceText.slice(start + 1).search(/\n {2}[A-Za-z_][\w-]*:\n/)

  return next === -1 ? deviceText.slice(start) : deviceText.slice(start, start + 1 + next)
}

/** A folded expression with its whitespace collapsed, for comparison. */
const flat = (text: string): string => text.replace(/\s+/g, ' ').trim()

type Row = [string, string, string, string, number]

interface Lane {
  platform: 'ios' | 'android'
  label: string
  shardJob: string
  aggJob: string
  aggName: string
  /** The env prefix: IOS → IOS_SHARDS / IOS_APPS / IOS_SELECTED. */
  v: 'IOS' | 'ANDROID'
  /** [shards result, SELECTED, planned matrix, run selection, exit]. */
  agg: Row[]
  plan: [string | undefined, string][]
  /** [selection, shard, apps, extra stdout lines]. */
  select: [string, string, string, string][]
  /** An app of shard a (appended to the map, it lands in shard b too). */
  twice: string
  /** An app (not the first of its shard), removed to leave it without a shard. */
  missing: string
  /** Apps on disk with no device lane, and why. An app in neither the map nor here would never be built. */
  notSharded: Record<string, string>
  prelude: string[]
  /** Other gates a shard with nothing to do must not pass. */
  extraGates: string[]
}

// Shared by both lanes: an empty planned matrix is the fallback to every
// shard; the run selection only matters to the plan re-check after success.
const COMMON_AGG: Row[] = [
  ['success', 'true', '', '', 0],
  ['success', 'false', '', '', 0],
  ['success', 'true', '["a","b"]', '', 0],
  ['success', 'true', '["a","b"]', 'all', 0],
  ['success', 'true', '["b"]', 'all', 1],
  ['success', 'true', '["a"]', 'bogus', 1],
  ['skipped', 'false', '', 'none', 0],
  // A plan next to SELECTED=false: the two disagree, so the skip is red.
  ['skipped', 'false', '["a","b"]', 'all', 1],
  ['skipped', 'false', '["a"]', 'tasks', 1],
  ['skipped', 'true', '', '', 1],
  ['skipped', '', '', '', 1],
  ['failure', 'false', '', '', 1],
  ['cancelled', 'true', '', '', 1],
  ['cancelled', 'false', '', '', 1],
  ['', 'true', '', '', 1],
  ['', 'false', '', '', 1],
  ['neutral', 'false', '', '', 1],
]

const LANES: Lane[] = [
  {
    platform: 'ios',
    label: 'iOS',
    shardJob: 'ios-shard',
    aggJob: 'ios-build',
    aggName: 'iOS — xcodebuild (Simulator SDK)',
    v: 'IOS',
    agg: [
      ...COMMON_AGG,
      ['success', 'true', '["a"]', 'tasks', 0],
      ['success', 'true', '["b"]', 'counter todomvc', 0],
      ['success', 'true', '["a"]', 'counter tasks', 1],
      ['success', 'true', '["a","b"]', 'tasks', 1],
      ['skipped', 'true', '["a"]', 'tasks', 1],
      ['failure', 'true', '["a"]', 'tasks', 1],
    ],
    plan: [
      [undefined, '["a","b"]'],
      ['', '["a","b"]'],
      ['all', '["a","b"]'],
      ['none', ''],
      ['tasks', '["a"]'],
      ['router-demo tasks', '["a"]'],
      ['counter finance', '["b"]'],
      ['counter', '["b"]'],
      ['tasks counter', '["a","b"]'],
    ],
    select: [
      ['all', 'a', 'router-demo tasks', 'IOS_SWIFT_UNIT=false\n'],
      ['all', 'b', 'counter finance showcase todomvc', 'IOS_SWIFT_UNIT=true\n'],
      ['none', 'a', 'none', 'IOS_SWIFT_UNIT=false\n'],
      ['none', 'b', 'none', 'IOS_SWIFT_UNIT=false\n'],
      ['tasks', 'a', 'tasks', 'IOS_SWIFT_UNIT=true\n'],
      ['tasks', 'b', 'none', 'IOS_SWIFT_UNIT=false\n'],
      ['counter tasks', 'a', 'tasks', 'IOS_SWIFT_UNIT=false\n'],
      ['counter tasks', 'b', 'counter', 'IOS_SWIFT_UNIT=true\n'],
    ],
    twice: 'tasks',
    missing: 'finance',
    notSharded: {},
    prelude: [
      'Restore source-hashed lib/ (read-only)',
      'Resolve ONE concrete Simulator device (by UDID) and start booting it',
      'Setup Bun',
      'Install workspace deps',
      'Build lib/',
      'Install XcodeGen',
      'Create the shared Xcode workspace',
    ],
    extraGates: ["        if: env.IOS_SWIFT_UNIT == 'true'\n"],
  },
  {
    platform: 'android',
    label: 'Android',
    shardJob: 'android-shard',
    aggJob: 'android-build',
    aggName: 'Android — gradlew assembleDebug',
    v: 'ANDROID',
    agg: [
      ...COMMON_AGG,
      ['success', 'true', '["a"]', 'todomvc', 0],
      ['success', 'true', '["b"]', 'counter tasks', 0],
      ['success', 'true', '["a"]', 'counter todomvc', 1],
      ['success', 'true', '["a","b"]', 'tasks', 1],
      ['skipped', 'true', '["a"]', 'todomvc', 1],
      ['failure', 'true', '["a"]', 'todomvc', 1],
    ],
    plan: [
      [undefined, '["a","b"]'],
      ['', '["a","b"]'],
      ['all', '["a","b"]'],
      ['none', ''],
      ['todomvc', '["a"]'],
      ['router-demo showcase', '["a"]'],
      ['counter', '["b"]'],
      ['tasks todomvc', '["a","b"]'],
    ],
    select: [
      ['all', 'a', 'router-demo showcase todomvc', ''],
      ['all', 'b', 'counter finance tasks', ''],
      ['none', 'a', 'none', ''],
      ['none', 'b', 'none', ''],
      ['tasks', 'a', 'none', ''],
      ['tasks', 'b', 'tasks', ''],
      ['counter todomvc', 'a', 'todomvc', ''],
      ['counter todomvc', 'b', 'counter', ''],
    ],
    twice: 'todomvc',
    missing: 'finance',
    notSharded: {},
    prelude: [
      'Setup Bun',
      'Setup JDK',
      'Setup Android SDK',
      'Cache the pinned Gradle distribution',
      'Install Gradle (pinned distribution + sha256)',
      'Verify gradle availability',
      'Restore Gradle dependency cache',
      'Report the restored Gradle store',
      'Restore source-hashed lib/ (read-only)',
      'Install workspace deps',
      'Build lib/',
      'Enable KVM for emulator',
    ],
    extraGates: ["        if: always() && env.ANDROID_APPS != 'none'\n"],
  },
]

describe.each(LANES)('the $label shards and their fail-closed aggregator (native-device.yml)', (lane) => {
  const { platform, shardJob, aggJob, v } = lane
  const mapOf = (text: string): string | undefined => new RegExp(`\\n {6}${v}_SHARDS: '([^']+)'\\n`).exec(text)?.[1]

  it('the aggregator carries the required name, needs the shards and always runs', () => {
    const agg = jobBlock(aggJob)
    expect(agg).toContain(`    name: ${lane.aggName}\n`)
    expect(agg).toContain(`    needs: [changes, ${shardJob}]\n`)
    expect(agg).toContain('    if: always()\n')
    expect(agg).toContain('    runs-on: ubuntu-latest\n')
    expect(jobBlock(shardJob)).toContain('      fail-fast: false\n')
    expect(jobBlock(shardJob)).toContain(`    name: ${lane.label} shard \${{ matrix.shard }}\n`)
  })

  it("the aggregator's SELECTED is the shards' own if: without !cancelled()", () => {
    const shardIf = /\n {4}if: >-\n((?: {6}.*\n)+)/.exec(jobBlock(shardJob))?.[1]
    const selected = /\n {10}SELECTED: >-\n {12}\$\{\{\n((?: {14}.*\n)+) {12}\}\}\n/.exec(jobBlock(aggJob))?.[1]
    expect(shardIf, 'shard if').toBeDefined()
    expect(selected, 'aggregator SELECTED').toBeDefined()
    expect(flat(selected!)).toBe(flat(shardIf!).replace(' && !cancelled()', ''))
    expect(flat(shardIf!)).toContain(`needs.changes.outputs.${platform}-apps != 'none'`)
  })

  // Every combination the aggregator can see, run through its real script.
  const aggScript = (): string => {
    const block = jobBlock(aggJob)
    const at = block.indexOf('        run: |\n')
    expect(at).toBeGreaterThan(-1)

    return block
      .slice(at + '        run: |\n'.length)
      .split('\n')
      .filter((l) => l.startsWith('          ') || l === '')
      .map((l) => l.slice(10))
      .join('\n')
  }
  it.each(lane.agg)('shards %j, selected %j, planned %j, selection %j → exit %i', (shards, selected, planned, sel, code) => {
    const r = spawnSync('bash', ['-e', '-c', aggScript()], {
      cwd: REPO,
      env: { PATH: process.env.PATH, SHARDS: shards, SELECTED: selected, PLANNED: planned, [`${v}_SELECTED`]: sel },
      encoding: 'utf8',
    })
    expect(r.status, r.stdout + r.stderr).toBe(code)
    if (code === 1) expect(r.stdout + r.stderr).toContain('::error::[Pyreon]')
  })

  it('the aggregator checks out the plan script only when it has a plan to verify', () => {
    const agg = jobBlock(aggJob)
    expect(agg).toContain(`        if: needs.${shardJob}.result == 'success' && needs.changes.outputs.${platform}-shards != ''\n`)
    expect(agg).toContain('            scripts/native-shards.sh\n')
    expect(agg).toContain(`          PLANNED: \${{ needs.changes.outputs.${platform}-shards }}\n`)
    expect(agg).toContain(`          ${v}_SELECTED: \${{ needs.changes.outputs.${platform}-apps }}\n`)
    expect(agg).toContain(`bash scripts/native-shards.sh ${platform} plan`)
  })

  it('every app a step selects by is in exactly one shard, and there are two shards', () => {
    const shards = mapOf(jobBlock(shardJob))
    expect(shards, `${v}_SHARDS`).toBeDefined()
    const owner = new Map<string, string>()
    const names: string[] = []
    for (const entry of shards!.split(';')) {
      const [name, apps] = entry.split('=') as [string, string]
      names.push(name)
      for (const app of apps.split(' ').filter(Boolean)) {
        expect(owner.has(app), `${app} in two shards`).toBe(false)
        owner.set(app, name)
      }
    }
    expect(names).toEqual(['a', 'b'])
    // The matrix is the plan, or EVERY shard when there is none.
    expect(jobBlock(shardJob)).toContain(
      `        shard: \${{ fromJSON(needs.changes.outputs.${platform}-shards || '${JSON.stringify(names)}') }}\n`,
    )
    const step = new RegExp(`contains\\(format\\(' \\{0\\} ', env\\.${v}_APPS\\), ' ([\\w-]+) '\\)`, 'g')
    const keys = new Set([...deviceText.matchAll(step)].map((m) => m[1]!))
    expect(keys.size).toBeGreaterThanOrEqual(6)
    for (const key of keys) expect(owner.has(key), `${key} has a shard`).toBe(true)
    for (const app of owner.keys()) expect(keys.has(app), `${app} has steps`).toBe(true)
    // The step keys live in the shard job only.
    const outside = deviceText.replace(jobBlock(shardJob), '')
    expect([...outside.matchAll(step)].map((m) => m[0])).toEqual([])
  })

  it(`every examples/native-*/${platform} app on disk is in exactly one shard or explicitly excluded`, () => {
    const listed = mapOf(jobBlock(shardJob))!.split(';').flatMap((e) => e.split('=')[1]!.split(' ').filter(Boolean))
    const onDisk = deriveAppSurfaces(REPO)
      .filter((s) => s.platform === platform)
      .map((s) => s.app)
    expect(onDisk.length).toBeGreaterThanOrEqual(6)
    for (const app of onDisk) {
      const count = listed.filter((a) => a === app).length + (app in lane.notSharded ? 1 : 0)
      expect(count, `${app}: in ${count} of (shards, notSharded)`).toBe(1)
    }
    for (const app of Object.keys(lane.notSharded)) expect(onDisk, `${app} is excluded but not on disk`).toContain(app)
  })

  // The shard plan and selection, through the real script and the real map.
  const shardsScript = (args: string[], selected: string | undefined, extra: Record<string, string> = {}) =>
    spawnSync('bash', ['scripts/native-shards.sh', ...args], {
      cwd: REPO,
      env: { PATH: process.env.PATH, ...extra, ...(selected === undefined ? {} : { [`${v}_SELECTED`]: selected }) },
      encoding: 'utf8',
    })
  it.each(lane.plan)('plan: selection %j → %j (never an empty list)', (selected, want) => {
    const r = shardsScript([platform, 'plan'], selected)
    expect(r.status, r.stderr).toBe(0)
    expect(r.stdout.trim()).toBe(want)
    expect(r.stdout).not.toContain('[]')
  })
  it('plan reads only its own platform selection', () => {
    const other = v === 'IOS' ? 'ANDROID_SELECTED' : 'IOS_SELECTED'
    const r = shardsScript([platform, 'plan'], 'none', { [other]: 'all' })
    expect(r.status, r.stderr).toBe(0)
    expect(r.stdout).toBe('')
  })
  it.each(lane.select)('select: selection %j, shard %s → apps %j', (selected, shard, apps, extra) => {
    const r = shardsScript([platform, 'select', shard], selected)
    expect(r.status, r.stderr).toBe(0)
    expect(r.stdout).toBe(`${v}_APPS=${apps}\n${extra}`)
  })
  it.each([
    [[platform, 'plan'], 'bogus', 'which no shard owns'],
    [[platform, 'select', 'a'], 'bogus', 'which no shard owns'],
    // App names are matched exactly, never as a regex or a glob.
    ...['.*', 'a/b', 'counter.'].flatMap((sel): [string[], string, string][] => {
      const message = `the run selected ${lane.label} app '${sel}', which no shard owns`
      return [
        [[platform, 'plan'], sel, message],
        [[platform, 'select', 'a'], sel, message],
        [[platform, 'select', 'b'], sel, message],
      ]
    }),
    // A set selection that names no app is an error in both modes.
    [[platform, 'plan'], '   ', 'names no app'],
    [[platform, 'select', 'a'], '   ', 'names no app'],
    [[platform, 'select', 'b'], ' \t ', 'names no app'],
    [[platform, 'select', 'c'], 'all', `unknown ${lane.label} shard 'c'`],
    [[platform], 'all', 'usage'],
    [[], 'all', 'usage'],
    [['windows', 'plan'], 'all', 'usage'],
  ])('%j with selection %j fails closed', (args, selected, message) => {
    const r = shardsScript(args, selected)
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('::error::[Pyreon] ')
    expect(r.stderr).toContain(message)
    expect(r.stdout).toBe('')
  })
  it('the map checks fail closed: an app in two shards, an app with steps but no shard', () => {
    const tmp = resolve(mkdtempSync(resolve(tmpdir(), `${platform}-shards-`)), 'wf.yml')
    const run = (text: string) => {
      writeFileSync(tmp, text)
      return spawnSync('bash', ['scripts/native-shards.sh', platform, 'plan'], {
        cwd: REPO,
        env: { PATH: process.env.PATH, WORKFLOW: tmp },
        encoding: 'utf8',
      })
    }
    const map = mapOf(deviceText)!
    const twice = run(deviceText.replace(`${v}_SHARDS: '${map}'`, `${v}_SHARDS: '${map} ${lane.twice}'`))
    expect(twice.status).toBe(1)
    expect(twice.stderr).toContain(`'${lane.twice}' is in shard a and shard b`)
    expect(map).toContain(` ${lane.missing}`)
    const missing = run(deviceText.replace(`${v}_SHARDS: '${map}'`, `${v}_SHARDS: '${map.replace(` ${lane.missing}`, '')}'`))
    expect(missing.status).toBe(1)
    expect(missing.stderr).toContain(`${lane.label} app '${lane.missing}' has steps but no shard`)
    const dupShard = run(deviceText.replace(`${v}_SHARDS: '${map}'`, `${v}_SHARDS: '${map};a=zzz'`))
    expect(dupShard.status).toBe(1)
    expect(dupShard.stderr).toContain("shard 'a' is listed twice")
    const extra = run(deviceText.replace(`${v}_SHARDS: '${map}'`, `${v}_SHARDS: '${map};c=zzz'`))
    expect(extra.status).toBe(1)
    expect(extra.stderr).toContain("it must list exactly 'a b'")
    const regexApp = run(deviceText.replace(`${v}_SHARDS: '${map}'`, `${v}_SHARDS: '${map.replace('a=', 'a=.* ')}'`))
    // `.*` in the map owns nothing but itself: the real apps keep their shards.
    expect(regexApp.status, regexApp.stderr).toBe(0)
    const none = run(deviceText.replace(`      ${v}_SHARDS: '${map}'\n`, ''))
    expect(none.status).toBe(1)
    expect(none.stderr).toContain(`exactly one ${v}_SHARDS line`)
  })

  it('the changes job plans the matrix from the final selection, not continue-on-error', () => {
    const changes = jobBlock('changes')
    expect(changes).toContain(`      ${platform}-shards: \${{ steps.plan.outputs.${platform}-shards }}\n`)
    const at = changes.indexOf('      - name: Plan the device-lane shards\n')
    expect(at).toBeGreaterThan(-1)
    const step = changes.slice(at)
    expect(step).toContain(
      `          ${v}_SELECTED: \${{ steps.compare.outputs.${platform}-apps || steps.detect.outputs.${platform}-apps }}\n`,
    )
    expect(step).toContain(`bash scripts/native-shards.sh ${platform} plan`)
    expect(step).toContain(`echo "${platform}-shards=$`)
    expect(step).not.toContain('continue-on-error')
  })

  it('the first shard step selects its apps; no step keeps a dead `== all` arm', () => {
    const block = jobBlock(shardJob)
    expect(block).toContain(`      ${v}_SELECTED: \${{ needs.changes.outputs.${platform}-apps || 'all' }}\n`)
    expect(block).toContain(`bash scripts/native-shards.sh ${platform} select "$SHARD"`)
    const steps = block.split('\n      - name: ')
    expect(steps[1]).toMatch(/^Checkout\n/)
    expect(steps[2]).toMatch(/^Select this shard's apps\n/)
    // The select step never writes `all`.
    expect(block).not.toMatch(new RegExp(`${v}_APPS\\W+(==|=)\\W*'?all`))
  })

  it('a shard with nothing to do runs no prelude step', () => {
    const block = jobBlock(shardJob)
    for (const step of lane.prelude) {
      const at = block.indexOf(`      - name: ${step}`)
      expect(at, step).toBeGreaterThan(-1)
      const body = block.slice(at, block.indexOf('\n      - ', at + 1))
      expect(body, step).toContain(`        if: env.${v}_APPS != 'none'\n`)
    }
    for (const gate of lane.extraGates) expect(block).toContain(gate)
  })

  it('each shard uploads under its own artifact name (two cells cannot share one)', () => {
    const names = [...jobBlock(shardJob).matchAll(/uses: actions\/upload-artifact@[^\n]+\n {8}with:\n {10}name: ([^\n]+)\n/g)].map(
      (m) => m[1]!,
    )
    expect(names.length).toBeGreaterThanOrEqual(1)
    for (const name of names) expect(name, name).toContain('${{ matrix.shard }}')
  })
})

describe('the Android shards keep separate Gradle dependency stores', () => {
  it('the restore and the save key on the shard; the restore falls back to any store of the version', () => {
    const block = jobBlock('android-shard')
    const keys = [...block.matchAll(/\n {10}key: (gradle-deps-[^\n]+)\n/g)].map((m) => m[1]!)
    expect(keys).toHaveLength(2)
    expect(keys[0]).toBe(keys[1])
    expect(keys[0]).toMatch(/^gradle-deps-\$\{\{ runner\.os \}\}-g\$\{\{ env\.GRADLE_VERSION \}\}-\$\{\{ matrix\.shard \}\}-\$\{\{ hashFiles\(/)
    expect(block).toContain(
      '          restore-keys: |\n' +
        '            gradle-deps-${{ runner.os }}-g${{ env.GRADLE_VERSION }}-${{ matrix.shard }}-\n' +
        '            gradle-deps-${{ runner.os }}-g${{ env.GRADLE_VERSION }}-\n',
    )
  })
})

describe("the changes job's timeout", () => {
  it('exceeds the sum of its steps\' timeouts', () => {
    const changes = jobBlock('changes')
    const job = Number(/\n {4}timeout-minutes: (\d+)\n/.exec(changes)?.[1])
    const steps = changes.split('\n      - ').slice(1)
    expect(steps.length).toBeGreaterThanOrEqual(8)
    let sum = 0
    for (const step of steps) {
      const t = /\n {8}timeout-minutes: (\d+)\n/.exec('\n' + step)?.[1]
      expect(t, `step without timeout: ${step.split('\n')[0]}`).toBeDefined()
      sum += Number(t)
    }
    // Set-up and clean-up take a minute or two; keep at least 3 of room.
    expect(job).toBeGreaterThanOrEqual(sum + 3)
  })
})

// The gates between the plan and the shards. Each of these, lost, would let a
// required device check pass without building anything.
describe('the Rust half of the web compiler', () => {
  it.each([
    [VALIDATE, validateText],
    [DEVICE, deviceText],
  ])('is compiled by no step of %s that builds lib/', (_file, text) => {
    const off = "PYREON_BOOTSTRAP_SKIP_NATIVE: '1'"
    const everywhere = /^env:\n((?: {2}.*\n)*)/m.exec(text)?.[1]?.includes(off) === true
    const steps = text.split(/\n {6}- (?=name:|uses:)/).filter((step) => /^ +(?:run: |\()?.*bun scripts\/bootstrap\.ts/m.test(step.replace(/^ *#.*$/gm, '')))

    expect(steps.length).toBeGreaterThan(1)
    expect(steps.filter((step) => !everywhere && !step.includes(off))).toEqual([])
  })
})

describe('the plan reaches the shards (native-device.yml)', () => {
  const code = deviceText.replace(/^\s*#.*$/gm, '')

  // A read of an output that does not exist is an empty string, not an error:
  // without `native`, every pull request reads as "not native".
  it('every changes output a job reads is declared, and native is the classifier verdict', () => {
    const declared = new Set([...(/\n {4}outputs:\n((?: {6}.*\n)+)/.exec(jobBlock('changes'))?.[1] ?? '').matchAll(/^ {6}([\w-]+):/gm)].map((m) => m[1]!))
    const read = new Set([...code.matchAll(/needs\.changes\.outputs\.([\w-]+)/g)].map((m) => m[1]!))
    expect(read).toContain('native')
    expect(read).toContain('ios-shards')
    expect(read).toContain('android-shards')
    for (const name of read) expect(declared, name).toContain(name)
    expect(jobBlock('changes')).toContain('      native: ${{ steps.detect.outputs.run }}\n')
    expect(jobBlock('changes')).toContain('        id: detect\n')
    expect(CLASSIFIER).toContain("out('run', String(d.run))")
  })

  it('an edit to the shard script starts both device lanes with every app', () => {
    const d = device(['scripts/native-shards.sh'], same(DEVICE, deviceText))
    expect(d.run).toBe(true)
    expect(d.selection.ios).toBe('all')
    expect(d.selection.android).toBe('all')
    // ...and the fingerprint, which narrows that selection, hashes it.
    expect(workflowScripts(REPO)).toContain('scripts/native-shards.sh')
    // Every shard script the workflow runs is this one.
    const run = new Set([...code.matchAll(/scripts\/[\w-]*shards\.sh/g)].map((m) => m[0]))
    expect([...run]).toEqual(['scripts/native-shards.sh'])
  })

  describe.each(SELECT_GUARDS)('$job', ({ job, v, planned, app }) => {
    const step = (): string => {
      const text = jobBlock(job)
      const at = text.indexOf("      - name: Select this shard's apps\n")
      expect(at).toBeGreaterThan(-1)
      const body = text.slice(at)
      expect(body).toContain(`          PLANNED: \${{ needs.changes.outputs.${planned} }}\n`)

      return body
        .slice(body.indexOf('        run: |\n') + '        run: |\n'.length)
        .split(/\n(?! {10}|\n)/)[0]!
        .split('\n')
        .map((l) => l.slice(10))
        .join('\n')
    }
    // `sel` replaces the shard script's output, so a broken script is simulated.
    const select = (plan: string, sel: string) => {
      const dir = mkdtempSync(resolve(tmpdir(), 'select-step-'))
      mkdirSync(resolve(dir, 'scripts'))
      writeFileSync(resolve(dir, 'scripts/native-shards.sh'), `echo '${v}_APPS=${sel}'\n`)
      const env = resolve(dir, 'env')
      writeFileSync(env, '')
      const r = spawnSync('bash', ['-e', '-c', step()], {
        cwd: dir,
        env: { PATH: process.env.PATH, SHARD: 'a', PLANNED: plan, [`${v}_SELECTED`]: 'all', GITHUB_ENV: env },
        encoding: 'utf8',
      })

      return { status: r.status, out: r.stdout + r.stderr, env: readFileSync(env, 'utf8') }
    }

    it('a planned shard that selects no app fails', () => {
      const r = select('["a"]', 'none')
      expect(r.status, r.out).toBe(1)
      expect(r.out).toContain('::error::[Pyreon] shard a was planned')
      expect(r.env).toBe('')
    })
    it('a planned shard with an app, and an unplanned (fallback) shard without one, go on', () => {
      expect(select('["a"]', app)).toMatchObject({ status: 0, env: `${v}_APPS=${app}\n` })
      expect(select('', 'none')).toMatchObject({ status: 0, env: `${v}_APPS=none\n` })
    })
  })
})
