// `pyreon-native check` — fast "does my .tsx compile to native?" feedback
// WITHOUT a full build (no xcodegen / gradle / file writes).
//
// The authoring-loop gap this closes: before this, the only way to learn
// whether a component emits valid native code — or what the unsupported-
// TS-subset drops are — was to run a full `build` + open the platform
// toolchain. `check` runs the PMTC `transform()` for BOTH targets in
// memory and reports, per file:
//   - transform ERRORS (the compiler threw on this source)
//   - unsupported-subset WARNINGS (silently-dropped / mis-emitted shapes)
//   - (opt-in `--typecheck`) real `swiftc -typecheck` against the SwiftUI
//     SDK — catches the type-corruption class (`[Any]`, unbound closure
//     params, invalid initializer shapes) that emit-shape + `-parse` miss.
//
// Fast by construction: in-memory transform, no IO. Single-file mode
// (`--source=path/to/App.tsx`) is the edit-loop case; dir mode walks the
// tree. Exit 0 on clean-or-warnings, 2 on any transform/type error.

import { duplicateBindingWarnings } from './duplicate-bindings'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import {
  createModuleIndex,
  transform,
  type TargetLanguage,
  type NativeCompiler,
} from '@pyreon/native-compiler'
import {
  isSwiftUIAvailable,
  swiftSourcesIn,
  typecheckSwiftAppModule,
  validateSwiftTypecheck,
} from '@pyreon/native-compiler/validators'
import { findTsxFiles, findOtherScripts, isWebOnlyEntry } from './build'
import { duplicateTypeWarnings } from './duplicate-types'
import { nearestPackageDir, resolveNativeSources } from './native-sources'
import { usedOptInNames } from './wire'

export interface CheckOptions {
  compiler?: Pick<NativeCompiler, 'transform'> | undefined
  /** A `.tsx` file OR a directory to walk. */
  source: string
  /** Targets to check. Defaults to both `swift` + `kotlin`. */
  targets?: TargetLanguage[]
  /**
   * Also run `swiftc -typecheck` (real SwiftUI SDK) on the Swift emit.
   * macOS-only; skips per-file when SwiftUI is unavailable. Emit that
   * references the `PyreonRuntime` / `PyreonRouter` modules is reported
   * as `typecheck-skipped` (those modules aren't on the search path —
   * the multi-module gate is a separate concern), never a false error.
   */
  typecheck?: boolean
  /**
   * The app's source root (`--app-source`): the tree the module index treats as the build's input set when `source`
   * is one file or a subdirectory of it. Defaults to `appSourceRoot`'s inference.
   */
  appSource?: string | undefined
}

export type CheckFindingKind = 'error' | 'warning' | 'typecheck-error' | 'typecheck-skipped'

export interface CheckFinding {
  file: string
  target: TargetLanguage
  kind: CheckFindingKind
  message: string
  /**
   * 1-based source position parsed from the message when the compiler /
   * toolchain embedded one — transform (oxc) parse errors carry a
   * `╭─[ file:line:col ]` frame and swiftc / kotlinc type-check errors
   * carry `file:line:col:`. Absent for unsupported-subset WARNINGS: those
   * are position-less strings today (threading spans through the ~110
   * warn sites is a tracked follow-up), so an editor surface renders a
   * precise squiggle when `position` is present and a file-level
   * diagnostic otherwise.
   */
  position?: { line: number; column: number }
}

/**
 * Best-effort 1-based source position parsed out of a compiler /
 * toolchain error message. Two formats carry one:
 *   - oxc parse frame:   `╭─[ <path>:<line>:<col> ]`
 *   - swiftc / kotlinc:  `<path>:<line>:<col>: error: …`
 * Returns the FIRST match, or `undefined` when the message carries no
 * position (the common warning case). Pure — the unit-testable core of
 * the editor-diagnostic surface.
 */
