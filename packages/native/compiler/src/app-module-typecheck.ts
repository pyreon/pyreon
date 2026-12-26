// Typecheck an app's emitted Swift the way the iOS build compiles it: every emitted file of the app, the base runtime
// and router sources, and the co-located Swift of every installed feature package, in ONE compile against the iOS
// simulator SDK.
//
// `validateSwiftTypecheck` checks one emitted file against the macOS SDK and the few base-runtime helpers it links by
// name. That is not the module an app builds, and two classes of correct source failed it (#4944, #4949):
//   - a capability whose Swift ships co-located in a feature package (`useFetch` → `PyreonFetch` in `@pyreon/hooks`,
//     storage, permissions, forms, …) was "cannot find 'PyreonFetch' in scope", although `pyreon-native wire` puts
//     that file in the app target;
//   - a type one file declares and another file uses is declared once (in the declaring file's output), so a check of
//     the using file alone cannot find it.
// The runtime file list is the caller's (the CLI resolves it with the same walk `wire` uses), never a hand-kept list
// of service names, so a new co-located runtime type needs no change here.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { isSwiftUIAvailable } from './validate'
import { execSwiftToolSync, spawnSwiftToolSync } from './swift-tool'

/** One emitted Swift file: a stable name to report it under and the transform output. */
export interface AppModuleFile {
  readonly name: string
  readonly code: string
}

export interface AppModuleTypecheck {
  /** True when the whole module typechecks. */
  readonly ok: boolean
  /** Set when the compile could not run here (no iOS SDK); nothing was checked. */
  readonly skipped?: string | undefined
  /** The compiler's errors per emitted file (`AppModuleFile.name`), each a block of `file:line:col: error: …` lines. */
  readonly errors: ReadonlyMap<string, string>
  /** Errors located in the runtime / co-located sources themselves (a version mismatch, or an app name shadowing one). */
  readonly environment?: string | undefined
  /** The SDK the module was checked against: the iOS simulator's, or the macOS one when only that is installed. */
  readonly sdk?: 'iphonesimulator' | 'macosx' | undefined
}

const TARGET = 'arm64-apple-ios17.0-simulator'
const COMPILE_TIMEOUT_MS = 300_000
/** An emitted file is compiled under this prefix, so it can never share a basename with a runtime file (swiftc refuses). */
const EMIT_PREFIX = 'PyreonAppEmit_'
const MODULE_IMPORTS = /^import (?:PyreonRuntime|PyreonRouter)\s*$/gm

/**
 * Every shipped `.swift` file under `dirs` (recursively): no SwiftPM manifest, no test sources (a test fixture may
 * declare an ordinary name an app also declares), no build output.
 * `pyreon-native check` runs it.
 */
export function swiftSourcesIn(dirs: readonly string[]): string[] {
  const out = new Set<string>()
  const walk = (dir: string): void => {
    let entries: string[]
    try {
      entries = readdirSync(dir)
    } catch {
      return
    }
    for (const e of entries) {
      if (e === 'node_modules' || e === '.build' || e === 'Package.swift' || e.startsWith('.')) continue
      if (e.toLowerCase() === 'tests' || /Tests?\.swift$/.test(e)) continue
      const p = join(dir, e)
      if (statSync(p).isDirectory()) walk(p)
      else if (p.endsWith('.swift')) out.add(p)
    }
  }
  for (const d of dirs) walk(d)

  return [...out].sort()
}

/** What one compiler run returned (the shape of `spawnSync`'s result this module reads). */
export interface SwiftRunResult {
  readonly status: number | null
  readonly stdout?: string | null | undefined
  readonly stderr?: string | null | undefined
  readonly error?: Error | undefined
}

/** The environment a module typecheck runs in: injectable, so the fallbacks are tested without that environment. */
export interface AppModuleTypecheckEnv {
  /** Whether Swift (with SwiftUI) can run here at all. */
  readonly available?: (() => boolean) | undefined
  /** The iOS simulator SDK's path, or `undefined` when it is not installed. */
  readonly iosSimulatorSdk?: (() => string | undefined) | undefined
  /** Run the compiler (`swiftc`, or `xcrun … swiftc`) with a timeout. */
  readonly run?: ((command: 'swiftc' | 'xcrun', args: readonly string[], timeoutMs: number) => SwiftRunResult) | undefined
}

