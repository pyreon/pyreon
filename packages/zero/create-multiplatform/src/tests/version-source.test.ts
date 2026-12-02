// One version source drives both stores' version numbers (REL-3).
//
// Before this, every app spelled its version four times: `versionCode = 1` and
// `versionName = "0.0.1"` in the Android module, `CFBundleShortVersionString`
// and `CFBundleVersion` in ios/project.yml (and again in the committed
// Info.plist that XcodeGen regenerates from it). A release bump that missed one
// of them ships two platforms with different versions, and the retained crash
// symbols (filed under `<version>-<build>`) under two different keys.
//
// The contract, for the scaffold and every example app:
//   - `version.xcconfig` at the app root sets MARKETING_VERSION and a
//     whole-number CURRENT_PROJECT_VERSION;
//   - Android: the module pastes GRADLE_VERSION_READER verbatim and assigns
//     versionCode / versionName from it, with no literal left;
//   - iOS: the app target takes the file as its base configuration for Debug
//     and Release, and Info.plist (spec and committed file) reads the two
//     build settings, with no literal left;
//   - real XcodeGen (when installed) turns that into a baseConfigurationReference
//     on both of the app target's configurations, and sets neither key itself
//     (a target setting would silently win over the xcconfig).

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { buildScaffold, GRADLE_VERSION_READER, VERSION_XCCONFIG } from '../scaffold'

const repo = fileURLToPath(new URL('../../../../../', import.meta.url))

interface AppFiles {
  name: string
  xcconfig: string | undefined
  gradle: string
  projectYml: string
  infoPlist: string
}

/** The xcconfig's `KEY = value` lines, `//` comments removed — the rule the Gradle reader applies. */
export function readXcconfig(text: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const raw of text.split('\n')) {
    const line = raw.split('//')[0]!.trim()
    const eq = line.indexOf('=')
    if (eq < 0) continue
    const key = line.slice(0, eq).trim()
    if (!out.has(key)) out.set(key, line.slice(eq + 1).trim())
  }

  return out
}

