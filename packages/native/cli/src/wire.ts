// Native build-wiring generation — turn a resolved native-source set into the
// concrete inputs each platform's build system needs, RESOLVED at build time
// so a monorepo (hoisting / pnpm) works where the scaffold's fixed
// `../node_modules/...` paths dangle (Gap 1).
//
// ## Android — Gradle source sets
//
// Kotlin aggregates any number of `srcDir`s into one compile, so this is the
// complete story for Android: every resolved Kotlin source dir (base runtime +
// router + every co-located feature `native/kotlin/`) is a `srcDir`. The
// generated file is a newline-separated list of ABSOLUTE dirs; the scaffold's
// `build.gradle.kts` reads it and falls back to the legacy fixed paths when
// the file is absent (so an app that never ran `wire` still builds flat).
//
// ## iOS — SwiftPM packages + a co-location target
//
// Two shapes, because SwiftPM and co-located sources differ:
//   - A base package that ships a `Package.swift` (native-runtime-swift,
//     native-router-swift) is referenced as an SPM local package at its
//     RESOLVED absolute path — the Gap-1 fix for the existing wiring.
//   - A co-located feature `native/swift/` dir (no `Package.swift`) cannot be
//     an SPM package; its sources compile directly into the module's target.
//     These are surfaced as `targetSources` grouped by module, for the
//     XcodeGen `sources:` list a single aggregating target consumes (the
//     Phase-B iOS co-location step).
//
// Node fs only.

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { parseSync } from 'oxc-parser'
import {
  type KotlinOptInSource,
  type NativeSourceResolution,
  findPackageDir,
  resolveNativeSources,
  swiftModules,
} from './native-sources'

/** One SwiftPM local-package reference for the iOS `project.yml` `packages:`. */
export interface IosSpmPackage {
  /** The SwiftPM module name (`import <module>`). */
  module: string
  /** Absolute path to the package root (the dir containing `Package.swift`). */
  path: string
}

/** Co-located Swift sources for a module, compiled directly into its target. */
export interface IosTargetSources {
  module: string
  /** Absolute dirs of `.swift` files (no `Package.swift`). */
  dirs: string[]
}

export interface NativeWiring {
  /** Absolute Gradle `srcDir`s, dependency order, deduped. */
  androidSrcDirs: string[]
  /** Maven coordinates the wired Kotlin sources need beyond the base set (from used opt-in capabilities). */
  androidDependencies: string[]
  /** Absolute R8 rules files the release build must apply (from used opt-in capabilities). */
  androidProguardFiles: string[]
  /**
   * The subset of `androidProguardFiles` from DEGRADABLE opt-ins: without them a minified release only loses the
   * capability's better form (the base code falls back), so a module that does not apply them is warned, not failed.
   */
  androidOptionalProguardFiles?: string[]
  /**
   * Degradable opt-ins the app uses but did NOT get, because its app module cannot take their Gradle artifacts
   * automatically (it predates `pyreon-native.dependencies`). The app builds with the fallback; `degradedWarning`
   * names the lines that bring the capability in.
   */
  degradedOptIns?: KotlinOptInSource[]
  /** SwiftPM local packages (base runtime/router), resolved absolute paths. */
  iosSpmPackages: IosSpmPackage[]
  /** Co-located Swift source dirs grouped by module (feature packages). */
  iosTargetSources: IosTargetSources[]
  /** Packages that declared native sources whose dir is missing on disk. */
  brokenDeclarations: NativeSourceResolution['brokenDeclarations']
}

/**
 * Walk up from a resolved source dir to the package root — the nearest
 * ancestor containing a `package.json`. Used to turn a Swift `Sources/X` dir
 * into the SwiftPM package root (which also holds `Package.swift`).
 */
function packageRootOf(sourceDir: string): string | null {
  let dir = sourceDir
  for (let i = 0; i < 64; i++) {
    if (existsSync(`${dir}/package.json`)) return dir
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }

  return null
}

