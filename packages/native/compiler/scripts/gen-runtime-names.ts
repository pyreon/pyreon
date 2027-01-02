/**
 * Generate `src/runtime-names.ts`: every function, constant and variable that the native runtimes declare at the top level
 * of a file, in Swift or in Kotlin, and every function of the platform that native code calls by its bare name.
 *
 * The compiled code calls them by these names, and an app compiles beside them: each dependency's `native/swift/*.swift`
 * is in the app's own module, and Kotlin takes an app's own function before one that a star import brings in. So what an
 * app declares under one of these names has another one in native code (`own-names.ts`): in `function max(a, b)` that
 * uses `Math.max`, the Swift `max` would be the function itself.
 *
 * `runtime-names.test.ts` reads the runtime sources again and fails when the committed file is stale. `known-names.test.ts`
 * collects the calls that the emitters, the plugins and the co-located Swift runtimes write, and fails at one that is not here.
 *
 * Run: `bun packages/native/compiler/scripts/gen-runtime-names.ts`
 */

import { globSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { SWIFT_MODULES } from '../src/hidden-functions'
import { shippedRuntimeSwift, swiftCode } from './gen-swift-reserved-names'

const REPO = resolve(import.meta.dirname, '../../../..')
const OUT = join(import.meta.dirname, '../src/runtime-names.ts')

/** The functions of the platforms that native code calls by their bare names: Swift's and Foundation's, then those of Kotlin, Compose, Android and Apple's C libraries. */
export const PLATFORM_FUNCTIONS: readonly string[] = [
  ...Object.values(SWIFT_MODULES).flat(),
  ...`
  arrayOf awaitEachGesture awaitFirstDown delay derivedStateOf detectDragGestures detectHorizontalDragGestures
  detectTapGestures detectTransformGestures detectVerticalDragGestures drag emptyList emptyMap fadeIn fadeOut heading
  isSystemInDarkTheme listOf mapOf maxOf minOf mutableListOf mutableMapOf mutableSetOf mutableStateOf
  objc_setAssociatedObject onDispose painterResource println remember rememberCoroutineScope
  rememberLauncherForActivityResult rememberScrollState repeat run runCatching scaleIn scaleOut setOf
  slideInHorizontally slideInVertically slideOutHorizontally slideOutVertically spring tween uname withCheckedContinuation
  withCheckedThrowingContinuation withContext withTaskCancellationHandler withUnsafePointer
  `
    .trim()
    .split(/\s+/),
]

/** Every shipped runtime Kotlin file: the co-located ones of a package, and the runtime and router packages. */
export const shippedRuntimeKotlin = (repo: string = REPO): string[] =>
  globSync(['packages/{core,fundamentals}/*/native/kotlin*/**/*.kt', 'packages/native/{runtime,router}-kotlin/src/main/**/*.kt'], { cwd: repo })
    .map((path) => join(repo, path))
    .sort()

/** Kotlin source with a space for each comment, string and character. */
export const kotlinCode = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])+'/g, ' ')

const ANNOTATIONS = String.raw`^(?:@\w+(?:\([^)]*\))?[ \t]+)*`
const MODIFIERS = String.raw`((?:[a-z]+[ \t]+)*?)`
/** A declaration that begins a line stands in no type: what is inside one is indented. */
const SWIFT_DECLARATION = new RegExp(`${ANNOTATIONS}${MODIFIERS}(?:func|var|let)[ \\t]+([a-z_]\\w*)`, 'gm')

/** A private function counts too: beside one of the app with its name and type, Swift reports the second as a redeclaration. */
const swiftNames = (code: string): string[] => [...code.matchAll(SWIFT_DECLARATION)].map(([, , name]) => name!)

/**
 * What Kotlin code declares at its top level for other files with one of `keywords`, where the name begins with `first`.
 * `fun Row.name()` extends a type, and is called on a value of it.
 */
export const topLevelNames = (keywords: string, first: string): ((code: string) => string[]) => {
  const declaration = new RegExp(`${ANNOTATIONS}${MODIFIERS}(?:${keywords})[ \\t]+(?:<[^(=]*>[ \\t]+)?(?!interface\\b)(${first}\\w*)(?!\\w|[ \\t]*[.?]|[ \\t]*<[^(=\\n]*>\\.)`, 'gm')

  return (code) => [...code.matchAll(declaration)].flatMap(([, modifiers, name]) => (/private/.test(modifiers!) ? [] : [name!]))
}

const kotlinNames = topLevelNames('fun|val|var', '[a-z_]')

/** The names that the runtimes of a repo declare for the code beside them, sorted. */
export function scanRuntimeNames(repo: string = REPO): string[] {
  const swift = shippedRuntimeSwift(repo).flatMap((file) => swiftNames(swiftCode(readFileSync(file, 'utf8'))))
  const kotlin = shippedRuntimeKotlin(repo).flatMap((file) => kotlinNames(kotlinCode(readFileSync(file, 'utf8'))))

  return [...new Set([...swift, ...kotlin])].sort()
}

/** `names` in order, each once, in rows of a readable length. */
export function namesInRows(names: readonly string[]): string {
  const rows: string[] = []
  let row = ''
  for (const name of [...new Set(names)].sort()) {
    if (row.length + name.length + 1 > 116) {
      rows.push(row)
      row = ''
    }
    row += row === '' ? name : ` ${name}`
  }

  return [...rows, row].filter((text) => text !== '').join('\n')
}

/** The generated module's text for the names that the runtimes declare and the functions of the platforms. */
export const renderRuntimeNames = (runtimeNames: readonly string[]): string => `// GENERATED by packages/native/compiler/scripts/gen-runtime-names.ts — do not edit.
// Regenerate: bun packages/native/compiler/scripts/gen-runtime-names.ts
//
// The functions, constants and variables that the native runtimes declare at the top level of a file, in Swift or in
// Kotlin, and the functions of the platforms that native code calls by their bare names. What an app declares under one of
// these names has another one in native code (\`own-names.ts\`).
// Freshness: \`tests/runtime-names.test.ts\`.

// One string, not a list: the quotes and commas of a list are bytes for nothing.
export const RUNTIME_NAMES: ReadonlySet<string> = new Set(
  \`
${namesInRows([...runtimeNames, ...PLATFORM_FUNCTIONS])}
\`
    .trim()
    .split(/\\s+/),
)
`

if (import.meta.main) {
  writeFileSync(OUT, renderRuntimeNames(scanRuntimeNames()), 'utf8')
  console.log(`wrote ${relative(REPO, OUT)}`)
}
