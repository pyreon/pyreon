// Compile and RUN emitted schema structs against the SHIPPED schema runtime (`PyreonSchema.swift` / `PyreonSchema.kt`),
// and read the toolchains' warnings for them. Shared by the schema parity specs that have to execute the emit, not
// only compile it: a lowering can compile and still accept what the web rejects.
//
// Swift input arrives through `JSONSerialization`, the path a decoded response takes (a JSON `null` is `NSNull`);
// Kotlin input through the runtime's own `pyreonSchemaJson` reader (a JSON `null` is `null`, a whole number an Int).

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { jvmPath } from './differential-harness'
import { transform } from './first-party-plugins'

const SWIFT_SCHEMA = join(__dirname, '../../../runtime-swift/Sources/PyreonRuntime/PyreonSchema.swift')
const KOTLIN_SCHEMA = join(__dirname, '../../../runtime-kotlin/src/main/kotlin/com/pyreon/runtime/PyreonSchema.kt')

/** The Swift half runs on macOS only: the shipped `PyreonSchema.swift` reads NSNumber booleans through CoreFoundation. */
export const canRunSwiftSchema = (): boolean => isSwiftcAvailable() && process.platform === 'darwin'
export const canRunKotlinSchema = (): boolean => isKotlincAvailable() && jvmPath() !== undefined

/** The schema declarations the compiler emitted for `src`, minus the platform imports this harness replaces. */
export function schemaCode(src: string, target: 'swift' | 'kotlin'): { code: string; warnings: string[] } {
  const { code, warnings } = transform(src, { target })
  return {
    code: (code ?? '')
      .split('\n')
      .filter((l) => !/^\s*(import|package)\b/.test(l) && !/^\s*@Serializable\s*$/.test(l))
      .join('\n'),
    warnings,
  }
}

/**
 * The shipped `PyreonSchema.kt` minus its kotlinx-serialization half (`pyreonSchemaInput` / `pyreonSchemaValue`,
 * which need kotlinx on the classpath and which a schema's own `parse` never calls). Everything else stays verbatim.
 */
function kotlinSchemaRuntime(): string {
  const stripped = readFileSync(KOTLIN_SCHEMA, 'utf8')
    .replace(/^import kotlinx\.serialization\.[^\n]*\n/gm, '')
    .replace(/inline fun <reified T> pyreonSchemaInput[\s\S]*?\n}\n/, '')
    .replace(/inline fun <reified T> pyreonSchemaValue[^\n]*\n[^\n]*\n/, '')
  if (/^import kotlinx|Json\.encodeToString/m.test(stripped)) throw new Error('kotlinSchemaRuntime: a kotlinx reference survived the strip')
  if (!stripped.includes('sealed class PyreonSchemaError') || !stripped.includes('fun pyreonSchemaJson')) {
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

/** The lines of a compiler's output that are diagnostics about `file` (`warning:` / `error:`), deduplicated. */
function diagnosticsFor(output: string, file: string): string[] {
  return [...new Set(output.split('\n').filter((l) => l.includes(file) && /\b(warning|error):/.test(l)))]
}

/**
 * Compile `code` + `main` with the shipped Swift schema runtime and run it. `warnings` are swiftc's diagnostics for the
 * emitted file (the runtime's own are not this spec's business). Throws with swiftc's output when it does not compile.
 */
export function runSwiftSchema(code: string, main: string): { out: string[]; warnings: string[] } {
  return withTempDir((dir) => {
    writeFileSync(join(dir, 'main.swift'), `import Foundation\n${code}\n${main}\n`)
    writeFileSync(join(dir, 'PyreonSchema.swift'), readFileSync(SWIFT_SCHEMA, 'utf8'))
    let log: string
    try {
      log = execFileSync(
        'bash',
        ['-c', 'swiftc -module-cache-path "$1/mc" "$1/main.swift" "$1/PyreonSchema.swift" -o "$1/run" 2>&1', '_', dir],
        { encoding: 'utf8' },
      )
    } catch (e) {
      throw new Error(`the Swift emit does not compile:\n${String((e as { stdout?: unknown }).stdout ?? e)}`, { cause: e })
    }
    const out = execFileSync(join(dir, 'run'), { encoding: 'utf8' }).trimEnd().split('\n')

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
    let log: string
    try {
      log = execFileSync(
        'bash',
        ['-c', 'kotlinc "$1/Main.kt" "$1/PyreonSchema.kt" -include-runtime -d "$1/out.jar" 2>&1', '_', dir],
        {
          encoding: 'utf8',
          env: { ...process.env, PATH: `${java.includes('/') ? dirname(java) + delimiter : ''}${process.env.PATH ?? ''}` },
        },
      )
    } catch (e) {
      throw new Error(`the Kotlin emit does not compile:\n${String((e as { stdout?: unknown }).stdout ?? e)}`, { cause: e })
    }
    const out = execFileSync(java, ['-cp', join(dir, 'out.jar'), 'com.pyreon.runtime.MainKt'], { encoding: 'utf8' })
      .trimEnd()
      .split('\n')

    return { out, warnings: diagnosticsFor(log, 'Main.kt') }
  })
}

/** A string as a Swift string literal (JSON's escapes are Swift's for the text used here). */
export const swiftLit = (s: string): string => JSON.stringify(s)
/** A string as a Kotlin string literal (`$` escaped: it starts a template). */
export const kotlinLit = (s: string): string => JSON.stringify(s).replace(/\$/g, '\\$')
