// A fresh checkout of a scaffolded app must build with ONE command (#4963).
//
// The native build systems fix their source lists before any build step runs: Gradle at CONFIGURATION time (a
// source set's directories), XcodeGen when `xcodegen generate` writes the project. The lists come from
// `pyreon-native wire` (and, on iOS, the PMTC emit), whose outputs are gitignored. Before #4963 the Android module
// read `pyreon-native.srcdirs` at configuration time while wire ran in the `pyreonCompile` TASK, i.e. later, so the
// first `gradle assembleDebug` of a fresh checkout (and the first after installing a package) compiled the
// hard-coded base runtimes only and failed with `Unresolved reference 'PyreonWebView'`. The second run passed.
//
// What this file locks, without a toolchain:
//   - Android: wire runs inside build.gradle.kts, BEFORE the source set and the dependencies read its files, through
//     `node <the bin native-cli publishes>` with `--json` (the configuration-cache fingerprint), and every failure
//     is a `[Pyreon]` message naming the command;
//   - both build scripts refuse to run `npx pyreon-native` without an install, naming `npm install`;
//   - iOS: `xcodegen generate` stages first (preGenCommand), and an Xcode build whose project lists a different
//     file set than the one it just staged stops with the command that fixes it.
// The real Gradle configuration of a fresh scaffold runs in CI: scripts/native-scaffold-first-gradle.ts, in the
// Android job of native-device.yml.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { buildScaffold, GRADLE_NATIVE_WIRING, SH_REQUIRE_NATIVE_CLI, SH_XCODE_PROJECT_CURRENT } from '../scaffold'

const REPO = fileURLToPath(new URL('../../../../../', import.meta.url))
const files = buildScaffold({ name: 'demo-app' })

const get = (p: string): string => {
  const f = files.find((x) => x.path === p)
  if (!f) throw new Error(`scaffold has no ${p}`)
  return f.content
}

const temps: string[] = []

const temp = (prefix: string): string => {
  const d = mkdtempSync(join(tmpdir(), prefix))
  temps.push(d)
  return d
}

afterEach(() => {
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true })
})

const bash = (script: string, env: Record<string, string> = {}): { status: number | null; out: string } => {
  const r = spawnSync('bash', ['-c', script], { encoding: 'utf8', env: { ...process.env, ...env } })
  return { status: r.status, out: `${r.stdout}${r.stderr}` }
}

describe('Android: the native source roots are resolved while Gradle configures (#4963)', () => {
  const gradle = get('android/app/build.gradle.kts')

  it('the app module carries the wiring block verbatim', () => {
    expect(gradle).toContain(GRADLE_NATIVE_WIRING)
  })

  it('wire runs before anything reads the files it writes', () => {
    const at = (text: string): number => {
      const i = gradle.indexOf(text)
      expect(i, text).toBeGreaterThan(-1)
      return i
    }
    const wire = at('providers.exec {')
    const readSrcDirs = at('file("pyreon-native.srcdirs").readLines()')
    // Wire, then its list is read, then android {} configures the source set from it.
    expect(wire).toBeLessThan(readSrcDirs)
    expect(readSrcDirs).toBeLessThan(at('\nandroid {'))
    expect(readSrcDirs).toBeLessThan(at('directories.addAll(pyreonKotlinSrcDirs)'))
    // The other two files wire writes are read after it too.
    expect(wire).toBeLessThan(at('file("pyreon-native.dependencies")'))
    expect(wire).toBeLessThan(at('file("pyreon-native-rules.pro")'))
  })

  it('the source set compiles exactly the wired list, with no hard-coded fallback', () => {
    // The old fallback (the two base runtimes) is what a fresh checkout silently compiled.
    expect(gradle).not.toMatch(/node_modules\/@pyreon\/native-(runtime|router)-kotlin/)
    expect(gradle.match(/directories\.add/g)).toHaveLength(1)
  })

  it('wire writes the file the module reads and prints the whole wiring (the configuration-cache input)', () => {
    expect(GRADLE_NATIVE_WIRING).toContain('"--android-out=" + file("pyreon-native.srcdirs").path')
    expect(GRADLE_NATIVE_WIRING).toContain('"--app=" + pyreonAppDir.path')
    // `--json` puts the resolved wiring on stdout: Gradle re-runs the process to check a cached configuration
    // and a different output (a package installed or removed) invalidates it.
    expect(GRADLE_NATIVE_WIRING).toContain('"--json"')
    expect(GRADLE_NATIVE_WIRING).toContain('providers.exec')
  })

  it('starts the bin @pyreon/native-cli publishes, through node rather than npx', () => {
    const cliDir = join(REPO, 'packages/native/cli')
    const bin = (JSON.parse(readFileSync(join(cliDir, 'package.json'), 'utf8')) as { bin: Record<string, string> }).bin[
      'pyreon-native'
    ]!.replace(/^\.\//, '')
    expect(existsSync(join(cliDir, bin))).toBe(true)
    expect(GRADLE_NATIVE_WIRING).toContain(`"node_modules/@pyreon/native-cli/${bin}"`)
    expect(GRADLE_NATIVE_WIRING).toContain('providers.gradleProperty("pyreon.node").getOrElse("node")')
    expect(GRADLE_NATIVE_WIRING).not.toContain('npx')
  })

  it('every way it can fail throws a [Pyreon] message', () => {
    const thrown = [...GRADLE_NATIVE_WIRING.matchAll(/GradleException\(\s*"([^"]*)/g)].map((m) => m[1])
    expect(thrown).toHaveLength(3)
    for (const message of thrown) expect(message?.startsWith('[Pyreon] ')).toBe(true)
    // Not installed: say to install. Wire failed: surface its stderr. Exit status is checked, not ignored.
    expect(GRADLE_NATIVE_WIRING).toContain('Install the app\'s dependencies first')
    expect(GRADLE_NATIVE_WIRING).toContain('pyreonWire.standardError.asText.get()')
    expect(GRADLE_NATIVE_WIRING).toContain('if (pyreonWireExit != 0)')
  })
})