export function extractPosition(
  message: string,
): { line: number; column: number } | undefined {
  // Check the framed form first — a bare `:L:C:` scan could otherwise
  // match digits inside the frame's own path.
  //
  // Two linear passes instead of one `/\[\s*[^\]\n]*?:(\d+):(\d+)\s*\]/`:
  // there `\s*` and the lazy class both match spaces, so a `[` followed by
  // many spaces backtracks polynomially (CodeQL js/polynomial-redos). Each
  // bracket group's content is taken ONCE by a single class that stops at the next bracket, then tested for
  // a trailing `:line:col` — the first group that has one wins, as before.
  // `[` is excluded from the class too: otherwise a run of `[` with no `]`
  // rescans to the end of the string from every one of them (quadratic).
  for (const group of message.matchAll(/\[([^[\]\n]*)\]/g)) {
    const tail = /:(\d+):(\d+)$/.exec(group[1]!.trimEnd())
    if (tail) return { line: Number(tail[1]), column: Number(tail[2]) }
  }
  const colon = message.match(/:(\d+):(\d+):/)
  if (colon) return { line: Number(colon[1]), column: Number(colon[2]) }

  return undefined
}

/** Attach a parsed source position to a finding when its message carries one. */
function withPosition(finding: CheckFinding): CheckFinding {
  const position = extractPosition(finding.message)
  return position ? { ...finding, position } : finding
}

export interface CheckResult {
  filesChecked: number
  skippedWebEntries: string[]
  findings: CheckFinding[]
  /** transform-error + typecheck-error count (the exit-2 drivers). */
  errorCount: number
  /** unsupported-subset warning count (advisory). */
  warningCount: number
}

/** Resolve `--source` to a concrete `.tsx` file list (single-file OR walk). */
export function resolveCheckInputs(source: string): string[] {
  const abs = resolve(source)
  const stat = statSync(abs)
  if (stat.isFile()) {
    if (!abs.endsWith('.tsx')) {
      throw new Error(`[Pyreon] check: ${source} is not a .tsx file`)
    }

    return [abs]
  }

  return findTsxFiles(abs)
}

/**
 * A `swiftc -typecheck` failure whose ONLY errors are unresolved
 * `Pyreon*` runtime symbols means the emit is fine but references a
 * module not on the search path (PyreonRuntime / PyreonRouter). Classify
 * that as a skip, not a real type error — so `--typecheck` stays honest
 * until the multi-module gate lands.
 */
function isRuntimeModuleMiss(error: string): boolean {
  const errorLines = error.split('\n').filter((l) => /error:/.test(l))
  if (errorLines.length === 0) return false
  return errorLines.every((l) => /cannot find '?Pyreon\w+'? in scope/.test(l))
}

export interface CheckSourceOptions {
  compiler?: Pick<NativeCompiler, 'transform'> | undefined
  /** Targets to check (e.g. `['swift', 'kotlin']`). */
  targets: TargetLanguage[]
  /** Also run `swiftc -typecheck` on the Swift emit (macOS-only). */
  typecheck?: boolean
  /** Every file the check compiles together (`EmitOptions.compiledModules`); omitted, the file stands alone. */
  compiledModules?: readonly string[] | undefined
}

export interface CheckSourceResult {
  /** The Swift the source compiled to (when Swift was a target and the transform succeeded). */
  swift?: string | undefined
  /** The Kotlin the source compiled to (when Kotlin was a target and the transform succeeded). */
  kotlin?: string | undefined
  /**
   * True when the source is a web-only entry (imports the DOM / SSR
   * runtime) — the caller should skip it, exactly as `check()` does
   * file-wise. `findings` is empty in that case.
   */
  webEntry: boolean
  findings: CheckFinding[]
}

/**
 * Check ONE source string IN MEMORY — no disk read. This is the reusable
 * core an editor surface / future LSP calls on an unsaved buffer;
 * `check()` is the disk-reading, tree-walking wrapper around it. Error +
 * type-check-error findings carry a parsed source `position` when the
 * message embeds one (see `extractPosition`).
 */
