// Compile and RUN emitted schema structs against the SHIPPED schema runtime (`PyreonSchema.swift` / `PyreonSchema.kt`),
// and read the toolchains' warnings for them. Shared by the schema parity specs that have to execute the emit, not
// only compile it: a lowering can compile and still accept what the web rejects.
//
// Swift input arrives through `JSONSerialization`, the path a decoded response takes (a JSON `null` is `NSNull`);
// Kotlin input through the runtime's own `pyreonSchemaJson` reader (a JSON `null` is `null`, a whole number an Int).

import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { canRunKotlin, jvmPath, kotlinToolchain } from './differential-harness'
import { transform } from './first-party-plugins'

/** This tree's `packages/native`: the runtime every run compiles against, unless a run names another tree's. */
const NATIVE = join(__dirname, '../../..')
const swiftSchemaOf = (native: string): string => join(native, 'runtime-swift/Sources/PyreonRuntime/PyreonSchema.swift')
const kotlinSchemaOf = (native: string): string => join(native, 'runtime-kotlin/src/main/kotlin/com/pyreon/runtime/PyreonSchema.kt')
/** `PyreonMap` / `PyreonSet`: a typed value's `Record` property is one, so the typed path compiles it in. */
const swiftCollectionsOf = (native: string): string => join(native, 'runtime-swift/Sources/PyreonRuntime/PyreonCollections.swift')
/** `@PyreonNullable`, on a field that is written as `null`. */
const swiftJsonOf = (native: string): string => join(native, 'runtime-swift/Sources/PyreonRuntime/PyreonJSON.swift')
const KOTLIN_SCHEMA = kotlinSchemaOf(NATIVE)

/** The Swift half runs on macOS only: the shipped `PyreonSchema.swift` reads NSNumber booleans through CoreFoundation. */
export const canRunSwiftSchema = (): boolean => isSwiftcAvailable() && process.platform === 'darwin'
export const canRunKotlinSchema = (): boolean => isKotlincAvailable() && jvmPath() !== undefined
/**
 * The typed path needs the REAL kotlinx-serialization (runtime jars + kotlinc's plugin): `pyreonSchemaInput` runs it.
 * Through `canRunKotlin`, so under `PYREON_REQUIRE_NATIVE_VALIDATE=1` a missing toolchain fails instead of skipping.
 */
export const canRunKotlinTypedSchema = (): boolean => canRunKotlin()

/**
 * The schema declarations the compiler emitted for `src`, minus the platform imports this harness replaces. With
 * `keepSerialization` (the typed path) a Kotlin `@Serializable` and the imports stay: kotlinx serialises the values.
 */
export function schemaCode(
  src: string,
  target: 'swift' | 'kotlin',
  options: { keepSerialization?: boolean } = {},
): { code: string; warnings: string[] } {
  const { code, warnings } = transform(src, { target })
  const lines = (code ?? '').split('\n')
  return {
    code: options.keepSerialization
      ? lines.filter((l) => !/^\s*package\b/.test(l)).join('\n')
      : lines.filter((l) => !/^\s*(import|package)\b/.test(l) && !/^\s*@(?:Serializable|OptIn\(ExperimentalSerializationApi::class\))\s*$/.test(l)).join('\n').replaceAll('@EncodeDefault ', ''),
    warnings,
  }
}

/**
 * The shipped `PyreonSchema.kt` minus its kotlinx-serialization half (`pyreonSchemaInput` / `pyreonSchemaValue`,
 * which need kotlinx on the classpath and which a schema's own `parse` never calls). Everything else stays verbatim.
 */