/** What is wrong with an app's version wiring, as readable lines (empty when it is right). */
export function versionSourceProblems(app: AppFiles): string[] {
  const problems: string[] = []
  if (app.xcconfig === undefined) return [`${app.name}: no version.xcconfig at the app root`]
  const values = readXcconfig(app.xcconfig)
  if (!values.get('MARKETING_VERSION')) problems.push(`${app.name}: version.xcconfig sets no MARKETING_VERSION`)
  const build = values.get('CURRENT_PROJECT_VERSION') ?? ''
  if (!/^[1-9][0-9]{0,9}$/.test(build) || Number(build) > 2_100_000_000) {
    problems.push(`${app.name}: CURRENT_PROJECT_VERSION "${build}" is not a valid Android versionCode`)
  }

  if (!app.gradle.includes(GRADLE_VERSION_READER)) {
    problems.push(`${app.name}: android/app/build.gradle.kts does not contain GRADLE_VERSION_READER verbatim`)
  }
  if (!/^\s*versionCode = pyreonVersionCode\(\)$/m.test(app.gradle)) {
    problems.push(`${app.name}: versionCode is not read from version.xcconfig`)
  }
  if (!/^\s*versionName = pyreonVersion\("MARKETING_VERSION"\)$/m.test(app.gradle)) {
    problems.push(`${app.name}: versionName is not read from version.xcconfig`)
  }
  if (/^\s*version(Code|Name)\s*=\s*["0-9]/m.test(app.gradle)) {
    problems.push(`${app.name}: a literal versionCode / versionName is still in the Gradle module`)
  }

  if (!/^ {4}configFiles:\n {6}Debug: \.\.\/version\.xcconfig\n {6}Release: \.\.\/version\.xcconfig$/m.test(app.projectYml)) {
    problems.push(`${app.name}: the iOS app target does not take ../version.xcconfig as its Debug and Release configuration`)
  }
  for (const [key, setting] of [
    ['CFBundleShortVersionString', 'MARKETING_VERSION'],
    ['CFBundleVersion', 'CURRENT_PROJECT_VERSION'],
  ] as const) {
    if (!app.projectYml.includes(`${key}: $(${setting})`)) problems.push(`${app.name}: project.yml ${key} does not read $(${setting})`)
    const plist = new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(app.infoPlist)?.[1]
    if (plist !== `$(${setting})`) problems.push(`${app.name}: Info.plist ${key} is "${plist}", not $(${setting})`)
  }

  return problems
}

function scaffoldApp(): AppFiles {
  const files = buildScaffold({ name: 'my-app' })
  const at = (path: string): string | undefined => files.find((f) => f.path === path)?.content

  return {
    name: 'scaffold',
    xcconfig: at('version.xcconfig'),
    gradle: at('android/app/build.gradle.kts') ?? '',
    projectYml: at('ios/project.yml') ?? '',
    infoPlist: at('ios/Info.plist') ?? '',
  }
}

/** Every example app with both native hosts (`examples/native-<app>/{ios,android}`). */
const exampleApps: AppFiles[] = readdirSync(join(repo, 'examples'))
  .filter((d) => d.startsWith('native-'))
  .filter((d) => existsSync(join(repo, 'examples', d, 'ios', 'project.yml')))
  .filter((d) => existsSync(join(repo, 'examples', d, 'android', 'app', 'build.gradle.kts')))
  .sort()
  .map((d) => {
    const at = (p: string): string => readFileSync(join(repo, 'examples', d, p), 'utf8')
    const xc = join(repo, 'examples', d, 'version.xcconfig')

    return {
      name: `examples/${d}`,
      xcconfig: existsSync(xc) ? readFileSync(xc, 'utf8') : undefined,
      gradle: at('android/app/build.gradle.kts'),
      projectYml: at('ios/project.yml'),
      infoPlist: at('ios/Info.plist'),
    }
  })

describe('one version source drives both native builds', () => {
  it('finds the example apps', () => {
    // A moved directory must not turn the per-app rule into a vacuous pass.
    expect(exampleApps.map((a) => a.name)).toEqual(
      expect.arrayContaining(['examples/native-todomvc', 'examples/native-tasks', 'examples/native-router-demo']),
    )
    expect(exampleApps.length).toBeGreaterThanOrEqual(6)
  })

  it('the scaffold ships version.xcconfig as written in VERSION_XCCONFIG', () => {
    expect(scaffoldApp().xcconfig).toBe(VERSION_XCCONFIG)
    expect(readXcconfig(VERSION_XCCONFIG)).toEqual(
      new Map([
        ['MARKETING_VERSION', '0.0.1'],
        ['CURRENT_PROJECT_VERSION', '1'],
      ]),
    )
  })

  it.each([scaffoldApp(), ...exampleApps].map((a) => [a.name, a] as const))('%s', (_name, app) => {
    expect(versionSourceProblems(app)).toEqual([])
  })

  it('the checker names each way the wiring can break', () => {
    const good = scaffoldApp()
    const broken: [string, AppFiles][] = [
      ['no version.xcconfig', { ...good, xcconfig: undefined }],
      ['a non-integer build number', { ...good, xcconfig: VERSION_XCCONFIG.replace('CURRENT_PROJECT_VERSION = 1', 'CURRENT_PROJECT_VERSION = 1.2') }],
      ['a literal versionCode', { ...good, gradle: good.gradle.replace('versionCode = pyreonVersionCode()', 'versionCode = 1') }],
      ['a literal versionName', { ...good, gradle: good.gradle.replace('versionName = pyreonVersion("MARKETING_VERSION")', 'versionName = "0.0.1"') }],
      ['no reader', { ...good, gradle: good.gradle.replace(GRADLE_VERSION_READER, '') }],
      ['no configFiles', { ...good, projectYml: good.projectYml.replace('      Release: ../version.xcconfig\n', '') }],
      ['a literal in project.yml', { ...good, projectYml: good.projectYml.replace('$(MARKETING_VERSION)', '0.0.1') }],
      ['a literal in Info.plist', { ...good, infoPlist: good.infoPlist.replace('$(CURRENT_PROJECT_VERSION)', '1') }],
    ]
    for (const [what, app] of broken) expect(versionSourceProblems(app), what).not.toEqual([])
  })
})

const hasXcodegen = spawnSync('xcodegen', ['--version'], { encoding: 'utf8' }).status === 0

describe('the iOS app target reads version.xcconfig — real XcodeGen output', () => {
  it('xcodegen is available (required under PYREON_REQUIRE_NATIVE_VALIDATE=1)', () => {
    if (!hasXcodegen && process.env.PYREON_REQUIRE_NATIVE_VALIDATE === '1') {
      throw new Error('xcodegen not found on PATH (PYREON_REQUIRE_NATIVE_VALIDATE=1) — install with `brew install xcodegen`')
    }
    if (!hasXcodegen) console.warn('[version-source] SKIPPED: xcodegen not installed — the .pbxproj assertion did not run')
    expect(true).toBe(true)
  })

  it.skipIf(!hasXcodegen)('both app configurations are based on version.xcconfig and set neither key', () => {
    const root = mkdtempSync(join(tmpdir(), 'version-source-'))
    try {
      for (const f of buildScaffold({ name: 'my-app' })) {
        if (!f.path.startsWith('ios/') && f.path !== 'version.xcconfig') continue
        const full = join(root, f.path)
        mkdirSync(join(full, '..'), { recursive: true })
        writeFileSync(full, f.content)
      }
      for (const p of ['native-runtime-swift', 'native-router-swift']) mkdirSync(join(root, 'ios/PyreonPackages', p), { recursive: true })
      // project.yml's preGenCommand runs scripts/build-ios.sh first; this project is generated, never built.
      mkdirSync(join(root, 'scripts'), { recursive: true })
      writeFileSync(join(root, 'scripts/build-ios.sh'), 'exit 0\n')
      const res = spawnSync('xcodegen', ['generate', '--quiet'], { cwd: join(root, 'ios'), encoding: 'utf8' })
      expect(res.status, res.stderr + res.stdout).toBe(0)
      const pbx = readFileSync(join(root, 'ios/MyApp.xcodeproj/project.pbxproj'), 'utf8')

      const fileRef = /([0-9A-F]{24}) \/\* version\.xcconfig \*\/ = \{isa = PBXFileReference;/.exec(pbx)?.[1]
      expect(fileRef, 'version.xcconfig is not a file reference in the project').toBeTruthy()
      // The app target's configuration list, then each configuration in it.
      const listId = /\/\* MyApp \*\/ = \{\s*isa = PBXNativeTarget;\s*buildConfigurationList = ([0-9A-F]{24})/.exec(pbx)?.[1]
      expect(listId).toBeTruthy()
      const list = new RegExp(`${listId} /\\* [^*]+ \\*/ = \\{\\s*isa = XCConfigurationList;\\s*buildConfigurations = \\(([\\s\\S]*?)\\);`).exec(pbx)?.[1] ?? ''
      const configIds = [...list.matchAll(/([0-9A-F]{24}) \/\* (\w+) \*\//g)].map((m) => ({ id: m[1]!, name: m[2]! }))
      expect(configIds.map((c) => c.name).sort()).toEqual(['Debug', 'Release'])
      for (const { id, name } of configIds) {
        const body = new RegExp(`${id} /\\* ${name} \\*/ = \\{\\s*isa = XCBuildConfiguration;([\\s\\S]*?)\\n\\t\\t\\};`).exec(pbx)?.[1] ?? ''
        expect(body, `${name} is not based on version.xcconfig`).toContain(`baseConfigurationReference = ${fileRef}`)
        // A target-level value would win over the xcconfig and pin the version again.
        expect(body).not.toMatch(/\b(MARKETING_VERSION|CURRENT_PROJECT_VERSION) =/)
      }
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
