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
import {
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
export function computeWiring(res: NativeSourceResolution, used: ReadonlySet<string> = new Set()): NativeWiring {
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
  for (const k of res.kotlinOptIn ?? []) {
    if (!k.whenUses.some((name) => used.has(name)) || seenKotlin.has(k.dir)) continue
    seenKotlin.add(k.dir)
    androidSrcDirs.push(k.dir)
    for (const g of k.gradle) if (!androidDependencies.includes(g)) androidDependencies.push(g)
    if (k.proguard !== undefined && !androidProguardFiles.includes(k.proguard)) androidProguardFiles.push(k.proguard)
  }

  // iOS: split each swift source into SPM-package (has Package.swift) vs
  // co-located target sources (does not). Group target sources by module.
  const iosSpmPackages: IosSpmPackage[] = []
  const spmSeen = new Set<string>()
  const targetByModule = new Map<string, string[]>()
  for (const module of swiftModules(res)) {
    targetByModule.set(module, [])
  }

  for (const s of res.swift) {
    const root = packageRootOf(s.dir)
    const isSpm = root ? existsSync(`${root}/Package.swift`) : false
    if (isSpm && root) {
      if (!spmSeen.has(root)) {
        spmSeen.add(root)
        iosSpmPackages.push({ module: s.module, path: root })
      }
    } else {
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
 * The opt-in names (`whenUses`) the app's source mentions, as whole words. A mention, not a resolved import: a
 * false positive wires a capability the app does not need (more code, never a broken build), while a false negative
 * would leave a used capability unwired — so the check errs toward wiring.
 */
export function usedOptInNames(res: NativeSourceResolution, appSource: string): Set<string> {
  const names = new Set((res.kotlinOptIn ?? []).flatMap((k) => k.whenUses))
  const used = new Set<string>()
  if (names.size === 0) return used
  for (const file of sourceFiles(appSource)) {
    const text = readFileSync(file, 'utf8')
    for (const name of names) if (!used.has(name) && new RegExp(`\\b${name}\\b`).test(text)) used.add(name)
  }

  return used
}

/** Resolve + compute wiring for an app directory in one call. `appSource` defaults to `<appDir>/src`. */
export function wireApp(appDir: string, appSource: string = join(appDir, 'src')): NativeWiring {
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

  return computeWiring(res, usedOptInNames(res, appSource))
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

/**
 * An app module written before `wire` emitted dependencies and R8 rules reads neither file. When the app uses an
 * opt-in capability that needs them, its build would fail later on an unresolved import (no artifact), or a minified
 * release would crash at launch (no keep rule). Name it here instead, before Gradle runs.
 */
export function gradleModuleProblem(wiring: { androidDependencies: string[]; androidProguardFiles: string[] }, moduleDir: string): string | undefined {
  const gradleFile = join(moduleDir, 'build.gradle.kts')
  if (!existsSync(gradleFile)) return undefined
  const gradle = readFileSync(gradleFile, 'utf8')
  const missing: string[] = []
  if (wiring.androidDependencies.length > 0 && !gradle.includes(ANDROID_DEPENDENCIES_FILE)) {
    missing.push(`the artifacts in ${ANDROID_DEPENDENCIES_FILE} (${wiring.androidDependencies.join(', ')})`)
  }
  if (wiring.androidProguardFiles.length > 0 && !gradle.includes(ANDROID_PROGUARD_FILE)) {
    missing.push(`the R8 rules in ${ANDROID_PROGUARD_FILE}`)
  }
  if (missing.length === 0) return undefined
  // The exact lines, so an app module that predates these files can be fixed by hand in one edit.
  const lines: string[] = []
  if (wiring.androidDependencies.length > 0 && !gradle.includes(ANDROID_DEPENDENCIES_FILE)) {
    lines.push(`in dependencies { }: ${wiring.androidDependencies.map((d) => `implementation("${d}")`).join(' ')}`)
  }
  if (wiring.androidProguardFiles.length > 0 && !gradle.includes(ANDROID_PROGUARD_FILE)) {
    lines.push(`in the release build type: proguardFile("${ANDROID_PROGUARD_FILE}")`)
  }

  return `[Pyreon] ${gradleFile} does not read ${missing.join(' or ')}, which a Pyreon capability this app uses needs (useBackgroundTasks needs WorkManager and a Room keep rule; <WebView> needs androidx.webkit and a keep rule). Add these lines: ${lines.join('; ')}. Or add the two blocks a new app gets from create-multiplatform, which follow the app's capabilities from then on: in dependencies { }, read ${ANDROID_DEPENDENCIES_FILE} and call implementation(...) for each line; in the release build type, proguardFile("${ANDROID_PROGUARD_FILE}") when it exists.`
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