export function kotlinSchemaRuntime(): string {
  const stripped = readFileSync(KOTLIN_SCHEMA, 'utf8')
    .replace(/^import kotlinx\.serialization\.[^\n]*\n/gm, '')
    // The `nils` overloads (two-line expression bodies) first, so the block pattern below cannot run past them.
    .replace(/inline fun <reified T> pyreonSchema(?:Input|Value)\(value: T, nils: PyreonSchemaNils\)[^\n]*\n[^\n]*\n/g, '')
    .replace(/inline fun <reified T> pyreonSchemaInput[\s\S]*?\n}\n/, '')
    .replace(/inline fun <reified T> pyreonSchemaValue[^\n]*\n[^\n]*\n/, '')
    .replace(/@PublishedApi\ninternal val pyreonSchemaFormat[\s\S]*?\n}\n/, '')
  if (/^import kotlinx|Json\.encodeToString|pyreonSchemaFormat/m.test(stripped)) throw new Error('kotlinSchemaRuntime: a kotlinx reference survived the strip')
  if (!stripped.includes('sealed class PyreonSchemaError') || !stripped.includes('fun pyreonSchemaJson') || !stripped.includes('class PyreonSchemaNils')) {
    throw new Error('kotlinSchemaRuntime: the strip removed what the schema harness needs')
  }

  return stripped
}

function withTempDir<T>(fn: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-schema-native-'))
  try {
    return fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** How long one compile or run may take before it is killed: a stalled toolchain must fail the spec, not hang it. */
const TOOL_TIMEOUT_MS = 240_000

/**
 * Run a compiler in a process group of its own and kill the WHOLE group when it overruns: kotlinc's launcher is a
 * shell script that runs the JVM as a child, so killing only the process it started would leave the JVM running.
 * Returns stdout + stderr; throws with that output when it fails or times out (exit 124).
 */
const GROUP_TIMEOUT = `setpgrp(0, 0); $SIG{ALRM} = sub { kill('KILL', -$$); exit 124 }; alarm ${TOOL_TIMEOUT_MS / 1000}; system(@ARGV); exit($? >> 8)`

function compile(what: string, command: string, args: readonly string[], env?: NodeJS.ProcessEnv): string {
  const r = spawnSync('perl', ['-e', GROUP_TIMEOUT, command, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env })
  const log = `${r.stdout ?? ''}${r.stderr ?? ''}`
  if (r.error || r.status !== 0) {
    const why = r.status === 124 || r.signal ? ` (killed after ${TOOL_TIMEOUT_MS / 1000} s)` : r.error ? ` (${r.error.message})` : ''
    throw new Error(`the ${what} emit does not compile${why}:\n${log}`)
  }

  return log
}

/** Run a compiled program with the same hard timeout; its stdout as lines. */
function runProgram(command: string, args: readonly string[]): string[] {
  return execFileSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: TOOL_TIMEOUT_MS, killSignal: 'SIGKILL' })
    .trimEnd()
    .split('\n')
}

/** The lines of a compiler's output that are diagnostics about `file` (`warning:` / `error:`), deduplicated. */
function diagnosticsFor(output: string, file: string): string[] {
  return [...new Set(output.split('\n').filter((l) => l.includes(file) && /\b(warning|error):/.test(l)))]
}

/**
 * Compile `code` + `main` with the shipped Swift schema runtime and run it. `warnings` are swiftc's diagnostics for the
 * emitted file (the runtime's own are not this spec's business). Throws with swiftc's output when it does not compile.
 */
export function runSwiftSchema(
  code: string,
  main: string,
  options: { collections?: boolean; /** Another tree's `packages/native`, whose runtime to run against (a comparison). */ native?: string } = {},
): { out: string[]; warnings: string[] } {
  const native = options.native ?? NATIVE
  return withTempDir((dir) => {
    writeFileSync(join(dir, 'main.swift'), `import Foundation\n${code}\n${main}\n`)
    writeFileSync(join(dir, 'PyreonSchema.swift'), readFileSync(swiftSchemaOf(native), 'utf8'))
    const sources = ['main.swift', 'PyreonSchema.swift']
    if (options.collections) {
      writeFileSync(join(dir, 'PyreonCollections.swift'), readFileSync(swiftCollectionsOf(native), 'utf8'))
      sources.push('PyreonCollections.swift')
    }
    if (code.includes('@PyreonNullable')) {
      writeFileSync(join(dir, 'PyreonJSON.swift'), readFileSync(swiftJsonOf(native), 'utf8'))
      sources.push('PyreonJSON.swift')
    }
    const log = compile('Swift', 'swiftc', ['-module-cache-path', join(dir, 'mc'), ...sources.map((f) => join(dir, f)), '-o', join(dir, 'run')])
    const out = runProgram(join(dir, 'run'), [])

    return { out, warnings: diagnosticsFor(log, 'main.swift') }
  })
}