/**
 * Compute the concrete build wiring from a resolved native-source set. `used` holds the names the app's source
 * mentions: a use-gated Kotlin dir (and its Gradle artifacts and R8 rules) is wired only when it names one of them.
 */
/**
 * Wire the USED opt-in dirs into `out`, with their artifacts and R8 rules. A degradable one the app module cannot
 * take (see `WiringOptions.moduleTakes`) is left out and returned in `degraded`.
 */
function wireOptIns(
  optIns: KotlinOptInSource[],
  used: ReadonlySet<string>,
  options: WiringOptions,
  seenKotlin: Set<string>,
  out: { androidSrcDirs: string[]; androidDependencies: string[]; androidProguardFiles: string[] },
): { optionalProguard: string[]; degraded: KotlinOptInSource[] } {
  const optionalProguard: string[] = []
  const degraded: KotlinOptInSource[] = []
  for (const k of optIns) {
    if (!k.whenUses.some((name) => used.has(name)) || seenKotlin.has(k.dir)) continue
    if (k.degradable === true && k.gradle.length > 0 && options.moduleTakes !== undefined && !options.moduleTakes(k.gradle)) {
      degraded.push(k)
      continue
    }
    seenKotlin.add(k.dir)
    out.androidSrcDirs.push(k.dir)
    for (const g of k.gradle) if (!out.androidDependencies.includes(g)) out.androidDependencies.push(g)
    if (k.proguard !== undefined && !out.androidProguardFiles.includes(k.proguard)) {
      out.androidProguardFiles.push(k.proguard)
      if (k.degradable === true) optionalProguard.push(k.proguard)
    }
  }

  return { optionalProguard, degraded }
}

export interface WiringOptions {
  /**
   * Whether the app module will have these Maven artifacts on its classpath: it reads `pyreon-native.dependencies`,
   * or declares them itself (see `gradleModuleTakes`). Absent: assume it does. When it does not, a used DEGRADABLE
   * opt-in is left out (recorded in `degradedOptIns`) and a required one is still wired, so `gradleModuleProblem`
   * fails the run.
   */
  moduleTakes?: (coordinates: string[]) => boolean
}

export function computeWiring(res: NativeSourceResolution, used: ReadonlySet<string> = new Set(), options: WiringOptions = {}): NativeWiring {
  // Android: every kotlin dir is a srcDir. Dedupe preserving order.
  const seenKotlin = new Set<string>()
  const androidSrcDirs: string[] = []
  const androidDependencies: string[] = []
  const androidProguardFiles: string[] = []
  for (const k of res.kotlin) {
    if (!seenKotlin.has(k.dir)) {
      seenKotlin.add(k.dir)
      androidSrcDirs.push(k.dir)
    }
  }
  const optIn = wireOptIns(res.kotlinOptIn ?? [], used, options, seenKotlin, { androidSrcDirs, androidDependencies, androidProguardFiles })

  // iOS: split each swift source into SPM-package (has Package.swift) vs
  // co-located target sources (does not). Group target sources by module.
  const iosSpmPackages: IosSpmPackage[] = []
  const spmSeen = new Set<string>()
  const targetByModule = new Map<string, string[]>()
  for (const module of swiftModules(res)) {
    targetByModule.set(module, [])
  }

  // A use-gated Swift dir compiles into its module's target only when the app names its capability, so an app that never
  // uses `<WebView>` links no WebKit code (pyreon.native.swiftOptIn).
  const usedSwift = (res.swiftOptIn ?? []).filter((s) => s.whenUses.some((name) => used.has(name)))
  for (const s of [...res.swift, ...usedSwift]) {
    if (!targetByModule.has(s.module)) targetByModule.set(s.module, [])
    const root = packageRootOf(s.dir)
    const isSpm = root ? existsSync(`${root}/Package.swift`) : false
    if (isSpm && root) {
      if (!spmSeen.has(root)) {
        spmSeen.add(root)
        iosSpmPackages.push({ module: s.module, path: root })
      }
    } else if (!targetByModule.get(s.module)!.includes(s.dir)) {
      targetByModule.get(s.module)!.push(s.dir)
    }
  }

  const iosTargetSources: IosTargetSources[] = []
  for (const [module, dirs] of targetByModule) {
    if (dirs.length > 0) iosTargetSources.push({ module, dirs })
  }

  return {
    androidSrcDirs,
    androidDependencies,
    androidProguardFiles,
    // Only when there is something to say, so `wire --json` stays byte-identical for every app without them.
    ...(optIn.optionalProguard.length > 0 ? { androidOptionalProguardFiles: optIn.optionalProguard } : {}),
    ...(optIn.degraded.length > 0 ? { degradedOptIns: optIn.degraded } : {}),
    iosSpmPackages,
    iosTargetSources,
    brokenDeclarations: res.brokenDeclarations,
  }
}