function iosSimulatorSdkPath(): string | undefined {
  try {
    return execSwiftToolSync('xcrun', ['--sdk', 'iphonesimulator', '--show-sdk-path'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() || undefined
  } catch {
    return undefined
  }
}

const runSwiftc = (command: 'swiftc' | 'xcrun', args: readonly string[], timeoutMs: number): SwiftRunResult =>
  spawnSwiftToolSync(command, [...args], { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 })

/**
 * Typecheck `files` with `runtimeSources` as one module. Inside one module the runtime's `import PyreonRuntime` /
 * `import PyreonRouter` name nothing, so they are dropped (an app compiles those as separate modules; the public
 * surface is the same).
 * `pyreon-native check` runs it.
 */
export function typecheckSwiftAppModule(
  files: readonly AppModuleFile[],
  runtimeSources: readonly string[],
  env: AppModuleTypecheckEnv = {},
): AppModuleTypecheck {
  if (!(env.available ?? isSwiftUIAvailable)()) return { ok: true, skipped: 'the iOS SDK is not available here (macOS with Xcode only)', errors: new Map() }
  // The iOS simulator SDK is what an app builds against. Without it (Command Line Tools only) the module is checked
  // against the macOS SDK, as the per-file check always was — never skipped — and the result says which.
  const sdkPath = (env.iosSimulatorSdk ?? iosSimulatorSdkPath)()
  const sdk = sdkPath === undefined ? 'macosx' : 'iphonesimulator'
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-app-module-'))
  try {
    const emitted = new Map<string, string>()
    const paths: string[] = []
    files.forEach((f, i) => {
      const p = join(dir, `${EMIT_PREFIX}${i}_${basename(f.name).replace(/\.[^.]*$/, '').replace(/[^\w-]/g, '_')}.swift`)
      const code = f.code.replace(MODULE_IMPORTS, '')
      const imports = code.includes('import SwiftUI') ? '' : 'import SwiftUI\nimport Foundation\n'
      writeFileSync(p, imports + code, 'utf8')
      emitted.set(p, f.name)
      paths.push(p)
    })
    runtimeSources.forEach((src, i) => {
      const text = readFileSync(src, 'utf8')
      const stripped = text.replace(MODULE_IMPORTS, '')
      if (stripped === text) {
        paths.push(src)
        return
      }
      const sub = join(dir, `runtime-${i}`)
      mkdirSync(sub)
      const copy = join(sub, basename(src))
      writeFileSync(copy, stripped, 'utf8')
      paths.push(copy)
    })
    const args =
      sdkPath === undefined
        ? ['-typecheck', ...paths]
        : ['--sdk', 'iphonesimulator', 'swiftc', '-typecheck', '-target', TARGET, '-sdk', sdkPath, ...paths]
    // `spawnSync` enforces the timeout itself, so no timer outlives any path; a timeout or a compiler that could not
    // start is a named result, never a throw.
    const r = (env.run ?? runSwiftc)(sdkPath === undefined ? 'swiftc' : 'xcrun', args, COMPILE_TIMEOUT_MS)
    if (r.error !== undefined) {
      const timedOut = (r.error as NodeJS.ErrnoException).code === 'ETIMEDOUT'
      return {
        ok: false,
        sdk,
        errors: new Map(),
        environment: timedOut
          ? `swiftc -typecheck of the app module did not finish within ${COMPILE_TIMEOUT_MS / 1000} s`
          : `swiftc -typecheck of the app module could not run: ${r.error.message}`,
      }
    }

    return { ...attributeDiagnostics(`${r.stderr ?? ''}\n${r.stdout ?? ''}`, r.status === 0, emitted), sdk }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** A swiftc diagnostic that means the code compiles but behaves unlike the web (see validate.ts). */
const SILENT_MISCOMPILE = /string interpolation produces a debug description for an optional value/

function attributeDiagnostics(output: string, compiled: boolean, emitted: ReadonlyMap<string, string>): AppModuleTypecheck {
  const errors = new Map<string, string[]>()
  const environment: string[] = []
  for (const line of output.split('\n')) {
    const m = /^(.+?):(\d+):(\d+): (error|warning): (.*)$/.exec(line)
    if (m === null) continue
    const isError = m[4] === 'error' || SILENT_MISCOMPILE.test(m[5]!)
    if (!isError) continue
    const name = emitted.get(m[1]!)
    const text = `${name ?? basename(m[1]!)}:${m[2]}:${m[3]}: error: ${m[5]}`
    if (name === undefined) environment.push(text)
    else errors.set(name, [...(errors.get(name) ?? []), text])
  }
  // A failed compile with no attributable line (a driver error) is still a failure, never a pass.
  if (!compiled && errors.size === 0 && environment.length === 0) environment.push(output.trim() || 'swiftc -typecheck failed with no output')

  return {
    ok: errors.size === 0 && environment.length === 0,
    errors: new Map([...errors].map(([k, v]) => [k, v.join('\n')])),
    ...(environment.length > 0 ? { environment: environment.join('\n') } : {}),
  }
}

/** For tests: the diagnostics attribution alone. */
export const _attributeDiagnostics = attributeDiagnostics