export function checkSource(
  code: string,
  fileName: string,
  options: CheckSourceOptions,
): CheckSourceResult {
  if (isWebOnlyEntry(code)) return { webEntry: true, findings: [] }

  const findings: CheckFinding[] = []
  // Probe SwiftUI once per call (the compiler caches the result).
  const canTypecheck = options.typecheck === true && isSwiftUIAvailable()
  const typecheckRequestedButUnavailable =
    options.typecheck === true && !isSwiftUIAvailable()

  let swift: string | undefined
  let kotlin: string | undefined
  for (const target of options.targets) {
    let emitted: string | undefined
    try {
      const result = (options.compiler ?? { transform }).transform(code, {
        target,
        filename: fileName,
        ...(options.compiledModules === undefined ? {} : { compiledModules: options.compiledModules }),
      })
      emitted = result.code
      if (target === 'swift') swift = emitted
      else kotlin = emitted
      for (const w of result.warnings) {
        findings.push({ file: fileName, target, kind: 'warning', message: w })
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      findings.push(withPosition({ file: fileName, target, kind: 'error', message }))
      continue
    }
    // Opt-in deep type-check (Swift only — SwiftUI SDK).
    if (target === 'swift' && options.typecheck === true) {
      if (typecheckRequestedButUnavailable) {
        findings.push({
          file: fileName,
          target,
          kind: 'typecheck-skipped',
          message: 'SwiftUI SDK unavailable (non-macOS) — type-check skipped',
        })
      } else if (canTypecheck) {
        const res = validateSwiftTypecheck(emitted)
        if (!res.ok) {
          const error = res.error ?? 'swiftc -typecheck failed'
          if (isRuntimeModuleMiss(error)) {
            findings.push({
              file: fileName,
              target,
              kind: 'typecheck-skipped',
              message:
                'references PyreonRuntime/PyreonRouter — type-check skipped (module not on search path)',
            })
          } else {
            findings.push(
              withPosition({ file: fileName, target, kind: 'typecheck-error', message: error }),
            )
          }
        }
      }
    }
  }

  return { webEntry: false, findings, swift, kotlin }
}

/**
 * The Swift sources the app's iOS target compiles besides its own emit — the base runtime and router and every
 * installed package's co-located Swift — resolved with the walk `pyreon-native wire` uses. `undefined` when the base
 * runtime is not installed beside the app (`@pyreon/native-runtime-swift`), so there is no app module to model.
 */
function appRuntimeSwift(source: string): string[] | undefined {
  const appDir = nearestPackageDir(resolve(source))
  if (appDir === null) return undefined
  // What `wire` compiles: the first-party transitive walk (a native-bearing package an installed library depends on is
  // in the app's install, so it is in the app's build), plus the use-gated dirs the app's source names
  // (`<WebView>` → `@pyreon/primitives`' `native/swift-webview`, #5174).
  const res = resolveNativeSources(appDir, { transitiveScope: 'first-party' })
  if (!res.swift.some((s) => s.package === '@pyreon/native-runtime-swift')) return undefined
  const used = usedOptInNames(res, appSourceRoot(source))
  const optIns = (res.swiftOptIn ?? []).filter((s) => s.whenUses.some((name) => used.has(name)))

  return swiftSourcesIn([...res.swift, ...optIns].map((s) => s.dir))
}

/**
 * The app's compiled source tree for a `--source` path — what `build --source=<root>` compiles, so the module index
 * knows every sibling the build compiles: `--app-source` when it contains the path (the flag `wire` and `assets` read
 * too); else, in the nearest package, its `src/` (the scaffold's layout) or the top-level folder holding the path
 * (`app/` for `app/screens/Home.tsx`, beside `app/components`); otherwise the path itself when it is a directory, else
 * the directory of the file.
 */
export function appSourceRoot(source: string, appSource?: string): string {
  const abs = resolve(source)
  const isDir = statSync(abs).isDirectory()
  const isDirectory = (p: string): boolean => existsSync(p) && statSync(p).isDirectory()
  const contains = (root: string): boolean => {
    const rel = relative(root, abs)

    return !rel.startsWith('..') && !isAbsolute(rel)
  }
  if (appSource !== undefined && isDirectory(resolve(appSource)) && contains(resolve(appSource))) return resolve(appSource)
  const appDir = nearestPackageDir(abs)
  if (appDir !== null) {
    const src = join(appDir, 'src')
    if (isDirectory(src) && contains(src)) return src
    const top = relative(appDir, abs).split(sep)[0]
    if (top !== undefined && top !== '' && top !== '..' && isDirectory(join(appDir, top))) return join(appDir, top)
  }

  return isDir ? abs : dirname(abs)
}

/**
 * `--typecheck` over a whole source tree: every file's Swift and the app's runtime sources in ONE compile, as the
 * iOS build compiles them (#4944: a co-located capability such as `PyreonFetch` was not found; #4949: a type declared
 * by a sibling file's output was not found). Each error is reported on the file it is in.
 */
function typecheckAppModule(emitted: readonly { file: string; swift: string }[], runtime: readonly string[], source: string): CheckFinding[] {
  const verdict = typecheckSwiftAppModule(
    emitted.map((e) => ({ name: e.file, code: e.swift })),
    runtime,
  )
  if (verdict.skipped !== undefined) {
    return emitted.map((e) => ({ file: e.file, target: 'swift' as const, kind: 'typecheck-skipped' as const, message: verdict.skipped! }))
  }
  const findings: CheckFinding[] = []
  // Say when the check ran against the macOS SDK (no iOS simulator SDK installed): UIKit-only runtime code then fails.
  const sdkNote = verdict.sdk === 'macosx' ? '[macOS SDK — the iOS simulator SDK is not installed] ' : ''
  for (const [file, message] of verdict.errors) {
    findings.push(withPosition({ file, target: 'swift', kind: 'typecheck-error', message: sdkNote + message }))
  }
  if (verdict.environment !== undefined) {
    findings.push({
      file: resolve(source),
      target: 'swift',
      kind: 'typecheck-error',
      message: `${sdkNote}[Pyreon] the app's Swift module does not typecheck in the runtime or a package's co-located Swift (an app type may shadow a runtime name, or the installed @pyreon packages are of different versions):\n${verdict.environment}`,
    })
  }

  return findings
}

export function check(options: CheckOptions): CheckResult {
  const targets = options.targets ?? (['swift', 'kotlin'] as TargetLanguage[])
  const inputs = resolveCheckInputs(options.source)
  const findings: CheckFinding[] = []
  const skippedWebEntries: string[] = []
  let filesChecked = 0

  // With the app's runtime installed, the Swift typecheck runs once over the whole app module; without it, file by
  // file against the base helpers (the previous behaviour).
  const runtime = options.typecheck === true && targets.includes('swift') ? appRuntimeSwift(options.source) : undefined
  // The files compiled together, as `build` compiles them. A file-by-file Swift typecheck (no runtime installed)
  // checks each file alone, so each declares the types it imports, as before (#4949).
  const perFile = options.typecheck === true && runtime === undefined
  // What the index knows is the APP's compiled source tree, as `build` compiles it — `--source` narrows what is
  // REPORTED, never what the index knows (a single file or a subdirectory would otherwise see its siblings as files
  // the build does not compile, and lose their typing).
  const appRoot = appSourceRoot(options.source, options.appSource)
  const appFiles = perFile ? inputs : findTsxFiles(appRoot).filter((f) => !isWebOnlyEntry(readFileSync(f, 'utf8')))
  const compiledModules = perFile ? undefined : appFiles
  const known = compiledModules === undefined ? {} : { compiledModules, otherModules: findOtherScripts(appRoot, compiledModules) }
  const reported = new Set(inputs.map((f) => resolve(f)))
  // The module typecheck compiles the whole app module, so every app file is emitted for it; only `inputs` report.
  const emittedFiles = runtime === undefined ? inputs : [...new Set([...inputs, ...appFiles])]
  // ONE module index per target for the whole tree (what each file's imports bind in its siblings), and every emit
  // kept for the cross-file collision checks below.
  const base = options.compiler ?? { transform }
  const indexes = new Map<string, ReturnType<typeof createModuleIndex>>()
  const outputs = new Map<TargetLanguage, { file: string; code: string }[]>()
  const compiler: Pick<NativeCompiler, 'transform'> = {
    transform(code, opts) {
      let moduleIndex = indexes.get(opts.target)
      if (moduleIndex === undefined) indexes.set(opts.target, (moduleIndex = createModuleIndex(known)))
      const result = base.transform(code, { ...opts, moduleIndex })
      const list = outputs.get(opts.target) ?? []
      list.push({ file: opts.filename ?? '', code: result.code })
      outputs.set(opts.target, list)

      return result
    },
  }
  const emitted: { file: string; swift: string }[] = []
  for (const file of emittedFiles) {
    const code = readFileSync(file, 'utf8')
    const result = checkSource(code, file, {
      targets,
      compiledModules,
      compiler,
      ...(perFile ? { typecheck: true } : {}),
    })
    if (result.swift !== undefined) emitted.push({ file, swift: result.swift })
    if (!reported.has(resolve(file))) continue
    if (result.webEntry) {
      skippedWebEntries.push(file)
      continue
    }
    filesChecked++
    findings.push(...result.findings)
  }
  // A module-visible name or a type two files declare is only visible across them.
  for (const [target, list] of outputs) {
    for (const { file, warning } of [...duplicateBindingWarnings(target, list), ...duplicateTypeWarnings(target, list)]) {
      if (reported.has(resolve(file))) findings.push({ file, target, kind: 'warning', message: warning })
    }
  }
  if (runtime !== undefined && emitted.length > 0) {
    findings.push(...typecheckAppModule(emitted, runtime, options.source).filter((f) => reported.has(resolve(f.file)) || f.file === resolve(options.source)))
  }

  const errorCount = findings.filter(
    (f) => f.kind === 'error' || f.kind === 'typecheck-error',
  ).length
  const warningCount = findings.filter((f) => f.kind === 'warning').length

  return { filesChecked, skippedWebEntries, findings, errorCount, warningCount }
}

// --- watch mode -----------------------------------------------------------
// mtime-polling (NOT fs.watch): deterministic + cross-platform reliable.
// `fs.watch` recursive support is inconsistent across Node/OS and its
// event timing makes CI tests flaky — a poll over the resolved input
// set + an mtime diff is the robust choice for an authoring-loop watcher.

/** Snapshot each input file's mtime (ms). Missing files are omitted. */
export function collectMtimes(files: string[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const f of files) {
    try {
      out[f] = statSync(f).mtimeMs
    } catch {
      // file vanished between resolve + stat — treat as absent.
    }
  }

  return out
}

/** True iff any file was added, removed, or its mtime moved. */
export function mtimesChanged(
  prev: Record<string, number>,
  cur: Record<string, number>,
): boolean {
  const prevKeys = Object.keys(prev)
  const curKeys = Object.keys(cur)
  if (prevKeys.length !== curKeys.length) return true
  for (const k of curKeys) {
    if (prev[k] !== cur[k]) return true
  }

  return false
}

// Plain timeout. Abort is handled by the loop's `aborted` checks before
// + after each delay — so an abort during a delay exits within one
// interval (fine for a feedback watcher), and we avoid an
// AbortSignal.addEventListener (which the lint layer flags as a raw
// listener) + a `resolve` name that would shadow node:path's import.
function delay(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms))
}