/** Source files (`.ts` / `.tsx`) under `dir`, skipping `node_modules` and dot-dirs. */
function sourceFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p))
    else if (/\.(tsx?|mts)$/.test(name)) out.push(p)
  }

  return out
}

/**
 * The names a source file USES: identifiers in code (an import, a call, a JSX element, a reference), never words
 * inside comments, strings or JSX text. Parsed with oxc; a file that does not parse falls back to a whole-word match
 * on the raw text, which errs toward wiring.
 */
export function usedIdentifiers(file: string, text: string, names: ReadonlySet<string>): Set<string> {
  const found = new Set<string>()
  let program: unknown
  try {
    const parsed = parseSync(file, text, { sourceType: 'module', lang: file.endsWith('.tsx') ? 'tsx' : 'ts' })
    if (parsed.errors.length > 0) throw new Error('[Pyreon] parse')
    program = parsed.program
  } catch {
    for (const name of names) if (new RegExp(`\\b${name}\\b`).test(text)) found.add(name)

    return found
  }
  const stack: unknown[] = [program]
  while (stack.length > 0) {
    const node = stack.pop()
    if (node === null || typeof node !== 'object') continue
    if (Array.isArray(node)) {
      for (const child of node) stack.push(child)
      continue
    }
    const n = node as { type?: unknown; name?: unknown }
    if ((n.type === 'Identifier' || n.type === 'JSXIdentifier') && typeof n.name === 'string' && names.has(n.name)) {
      found.add(n.name)
    }
    for (const value of Object.values(node)) if (value !== null && typeof value === 'object') stack.push(value)
  }

  return found
}

/**
 * The opt-in names (`whenUses`) the app's source USES (see `usedIdentifiers`): an import, a call or a JSX element,
 * not a mention in a comment or a string. A false positive wires a capability the app does not need (more code,
 * never a broken build), while a false negative would leave a used capability unwired.
 */
export function usedOptInNames(res: NativeSourceResolution, appSource: string): Set<string> {
  const names = new Set([...(res.kotlinOptIn ?? []), ...(res.swiftOptIn ?? [])].flatMap((k) => k.whenUses))
  const used = new Set<string>()
  if (names.size === 0) return used
  for (const file of sourceFiles(appSource)) {
    const text = readFileSync(file, 'utf8')
    if (![...names].some((name) => text.includes(name))) continue
    for (const name of usedIdentifiers(file, text, names)) used.add(name)
  }

  return used
}

/** Resolve + compute wiring for an app directory in one call. `appSource` defaults to `<appDir>/src`. */
export function wireApp(appDir: string, appSource: string = join(appDir, 'src'), options: WiringOptions = {}): NativeWiring {
  // `transitiveScope: 'first-party'` is what makes a RE-EXPORT CHAIN aggregate,
  // and nothing ever passed it — the option was declared, documented for
  // exactly this, and dead. The consequence is a consumer-facing build failure:
  // `useSecureStorage` is exported by @pyreon/hooks while its Kotlin runtime
  // (`PyreonSecureStorage`) lives in @pyreon/storage, so an app that declares
  // hooks and not storage wired only hooks and failed a real gradle build with
  // `Unresolved reference 'PyreonSecureStorage'`.
  //
  // Walking a resolved @pyreon package's own @pyreon deps fixes that class in
  // general rather than special-casing this one pair.
  const res = resolveNativeSources(appDir, { transitiveScope: 'first-party' })

  return computeWiring(res, usedOptInNames(res, appSource), options)
}