describe('build scripts refuse to run without an install', () => {
  for (const script of ['scripts/build-ios.sh', 'scripts/build-android.sh']) {
    it(`${script} checks for @pyreon/native-cli before its first npx`, () => {
      const text = get(script)
      expect(text).toContain(SH_REQUIRE_NATIVE_CLI)
      expect(text.indexOf(SH_REQUIRE_NATIVE_CLI)).toBeLessThan(text.indexOf('npx '))
    })
  }

  const guard = (projectDir: string) => bash(`set -euo pipefail\nPROJECT_DIR="${projectDir}"\n${SH_REQUIRE_NATIVE_CLI}echo PASSED`)

  it('names npm install when no node_modules has the CLI', () => {
    const app = temp('pyreon-guard-')
    const r = guard(app)
    expect(r.status).toBe(1)
    expect(r.out).toContain('[Pyreon] @pyreon/native-cli is not installed')
    expect(r.out).toContain(`npm install in ${app}`)
    expect(r.out).not.toContain('PASSED')
  })

  it('accepts an install hoisted to a parent directory (monorepo layout)', () => {
    const root = temp('pyreon-guard-hoisted-')
    mkdirSync(join(root, 'node_modules/@pyreon/native-cli'), { recursive: true })
    writeFileSync(join(root, 'node_modules/@pyreon/native-cli/package.json'), '{}')
    const app = join(root, 'apps/mobile')
    mkdirSync(app, { recursive: true })
    const r = guard(app)
    expect(r.status, r.out).toBe(0)
    expect(r.out).toContain('PASSED')
  })
})