/** The Kotlin twin of `runSwiftSchema`: compiled with kotlinc beside the shipped runtime and run on a JVM. */
export function runKotlinSchema(code: string, main: string): { out: string[]; warnings: string[] } {
  const java = jvmPath()
  if (java === undefined) throw new Error('no JVM to run the Kotlin schema harness (install a JDK or set JAVA_HOME)')
  return withTempDir((dir) => {
    writeFileSync(join(dir, 'Main.kt'), `package com.pyreon.runtime\n\n${code}\n\nfun main() {\n${main}\n}\n`)
    writeFileSync(join(dir, 'PyreonSchema.kt'), kotlinSchemaRuntime())
    const log = compile('Kotlin', 'kotlinc', [join(dir, 'Main.kt'), join(dir, 'PyreonSchema.kt'), '-include-runtime', '-d', join(dir, 'out.jar')], javaEnv(java))
    const out = runProgram(java, ['-cp', join(dir, 'out.jar'), 'com.pyreon.runtime.MainKt'])

    return { out, warnings: diagnosticsFor(log, 'Main.kt') }
  })
}

/**
 * The typed-path twin of `runKotlinSchema`: the FULL shipped runtime (its kotlinx half included, which converts a
 * typed value) compiled with kotlinc's serialization plugin against the real kotlinx jars, so a `@Serializable` data
 * class reaches `parse` exactly as in an app.
 */
export function runKotlinTypedSchema(code: string, main: string, options: { /** See `runSwiftSchema`. */ native?: string } = {}): { out: string[]; warnings: string[] } {
  const java = jvmPath()
  const tc = kotlinToolchain()
  if (java === undefined || tc === undefined) throw new Error('no kotlinx-serialization toolchain for the typed schema harness')

  return withTempDir((dir) => {
    // The emit carries no imports (an app's build adds them); `@Serializable` must be kotlinx's.
    writeFileSync(
      join(dir, 'Main.kt'),
      `package com.pyreon.runtime\n\nimport kotlinx.serialization.EncodeDefault\nimport kotlinx.serialization.ExperimentalSerializationApi\nimport kotlinx.serialization.Serializable\n\n${code}\n\nfun main() {\n${main}\n}\n`,
    )
    writeFileSync(join(dir, 'PyreonSchema.kt'), readFileSync(kotlinSchemaOf(options.native ?? NATIVE), 'utf8'))
    const log = compile(
      'Kotlin',
      'kotlinc',
      [join(dir, 'Main.kt'), join(dir, 'PyreonSchema.kt'), `-Xplugin=${tc.plugin}`, '-cp', tc.classpath, '-d', join(dir, 'classes')],
      javaEnv(java),
    )
    const out = runProgram(java, ['-cp', [join(dir, 'classes'), tc.classpath, tc.stdlib].join(delimiter), 'com.pyreon.runtime.MainKt'])

    return { out, warnings: diagnosticsFor(log, 'Main.kt') }
  })
}

/** The environment kotlinc runs in: the JVM the harness found first on PATH. */
function javaEnv(java: string): NodeJS.ProcessEnv {
  return { ...process.env, PATH: `${java.includes('/') ? dirname(java) + delimiter : ''}${process.env.PATH ?? ''}` }
}

/** A string as a Swift string literal (JSON's escapes are Swift's for the text used here). */
export const swiftLit = (s: string): string => JSON.stringify(s)
/** A string as a Kotlin string literal (`$` escaped: it starts a template). */
export const kotlinLit = (s: string): string => JSON.stringify(s).replace(/\$/g, '\\$')