/**
 * Render the Android srcDirs file — one absolute dir per line. The scaffold's
 * `build.gradle.kts` reads this; a leading comment documents its provenance
 * (Gradle ignores `#` lines, and the reader filters blanks/comments).
 */
export function renderAndroidSrcDirsFile(wiring: NativeWiring): string {
  const lines = [
    '# Generated by `pyreon-native wire` — resolved Pyreon native Kotlin',
    '# source roots (base runtime/router + co-located feature packages).',
    '# Hoisting/pnpm-safe absolute paths. Do not edit by hand.',
    ...wiring.androidSrcDirs,
  ]

  return lines.join('\n') + '\n'
}

/** Written by `wire --android-out` beside the srcDirs file; the scaffold's Gradle module reads both. */
export const ANDROID_DEPENDENCIES_FILE = 'pyreon-native.dependencies'
export const ANDROID_PROGUARD_FILE = 'pyreon-native-rules.pro'

/** `group:artifact` of a Maven coordinate, so a hand-declared artifact counts at any version. */
const artifactOf = (coordinate: string): string => coordinate.split(':').slice(0, 2).join(':')

/** Whether `gradle` (a module's build file) declares `coordinate` itself, at any version. */
function declaresArtifact(gradle: string, coordinate: string): boolean {
  return gradle.includes(`"${artifactOf(coordinate)}:`)
}

/**
 * For the app module at `moduleDir`: whether a set of Maven artifacts will be on its classpath, because it reads
 * `pyreon-native.dependencies` (a module from create-multiplatform 0.55 on) or declares each one itself. Undefined
 * when there is no `build.gradle.kts` to read (nothing to judge).
 */
export function gradleModuleTakes(moduleDir: string): ((coordinates: string[]) => boolean) | undefined {
  const gradleFile = join(moduleDir, 'build.gradle.kts')
  if (!existsSync(gradleFile)) return undefined
  const gradle = readFileSync(gradleFile, 'utf8')
  if (gradle.includes(ANDROID_DEPENDENCIES_FILE)) return () => true

  return (coordinates) => coordinates.every((c) => declaresArtifact(gradle, c))
}

/**
 * An app module written before `wire` emitted dependencies and R8 rules reads neither file. When the app uses an
 * opt-in capability that NEEDS them, its build would fail later on an unresolved import (no artifact), or a minified
 * release would crash at launch (no keep rule). Name it here instead, before Gradle runs. A DEGRADABLE opt-in never
 * lands here for its artifacts (it is left out, see `degradedWarning`), and its R8 rules are only recommended.
 */
