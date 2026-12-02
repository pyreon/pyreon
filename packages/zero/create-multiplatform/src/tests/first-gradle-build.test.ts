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
// The real Gradle configuration of a fresh scaffold runs in CI: scripts/scaffold-first-gradle-config.ts, in the
// Android job of native-device.yml.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildScaffold,
  GRADLE_NATIVE_WIRING,
  NODE_INSTALL_LOCATIONS,
  NODE_MIN_MAJOR,
  SH_REQUIRE_NATIVE_CLI,
  SH_RESOLVE_NODE,
  SH_XCODE_PROJECT_CURRENT,
} from '../scaffold'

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

/** `env` values of `undefined` remove the variable (as `env -i` would). */
const bash = (script: string, env: Record<string, string | undefined> = {}): { status: number | null; out: string } => {
  const merged: Record<string, string> = {}
  for (const [k, v] of Object.entries({ ...process.env, ...env })) if (v !== undefined) merged[k] = v
  const r = spawnSync('bash', ['-c', script], { encoding: 'utf8', env: merged })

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
    const readSrcDirs = at('pyreonSrcDirsFile.readLines()')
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
    expect(GRADLE_NATIVE_WIRING).toContain('val pyreonSrcDirsFile: File = file("pyreon-native.srcdirs")')
    expect(GRADLE_NATIVE_WIRING).toContain('"--android-out=" + pyreonSrcDirsFile.path')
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
    expect(GRADLE_NATIVE_WIRING).toContain('pyreonNode.path, pyreonNativeCli.path, "wire"')
    expect(GRADLE_NATIVE_WIRING).not.toContain('npx')
  })

  it('resolves node once: pyreon.node alone, else PATH, then the usual install locations in a fixed order', () => {
    expect(GRADLE_NATIVE_WIRING).toContain(
      'if (pyreonNodeSetting != null) listOf(File(pyreonNodeSetting)) else buildList {',
    )
    const order = [
      'env("PATH")',
      'File("/opt/homebrew/bin/node")',
      'File("/usr/local/bin/node")',
      'env("VOLTA_HOME")',
      'env("NVM_BIN")',
      '".nvm/versions/node"',
      'env("FNM_DIR")',
      'env("APPDATA")',
      'env("ProgramFiles")',
    ].map((t) => {
      const i = GRADLE_NATIVE_WIRING.indexOf(t)
      expect(i, t).toBeGreaterThan(-1)
      return i
    })
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(GRADLE_NATIVE_WIRING).toContain('val pyreonNode: File? = pyreonNodeCandidates.asSequence()\n    .filter { it.isFile && it.canExecute() }')
  })

  it('the compile task gets the same node (PYREON_NODE), not the PATH Gradle was started with', () => {
    const task = gradle.slice(gradle.indexOf('tasks.register<Exec>("pyreonCompile")'))
    expect(task.slice(0, task.indexOf('\n}'))).toContain('environment("PYREON_NODE", pyreonNode.path)')
  })

  it('without node, falls back to the last wiring with a warning, and fails only when there is none', () => {
    const fallback = GRADLE_NATIVE_WIRING.slice(GRADLE_NATIVE_WIRING.indexOf('if (pyreonWireProblem != null) {'))
    expect(fallback).toMatch(/^if \(pyreonWireProblem != null\) \{\n {4}if \(!pyreonSrcDirsFile\.isFile\) throw GradleException\(pyreonWireProblem\)\n {4}logger\.warn\(/)
    // A wire that RAN and failed throws before that point: its error is never papered over.
    expect(GRADLE_NATIVE_WIRING.indexOf('"[Pyreon] pyreon-native wire failed (exit "')).toBeLessThan(
      GRADLE_NATIVE_WIRING.indexOf('if (pyreonWireProblem != null) {'),
    )
  })

  it('every way it can fail throws a [Pyreon] message', () => {
    const thrown = [...GRADLE_NATIVE_WIRING.matchAll(/GradleException\(\s*"([^"]*)/g)].map((m) => m[1])
    expect(thrown).toHaveLength(3)
    for (const message of thrown) expect(message?.startsWith('[Pyreon] ')).toBe(true)
    // The no-node message is built first, then thrown (or warned) as a value.
    expect(GRADLE_NATIVE_WIRING).toContain('"[Pyreon] no node to run pyreon-native wire with: "')
    expect(GRADLE_NATIVE_WIRING).toContain('throw GradleException(pyreonWireProblem)')
    // Not installed: say to install. No node: name pyreon.node. Wire failed: surface its stderr (a bare
    // result.get() prints only "finished with non-zero exit value 2").
    expect(GRADLE_NATIVE_WIRING).toContain('Install the app\'s dependencies first')
    expect(GRADLE_NATIVE_WIRING).toContain('set pyreon.node=/absolute/path/to/node in android/gradle.properties')
    expect(GRADLE_NATIVE_WIRING).toContain('isIgnoreExitValue = true')
    expect(GRADLE_NATIVE_WIRING).toContain('wire.standardError.asText.get()')
    expect(GRADLE_NATIVE_WIRING).toContain('if (exit == 0) null else throw GradleException(')
  })
})