export interface WatchHandlers {
  /** Called with the result of the initial check + every re-check, and how long that check took. */
  onResult: (result: CheckResult, elapsedMs: number) => void
  /** Poll interval; default 400ms. */
  intervalMs?: number
  /** Stop the watch loop. */
  signal?: AbortSignal
  /**
   * Test-only: stop after N poll iterations (default Infinity). Keeps the
   * loop's glue covered without a long-running / timing-flaky test.
   */
  maxTicks?: number
}

/**
 * Run `check` once, then re-run it whenever a source `.tsx` mtime moves
 * (or a file is added/removed). Resolves when `signal` aborts or
 * `maxTicks` is reached. The pure diff (`mtimesChanged`) + the already-
 * tested `check()` carry the logic; this is thin polling glue.
 */
export async function watchCheck(
  options: CheckOptions,
  handlers: WatchHandlers,
): Promise<void> {
  const intervalMs = handlers.intervalMs ?? 400
  const maxTicks = handlers.maxTicks ?? Infinity
  let prev = collectMtimes(resolveCheckInputs(options.source))
  const timed = (): void => {
    const started = performance.now()
    const result = check(options)
    handlers.onResult(result, performance.now() - started)
  }
  timed()
  let ticks = 0
  while (!handlers.signal?.aborted && ticks < maxTicks) {
    await delay(intervalMs)
    if (handlers.signal?.aborted) break
    const cur = collectMtimes(resolveCheckInputs(options.source))
    if (mtimesChanged(prev, cur)) {
      prev = cur
      timed()
    }
    ticks++
  }
}