export function gradleModuleProblem(
  wiring: { androidDependencies: string[]; androidProguardFiles: string[]; androidOptionalProguardFiles?: string[] },
  moduleDir: string,
): string | undefined {
  const gradleFile = join(moduleDir, 'build.gradle.kts')
  if (!existsSync(gradleFile)) return undefined
  const gradle = readFileSync(gradleFile, 'utf8')
  const requiredProguard = wiring.androidProguardFiles.filter((f) => !(wiring.androidOptionalProguardFiles ?? []).includes(f))
  const missing: string[] = []
  const lines: string[] = []
  // An artifact the module declares itself is there, whether or not it reads the file.
  const undeclared = gradle.includes(ANDROID_DEPENDENCIES_FILE) ? [] : wiring.androidDependencies.filter((d) => !declaresArtifact(gradle, d))
  if (undeclared.length > 0) {
    missing.push(`the artifacts in ${ANDROID_DEPENDENCIES_FILE} (${undeclared.join(', ')})`)
    lines.push(`in dependencies { }: ${undeclared.map((d) => `implementation("${d}")`).join(' ')}`)
  }
  if (requiredProguard.length > 0 && !gradle.includes(ANDROID_PROGUARD_FILE)) {
    missing.push(`the R8 rules in ${ANDROID_PROGUARD_FILE}`)
    lines.push(`in the release build type: proguardFile("${ANDROID_PROGUARD_FILE}")`)
  }
  if (missing.length === 0) return undefined

  return `[Pyreon] ${gradleFile} does not read ${missing.join(' or ')}, which a Pyreon capability this app uses needs (useBackgroundTasks needs WorkManager and a Room keep rule). Add these lines: ${lines.join('; ')}. Or add the two blocks a new app gets from create-multiplatform, which follow the app's capabilities from then on: in dependencies { }, read ${ANDROID_DEPENDENCIES_FILE} and call implementation(...) for each line; in the release build type, proguardFile("${ANDROID_PROGUARD_FILE}") when it exists.`
}

/**
 * The warning for degradable opt-ins left out (`degradedOptIns`): the app builds and uses the fallback; these
 * lines bring the full capability in. Undefined when nothing was left out.
 */
export function degradedWarning(wiring: { degradedOptIns?: KotlinOptInSource[] }, moduleDir: string): string | undefined {
  const degraded = wiring.degradedOptIns ?? []
  if (degraded.length === 0) return undefined
  const gradleFile = join(moduleDir, 'build.gradle.kts')
  const artifacts = [...new Set(degraded.flatMap((k) => k.gradle))]
  const what = degraded.map((k) => `${k.whenUses[0] ?? basename(k.dir)} (${k.package})`).join(', ')

  return (
    `[Pyreon] ${gradleFile} predates ${ANDROID_DEPENDENCIES_FILE}, so ${what} use their fallback: for <WebView>, the page bridge is defined after the page starts and announced with the pyreonready event instead of existing before the page's first script. ` +
    `The app builds either way. To get the full capability, add to ${gradleFile}: in dependencies { }: ${artifacts.map((d) => `implementation("${d}")`).join(' ')}; in the release build type: proguardFile("${ANDROID_PROGUARD_FILE}"); then run wire again ` +
    `(or add the two blocks a new create-multiplatform app has, which read ${ANDROID_DEPENDENCIES_FILE} and ${ANDROID_PROGUARD_FILE}). androidx.webkit 1.18 needs compileSdk 33 or higher and minSdk 24 or higher.`
  )
}

/**
 * Render the Android dependencies file — one Maven coordinate per line, for the opt-in capabilities the app uses.
 * The scaffold's `build.gradle.kts` adds each as `implementation(...)`; an app that uses none gets only the comment.
 */
export function renderAndroidDependenciesFile(wiring: NativeWiring): string {
  return (
    [
      '# Generated by `pyreon-native wire` — Maven artifacts the Pyreon native capabilities',
      '# this app USES need (one per line). Do not edit by hand.',
      ...wiring.androidDependencies,
    ].join('\n') + '\n'
  )
}

/**
 * Render the Android R8 rules file — the concatenated rules of the opt-in capabilities the app uses. The scaffold's
 * release build applies it, so a capability's keep rules arrive with its code instead of by hand.
 */
export function renderAndroidProguardFile(wiring: NativeWiring): string {
  const parts = ['# Generated by `pyreon-native wire` — R8 rules the Pyreon native capabilities this app USES need.\n# Do not edit by hand.\n']
  for (const file of wiring.androidProguardFiles) parts.push(`\n# from ${basename(dirname(file))}/${basename(file)}\n${readFileSync(file, 'utf8')}`)

  return parts.join('')
}