describe('iOS: xcodegen generate stages first, and a stale project is named', () => {
  it('project.yml runs the staging script before XcodeGen reads the spec', () => {
    const yml = get('ios/project.yml')
    expect(yml).toMatch(/^options:\n(?: {2}.*\n|\s*#.*\n)*? {2}preGenCommand: bash \.\.\/scripts\/build-ios\.sh$/m)
  })

  it('build-ios.sh ends with the project check', () => {
    expect(get('scripts/build-ios.sh').trimEnd().endsWith(SH_XCODE_PROJECT_CURRENT.trimEnd())).toBe(true)
  })

  // The exact shape XcodeGen writes for a `type: group` source.
  const pbxproj = (groups: Record<string, string[]>): string => {
    let n = 0
    const id = () => String(++n).padStart(24, '0')
    const refs: string[] = []
    const blocks: string[] = []
    for (const [group, names] of Object.entries(groups)) {
      const children: string[] = []
      for (const name of names) {
        const ref = id()
        refs.push(`\t\t${id()} /* ${name} in Sources */ = {isa = PBXBuildFile; fileRef = ${ref} /* ${name} */; };`)
        refs.push(`\t\t${ref} /* ${name} */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = "${name}"; sourceTree = "<group>"; };`)
        children.push(`\t\t\t\t${ref} /* ${name} */,`)
      }
      blocks.push(`\t\t${id()} /* ${group} */ = {\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = (\n${children.join('\n')}\n\t\t\t);\n\t\t\tpath = ${group};\n\t\t\tsourceTree = "<group>";\n\t\t};`)
    }

    return `// !$*UTF8*$!\n{\n\tobjects = {\n${refs.join('\n')}\n${blocks.join('\n')}\n\t};\n}\n`
  }

  const app = (onDisk: Record<string, string[]>, listed: Record<string, string[]>): { dir: string; project: string } => {
    const dir = temp('pyreon-xcode-current-')
    for (const [group, names] of Object.entries(onDisk)) {
      mkdirSync(join(dir, 'ios', group), { recursive: true })
      for (const name of names) writeFileSync(join(dir, 'ios', group, name), '')
    }
    const project = join(dir, 'ios/DemoApp.xcodeproj')
    mkdirSync(project, { recursive: true })
    writeFileSync(join(project, 'project.pbxproj'), pbxproj(listed))

    return { dir, project }
  }
  const check = (dir: string, project?: string) =>
    bash(`set -euo pipefail\nPROJECT_DIR="${dir}"\n${SH_XCODE_PROJECT_CURRENT}echo PASSED`, project ? { PROJECT_FILE_PATH: project } : {})

  const current = { generated: ['App.swift'], PyreonNative: ['PyreonRuntime-PyreonWebView.swift'] }

  it('passes when the project lists what was staged', () => {
    const { dir, project } = app(current, current)
    const r = check(dir, project)
    expect(r.status, r.out).toBe(0)
  })

  it('names a file staged since the project was generated (a package installed, a .tsx added)', () => {
    const { dir, project } = app(
      { ...current, PyreonNative: [...current.PyreonNative, 'PyreonRuntime-PyreonStorage.swift'] },
      current,
    )
    const r = check(dir, project)
    expect(r.status).toBe(1)
    expect(r.out).toContain('error: [Pyreon] The Xcode project is older')
    expect(r.out).toContain('ios/PyreonNative/PyreonRuntime-PyreonStorage.swift (new)')
    expect(r.out).toContain('cd ios && xcodegen generate')
  })

  it('names a file the project lists that is no longer staged (a package removed)', () => {
    const { dir, project } = app({ generated: ['App.swift'] }, current)
    const r = check(dir, project)
    expect(r.status).toBe(1)
    expect(r.out).toContain('ios/PyreonNative/PyreonRuntime-PyreonWebView.swift (removed)')
    expect(r.out).not.toContain('App.swift (')
  })

  it('does nothing outside an Xcode build (npm run build:ios, the preGenCommand)', () => {
    const { dir } = app({ ...current, generated: ['App.swift', 'Extra.swift'] }, current)
    const r = check(dir)
    expect(r.status, r.out).toBe(0)
  })

  const hasXcodegen = spawnSync('xcodegen', ['--version'], { encoding: 'utf8' }).status === 0

  it.skipIf(!hasXcodegen)('agrees with a project real XcodeGen generated, and flags a file staged after it', () => {
    const root = temp('pyreon-xcode-real-')
    for (const f of files) {
      if (!f.path.startsWith('ios/') && f.path !== 'version.xcconfig') continue
      mkdirSync(dirname(join(root, f.path)), { recursive: true })
      writeFileSync(join(root, f.path), f.content)
    }
    // Stand-ins for what build-ios.sh stages (the preGenCommand is stubbed: nothing is installed here).
    mkdirSync(join(root, 'scripts'), { recursive: true })
    writeFileSync(join(root, 'scripts/build-ios.sh'), 'exit 0\n')
    for (const p of ['native-runtime-swift', 'native-router-swift']) mkdirSync(join(root, 'ios/PyreonPackages', p), { recursive: true })
    for (const [group, name] of [
      ['generated', 'App.swift'],
      ['PyreonNative', 'PyreonRuntime-PyreonWebView.swift'],
    ] as const) {
      mkdirSync(join(root, 'ios', group), { recursive: true })
      writeFileSync(join(root, 'ios', group, name), '')
    }
    const gen = spawnSync('xcodegen', ['generate', '--quiet'], { cwd: join(root, 'ios'), encoding: 'utf8' })
    expect(gen.status, gen.stderr + gen.stdout).toBe(0)
    const project = join(root, 'ios/DemoApp.xcodeproj')
    expect(check(root, project).status).toBe(0)
    writeFileSync(join(root, 'ios/generated/Settings.swift'), '')
    const stale = check(root, project)
    expect(stale.status).toBe(1)
    expect(stale.out).toContain('ios/generated/Settings.swift (new)')
  })
})