describe('build scripts refuse to run without an install', () => {
  for (const script of ['scripts/build-ios.sh', 'scripts/build-android.sh']) {
    it(`${script} checks the install, resolves node, then runs the CLI only through it (never npx)`, () => {
      const text = get(script)
      expect(text).toContain(SH_REQUIRE_NATIVE_CLI + SH_RESOLVE_NODE)
      const firstCall = text.search(/^\s*pyreon_native /m)
      expect(firstCall).toBeGreaterThan(text.indexOf(SH_RESOLVE_NODE))
      expect(text).not.toMatch(/^[^#\n]*\bnpx\b/m)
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

describe('one node search, generated for both builds from one table', () => {
  it(`the floor is @pyreon/native-cli's engines.node (Node ${NODE_MIN_MAJOR})`, () => {
    for (const pkg of ['packages/native/cli/package.json', 'packages/zero/create-multiplatform/package.json']) {
      const engines = (JSON.parse(readFileSync(join(REPO, pkg), 'utf8')) as { engines: { node: string } }).engines.node
      expect(engines, pkg).toBe(`>=${NODE_MIN_MAJOR}`)
    }
    expect(GRADLE_NATIVE_WIRING).toContain(`val pyreonNodeMinMajor = ${NODE_MIN_MAJOR}`)
    expect(SH_RESOLVE_NODE).toContain(`pyreon_node_min=${NODE_MIN_MAJOR}`)
  })

  it('each location names the same place on both sides (Windows-only ones are Gradle-only)', () => {
    for (const l of NODE_INSTALL_LOCATIONS) {
      expect(l.kotlin, l.where).toContain(l.where)
      if (l.shell !== null) expect(l.shell, l.where).toContain(l.where)
      else expect(l.kotlin, l.where).toMatch(/node\.exe/)
    }
  })

  it('the Gradle list is PATH then exactly the table, in order', () => {
    const body = GRADLE_NATIVE_WIRING.slice(GRADLE_NATIVE_WIRING.indexOf('else buildList {'), GRADLE_NATIVE_WIRING.indexOf('val pyreonTooOldNodes'))
    const adds = body.split('\n').filter((l) => /^ {4}\S/.test(l) && /\badd\(/.test(l))
    expect(adds).toEqual([
      '    env("PATH")?.split(File.pathSeparator)?.filter { it.isNotEmpty() }?.forEach { add(File(it, exe)) }',
      ...NODE_INSTALL_LOCATIONS.map((l) => `    ${l.kotlin}`),
    ])
  })

  it('the shell list is PATH then exactly the non-Windows table, in order', () => {
    const start = SH_RESOLVE_NODE.indexOf('for pyreon_candidate in')
    const list = SH_RESOLVE_NODE.slice(start, SH_RESOLVE_NODE.indexOf('; do\n', start))
    const words = list.split('\n').slice(1).map((l) => l.replace(/ \\$/, ''))
    expect(words).toEqual([
      '    "$(command -v node || true)"',
      ...NODE_INSTALL_LOCATIONS.flatMap((l) => (l.shell === null ? [] : [`    ${l.shell}`])),
    ])
  })

  it('Gradle checks each found node against the floor and names the too-old ones', () => {
    expect(GRADLE_NATIVE_WIRING).toContain('.filter { File(it, binary).let { node -> node.isFile && node.canExecute() } }')
    expect(GRADLE_NATIVE_WIRING).toContain('val ok = major != null && major >= pyreonNodeMinMajor')
    expect(GRADLE_NATIVE_WIRING).toContain('"[Pyreon] found only a node older than " + pyreonNodeMinMajor')
    expect(GRADLE_NATIVE_WIRING).toContain('pyreon.node=/absolute/path/to/node in android/gradle.properties')
  })
})

describe('build scripts: one node, found where an IDE build can see it', () => {
  // A fake node that prints which binary ran and its arguments.
  // A fake node of a given major that prints which binary ran and its arguments.
  const fakeNode = (dir: string, label: string, major = NODE_MIN_MAJOR): string => {
    const p = join(dir, label, 'node')
    mkdirSync(dirname(p), { recursive: true })
    writeFileSync(p, `#!/bin/sh\nif [ "$1" = --version ]; then echo v${major}.3.0; exit 0; fi\necho "RAN ${label}: $*"\n`, { mode: 0o755 })

    return p
  }
  const resolve = (projectDir: string, env: Record<string, string | undefined>, after = 'pyreon_native wire --x') =>
    bash(`set -euo pipefail\nPROJECT_DIR="${projectDir}"\npyreon_cli_dir="${projectDir}"\n${SH_RESOLVE_NODE}${after}`, env)

  it('PYREON_NODE (what the Gradle build passes) wins, and pyreon_native runs the installed bin with it', () => {
    const dir = temp('pyreon-node-')
    const node = fakeNode(dir, 'gradle-resolved')
    const r = resolve(dir, { PYREON_NODE: node, PATH: `${dirname(fakeNode(dir, 'on-path'))}:/usr/bin:/bin` })
    expect(r.status, r.out).toBe(0)
    expect(r.out).toContain(`RAN gradle-resolved: ${dir}/node_modules/@pyreon/native-cli/bin/pyreon-native.js wire --x`)
  })

  it('ios/.xcode.env.local (NODE_BINARY) comes next: Xcode build phases have no shell PATH', () => {
    const dir = temp('pyreon-node-xcode-')
    const node = fakeNode(dir, 'xcode-env')
    mkdirSync(join(dir, 'ios'))
    writeFileSync(join(dir, 'ios/.xcode.env.local'), `export NODE_BINARY=${node}\n`)
    const r = resolve(dir, { PYREON_NODE: '', PATH: `${dirname(fakeNode(dir, 'on-path'))}:/usr/bin:/bin` })
    expect(r.status, r.out).toBe(0)
    expect(r.out).toContain('RAN xcode-env:')
  })

  it('then node on PATH', () => {
    const dir = temp('pyreon-node-path-')
    const r = resolve(dir, { PYREON_NODE: '', PATH: `${dirname(fakeNode(dir, 'on-path'))}:/usr/bin:/bin` })
    expect(r.status, r.out).toBe(0)
    expect(r.out).toContain('RAN on-path:')
  })

  it('the version managers resolve to their NEWEST installed version', () => {
    const home = temp('pyreon-node-nvm-')
    for (const v of ['v9.11.2', 'v22.1.0', 'v10.24.1', 'v22.10.0']) fakeNode(join(home, '.nvm/versions/node'), `${v}/bin`)
    const r = resolve(home, { PYREON_NODE: fakeNode(home, 'any'), HOME: home }, 'pyreon_newest_node "${HOME}/.nvm/versions/node" bin/node')
    expect(r.status, r.out).toBe(0)
    expect(r.out.trim()).toBe(`${home}/.nvm/versions/node/v22.10.0/bin/node`)
  })

  it('a broken newest version (no executable node in it) is skipped for the newest working one', () => {
    const home = temp('pyreon-node-nvm-broken-')
    fakeNode(join(home, '.nvm/versions/node'), 'v22.1.0/bin')
    fakeNode(join(home, '.nvm/versions/node'), 'v20.9.0/bin')
    mkdirSync(join(home, '.nvm/versions/node/v23.0.0/bin'), { recursive: true }) // an interrupted install
    const r = resolve(home, { PYREON_NODE: fakeNode(home, 'any'), HOME: home }, 'pyreon_newest_node "${HOME}/.nvm/versions/node" bin/node')
    expect(r.status, r.out).toBe(0)
    expect(r.out.trim()).toBe(`${home}/.nvm/versions/node/v22.1.0/bin/node`)
  })

  it(`a searched node older than ${NODE_MIN_MAJOR} is skipped, not used`, () => {
    const dir = temp('pyreon-node-old-')
    const old = fakeNode(dir, 'old-on-path', NODE_MIN_MAJOR - 4)
    for (const v of ['v24.0.0']) fakeNode(join(dir, '.nvm/versions/node'), `${v}/bin`)
    const r = resolve(dir, { PYREON_NODE: undefined, HOME: dir, PATH: `${dirname(old)}:/usr/bin:/bin` }, 'echo "USING ${PYREON_NODE}"')
    // Whichever newer node the search finds next (a well-known location on this machine, else the nvm one).
    expect(r.status, r.out).toBe(0)
    expect(r.out).toMatch(/USING \/\S+/)
    expect(r.out).not.toContain(`USING ${old}`)
  })

  it(`a NAMED node older than ${NODE_MIN_MAJOR} fails with its path, its version, the floor and how to name another`, () => {
    const dir = temp('pyreon-node-old-named-')
    const old = fakeNode(dir, 'named', 18)
    const r = resolve(dir, { PYREON_NODE: old })
    expect(r.status).toBe(1)
    expect(r.out).toContain(`error: [Pyreon] ${old} is Node 18; @pyreon/native-cli needs Node ${NODE_MIN_MAJOR} or newer.`)
    expect(r.out).toContain('NODE_BINARY=/absolute/path/to/node in ios/.xcode.env.local')
    expect(r.out).toContain('pyreon.node=/absolute/path/to/node in android/gradle.properties')
  })

  it('HOME unset (env -i, some CI shells): no "unbound variable", the home locations are skipped', () => {
    const dir = temp('pyreon-node-nohome-')
    const r = resolve(dir, { PYREON_NODE: undefined, HOME: undefined, PATH: `${dirname(fakeNode(dir, 'on-path'))}:/usr/bin:/bin` })
    expect(r.status, r.out).toBe(0)
    expect(r.out).not.toContain('unbound variable')
    expect(r.out).toContain('RAN on-path:')
  })

  const noWellKnownNode = !existsSync('/opt/homebrew/bin/node') && !existsSync('/usr/local/bin/node')

  it.skipIf(!noWellKnownNode)('with no node anywhere, says how to name one for Xcode and for Gradle', () => {
    const home = temp('pyreon-node-none-')
    const r = resolve(home, { PYREON_NODE: '', HOME: home, PATH: '/usr/bin:/bin', VOLTA_HOME: '', NVM_BIN: '', FNM_DIR: '' })
    expect(r.status).toBe(1)
    expect(r.out).toContain('error: [Pyreon] no node to run @pyreon/native-cli with')
    expect(r.out).toContain('NODE_BINARY=/absolute/path/to/node in ios/.xcode.env.local')
    expect(r.out).toContain('pyreon.node=/absolute/path/to/node in android/gradle.properties')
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

  // The exact shape XcodeGen writes for a `type: group` source: one PBXGroup per folder, nested by children ids.
  // A name with `/` is a file in a subfolder.
  const pbxproj = (groups: Record<string, string[]>): string => {
    let n = 0
    const id = () => String(++n).padStart(24, '0')
    const refs: string[] = []
    const blocks: string[] = []
    const group = (label: string, paths: string[]): string => {
      const gid = id()
      const children: string[] = []
      const sub = new Map<string, string[]>()
      for (const p of paths) {
        const slash = p.indexOf('/')
        if (slash === -1) {
          const ref = id()
          refs.push(`\t\t${id()} /* ${p} in Sources */ = {isa = PBXBuildFile; fileRef = ${ref} /* ${p} */; };`)
          refs.push(`\t\t${ref} /* ${p} */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = "${p}"; sourceTree = "<group>"; };`)
          children.push(`\t\t\t\t${ref} /* ${p} */,`)
        } else {
          const folder = p.slice(0, slash)
          sub.set(folder, [...(sub.get(folder) ?? []), p.slice(slash + 1)])
        }
      }
      for (const [folder, inner] of sub) children.push(`\t\t\t\t${group(folder, inner)} /* ${folder} */,`)
      blocks.push(`\t\t${gid} /* ${label} */ = {\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = (\n${children.join('\n')}\n\t\t\t);\n\t\t\tpath = ${label};\n\t\t\tsourceTree = "<group>";\n\t\t};`)

      return gid
    }
    for (const [label, paths] of Object.entries(groups)) group(label, paths)

    return `// !$*UTF8*$!\n{\n\tobjects = {\n${refs.join('\n')}\n${blocks.join('\n')}\n\t};\n}\n`
  }

  const app = (onDisk: Record<string, string[]>, listed: Record<string, string[]>): { dir: string; project: string } => {
    const dir = temp('pyreon-xcode-current-')
    for (const [group, names] of Object.entries(onDisk)) {
      mkdirSync(join(dir, 'ios', group), { recursive: true })
      for (const name of names) {
        mkdirSync(dirname(join(dir, 'ios', group, name)), { recursive: true })
        writeFileSync(join(dir, 'ios', group, name), '')
      }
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

  // `src/screens/Home.tsx` emits `generated/screens/Home.swift`: XcodeGen nests a group per folder.
  const nested = { generated: ['App.swift', 'screens/Home.swift'], PyreonNative: current.PyreonNative }

  it('walks subfolders: passes when the nested files match', () => {
    const { dir, project } = app(nested, nested)
    const r = check(dir, project)
    expect(r.status, r.out).toBe(0)
  })

  it('walks subfolders: names a new file in a subfolder', () => {
    const { dir, project } = app({ ...nested, generated: [...nested.generated, 'screens/Settings.swift'] }, nested)
    const r = check(dir, project)
    expect(r.status).toBe(1)
    expect(r.out).toContain('ios/generated/screens/Settings.swift (new)')
    expect(r.out).not.toContain('Home.swift (')
  })

  it('walks subfolders: names a removed file in a subfolder', () => {
    const { dir, project } = app({ ...nested, generated: ['App.swift'] }, nested)
    const r = check(dir, project)
    expect(r.status).toBe(1)
    expect(r.out).toContain('ios/generated/screens/Home.swift (removed)')
  })

  // XcodeGen's shape for a localized file in a group (WebContent/en.lproj/Localizable.strings + fr): a
  // PBXVariantGroup whose children are one PBXFileReference per language, each with its lproj path.
  const variantProject = (): string => `// !$*UTF8*$!
{
\tobjects = {
\t\t000000000000000000000001 /* index.html */ = {isa = PBXFileReference; lastKnownFileType = text.html; path = index.html; sourceTree = "<group>"; };
\t\t000000000000000000000002 /* en */ = {isa = PBXFileReference; lastKnownFileType = text.plist.strings; name = en; path = en.lproj/Localizable.strings; sourceTree = "<group>"; };
\t\t000000000000000000000003 /* fr */ = {isa = PBXFileReference; lastKnownFileType = text.plist.strings; name = fr; path = fr.lproj/Localizable.strings; sourceTree = "<group>"; };
\t\t000000000000000000000004 /* WebContent */ = {
\t\t\tisa = PBXGroup;
\t\t\tchildren = (
\t\t\t\t000000000000000000000001 /* index.html */,
\t\t\t\t000000000000000000000005 /* Localizable.strings */,
\t\t\t);
\t\t\tpath = WebContent;
\t\t\tsourceTree = "<group>";
\t\t};
\t\t000000000000000000000005 /* Localizable.strings */ = {
\t\t\tisa = PBXVariantGroup;
\t\t\tchildren = (
\t\t\t\t000000000000000000000002 /* en */,
\t\t\t\t000000000000000000000003 /* fr */,
\t\t\t);
\t\t\tname = Localizable.strings;
\t\t\tsourceTree = "<group>";
\t\t};
\t};
}
`
  const variantApp = (files: string[]): { dir: string; project: string } => {
    const dir = temp('pyreon-xcode-variant-')
    for (const f of files) {
      mkdirSync(dirname(join(dir, 'ios/WebContent', f)), { recursive: true })
      writeFileSync(join(dir, 'ios/WebContent', f), '')
    }
    const project = join(dir, 'ios/DemoApp.xcodeproj')
    mkdirSync(project, { recursive: true })
    writeFileSync(join(project, 'project.pbxproj'), variantProject())

    return { dir, project }
  }
  const localized = ['index.html', 'en.lproj/Localizable.strings', 'fr.lproj/Localizable.strings']

  it('a localized file (PBXVariantGroup) matches its .lproj files instead of reading as stale', () => {
    const { dir, project } = variantApp(localized)
    const r = check(dir, project)
    expect(r.status, r.out).toBe(0)
  })

  it('a language added to a localized file is named', () => {
    const { dir, project } = variantApp([...localized, 'de.lproj/Localizable.strings'])
    const r = check(dir, project)
    expect(r.status).toBe(1)
    expect(r.out).toContain('ios/WebContent/de.lproj/Localizable.strings (new)')
    expect(r.out).not.toContain('fr.lproj/Localizable.strings (')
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
    const staged = [
      'generated/App.swift',
      'generated/screens/Home.swift',
      'PyreonNative/PyreonRuntime-PyreonWebView.swift',
      'WebContent/index.html',
      'WebContent/en.lproj/Localizable.strings',
      'WebContent/fr.lproj/Localizable.strings',
    ]
    for (const path of staged) {
      mkdirSync(dirname(join(root, 'ios', path)), { recursive: true })
      writeFileSync(join(root, 'ios', path), '')
    }
    const gen = spawnSync('xcodegen', ['generate', '--quiet'], { cwd: join(root, 'ios'), encoding: 'utf8' })
    expect(gen.status, gen.stderr + gen.stdout).toBe(0)
    const project = join(root, 'ios/DemoApp.xcodeproj')
    const fresh = check(root, project)
    expect(fresh.status, fresh.out).toBe(0)
    writeFileSync(join(root, 'ios/generated/screens/Settings.swift'), '')
    const stale = check(root, project)
    expect(stale.status).toBe(1)
    expect(stale.out).toContain('ios/generated/screens/Settings.swift (new)')
    expect(stale.out).not.toContain('Home.swift (')
  })
})

describe('the upgrade note for apps scaffolded with 0.55 or earlier', () => {
  const doc = readFileSync(join(REPO, 'docs/src/content/docs/create-multiplatform.md'), 'utf8')
  const indent = (block: string, by: string): string =>
    block
      .trimEnd()
      .split('\n')
      .map((l) => (l ? by + l : ''))
      .join('\n')

  it('carries the exact Gradle wiring block the scaffold writes', () => {
    expect(doc).toContain(indent(GRADLE_NATIVE_WIRING, '   '))
  })

  it('carries the exact compile-task line and preGenCommand the scaffold writes', () => {
    expect(get('android/app/build.gradle.kts')).toContain('\n    if (pyreonNode != null) environment("PYREON_NODE", pyreonNode.path)\n')
    expect(doc).toContain('       if (pyreonNode != null) environment("PYREON_NODE", pyreonNode.path)')
    expect(get('ios/project.yml')).toContain('\n  preGenCommand: bash ../scripts/build-ios.sh\n')
    expect(doc).toContain('     preGenCommand: bash ../scripts/build-ios.sh')
    expect(get('.gitignore')).toContain('\nios/.xcode.env.local\n')
  })
})