/**
 * Stage every co-located Swift source into ONE directory the Xcode project
 * lists statically.
 *
 * Android reads its source roots at Gradle CONFIGURE time, so a package added
 * after the project was created is picked up on the next build. XcodeGen has
 * no analogue: `project.yml` is static YAML, generated by hand with
 * `xcodegen generate`, so a target `sources:` list written at scaffold time
 * cannot learn about a package installed later — which is why 27 Swift files
 * that moved out of `@pyreon/native-runtime-swift` into co-located packages
 * became unreachable from a scaffolded app while Android kept building.
 *
 * Copying into a fixed staging dir sidesteps the whole question: the project
 * lists `PyreonNative` once and forever, and a build-time restage makes the
 * contents current. It is the same shape `stage-web` already uses to land the
 * WebView bundle in the app's resource root.
 *
 * Only NON-SwiftPM dirs are staged (`wire` routes a package with its own
 * `Package.swift` to `iosSpmPackages` instead), so nothing here can collide
 * with a module the project already links.
 *
 * Returns the staged file count. Stale files are removed: the directory is
 * rebuilt from scratch, so a removed dependency's sources cannot linger and
 * keep compiling.
 */
export function stageIosSources(wiring: NativeWiring, outDir: string): number {
  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })
  let staged = 0
  for (const { module, dirs } of wiring.iosTargetSources) {
    for (const dir of dirs) {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isFile() || !entry.name.endsWith('.swift')) continue
        // Prefix with the module so two packages shipping the same file name
        // do not overwrite each other — the flat dir has no other namespace.
        copyFileSync(join(dir, entry.name), join(outDir, `${module}-${entry.name}`))
        staged++
      }
    }
  }

  return staged
}

/**
 * Point the Xcode project at each SwiftPM runtime through a fixed path.
 *
 * The scaffold hardcoded `../node_modules/@pyreon/native-runtime-swift`, which
 * only exists in a flat install. Under hoisting or pnpm the package lives
 * somewhere else entirely and `xcodegen generate` fails the spec outright —
 * `Invalid local package "PyreonRuntime"`, then `Could not resolve package
 * dependencies`. `wire` already resolves the real location; this is the
 * consumption half.
 *
 * A symlink rather than a copy: an SwiftPM package is a build INPUT that Xcode
 * resolves and builds in place, so copying it would duplicate a whole package
 * per app and break incremental builds. The link gives the spec a constant
 * relative path (`PyreonPackages/<name>`) whose target is whatever the install
 * layout actually produced — the same trade as staging the co-located sources,
 * for a thing that cannot be staged.
 *
 * Returns the linked package count. The directory is rebuilt each run, so a
 * link to a package that moved cannot go stale.
 */
export function linkIosPackages(wiring: NativeWiring, outDir: string): number {
  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })
  let linked = 0
  for (const pkg of wiring.iosSpmPackages) {
    // Name the link after the package DIRECTORY, not the Swift module: the
    // spec's `packages:` key already carries the module name, and two modules
    // could ship from one package root.
    const link = join(outDir, basename(pkg.path))
    symlinkSync(pkg.path, link)
    linked++
  }

  return linked
}

/**
 * Make an iOS project's whole Pyreon wiring current: co-located Swift staged
 * into `PyreonNative/`, SwiftPM runtimes linked into `PyreonPackages/`.
 *
 * One call because they are one question — "what does this app's dependency
 * graph mean for the Xcode project?" — and a caller that ran only half would
 * get a project that compiles the feature sources and cannot resolve the
 * runtime they import, or the reverse.
 */
export function stageIosWiring(
  wiring: NativeWiring,
  iosDir: string,
): { staged: number; linked: number } {
  return {
    staged: stageIosSources(wiring, join(iosDir, 'PyreonNative')),
    linked: linkIosPackages(wiring, join(iosDir, 'PyreonPackages')),
  }
}

// Re-export so the CLI + tests import the resolver family through one module.
export { findPackageDir, resolveNativeSources }
