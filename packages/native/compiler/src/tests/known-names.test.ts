// The compiler and its plugins write calls by a bare name (`max(a, b)`), and know an export by its name (`calleeName ===
// 'createRouter'`). An app can have something of its own under each of these names, so each has to be on the list that the
// app's things step aside for. Both are read here from the sources, so that a new one cannot be forgotten.
import { globSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FIRST_PARTY_PLUGINS } from '../../../../../scripts/native-first-party-plugins'
import { createCompiler } from '../compiler'
import { parseModule } from '../module-language'
import { authorsNames } from '../own-names'
import type { CompilerPlugin } from '../plugin-api'
import { RUNTIME_NAMES } from '../runtime-names'
import { swiftCode } from '../swift-source'

// oxc's ESTree output, read structurally.
// oxlint-disable-next-line typescript/no-explicit-any
type Node = any

const REPO = resolve(import.meta.dirname, '../../../../..')
const read = (file: string): string => readFileSync(join(REPO, file), 'utf8')

/** The files that write native code or read the app's: no lists of names, and nothing that only starts a native compiler. */
const SOURCES = globSync(['packages/native/compiler/src/*.ts', 'packages/*/*/src/native-plugin{.ts,/**/*.ts}'], { cwd: REPO }).filter(
  (file) => !/stubs|\.test\.|\/tests\/|swift-reserved|runtime-names|validate|kotlin-daemon|\/host\.ts|native-audit/.test(file),
)

/** Every node of a source file. */
function walk(file: string, visit: (node: Node, source: string) => void): void {
  const source = read(file)
  const go = (node: Node): void => {
    if (node === null || typeof node !== 'object') return
    if (typeof node.type === 'string') visit(node, source)
    for (const child of Object.values(node)) go(child)
  }
  go(parseModule(file, source).program.body)
}

const KEYWORDS = `as async await case catch defer do else finally for func fun get guard if import in init is let nil object of on or and
  return set switch throw throws to try val var when while`

const words = (text: string): ReadonlySet<string> => new Set(text.trim().split(/\s+/))

/** The bare names that `code` calls with arguments, but for what it declares itself. */
const bareCalls = (code: string): string[] => namesBefore(code, String.raw`\(`)

/** The bare names in `code` before `what`, but for those it declares itself. */
function namesBefore(code: string, what: string): string[] {
  const own = new Set([...code.matchAll(/(?:func|fun|let|var|val|case)\s+([a-z_]\w*)|([a-z_]\w*)\s*:/g)].map(([, declared, typed]) => declared ?? typed!))

  return [...code.matchAll(new RegExp(String.raw`(?<![\w.$@#§\\\`-])(?<!func )([a-z]\w*)(?:<[^()\n{}=]*>)?${what}`, 'g'))].map(([, name]) => name!).filter((name) => !own.has(name))
}

describe('a call by a bare name', () => {
  // Words of messages, the names of hooks and options in them, and what the code around a text declares.
  const NO_FUNCTIONS = words(`${KEYWORDS}
    addEdge addNode announce argument attrs bearer content discr doc dropFirst dropLast e fetch field literal logger model navigate
    parse prop ran rememberCameraLauncher retry rgba rocketstyle safeParse styled suffix text the toast type updateEdge updateNode useHotkey useKeyboard
    usePayments useUrlState value warning`)
  // `item(key = …) { … }` and `items(rows, key = …) { … }` of a LazyColumn: Kotlin passes over an app's function that does not take a
  // `key` and the block, whatever its scope.
  const OF_A_LAZY_LIST = words('item items')

  it('that an emitter or a plugin writes is on the list', () => {
    const missing = new Map<string, string>()
    for (const file of SOURCES) {
      walk(file, (node) => {
        const text = node.type === 'TemplateLiteral' ? node.quasis.map((part: Node) => part.value.cooked).join('§') : node.type === 'Literal' ? node.value : undefined
        // Four words in a row are a message.
        if (typeof text !== 'string' || /(^|\s)[a-z]+ [a-z]+ [a-z]+ [a-z]+(\s|$)/.test(text.replaceAll('§', 'x'))) return
        const code = text.replace(/`[^`]*`|"(?:\\.|[^"\\\n])*"|\/\/[^\n]*/g, ' ')
        for (const name of [...bareCalls(code), ...namesBefore(code, ' \\{')]) if (![RUNTIME_NAMES, NO_FUNCTIONS, OF_A_LAZY_LIST].some((known) => known.has(name)) && !name.startsWith('pyreon')) missing.set(name, file)
      })
    }
    expect([...missing]).toEqual([])
  })

  it('that a Swift runtime in the module of the app makes is on the list', () => {
    // What the language has, a case of an enum, a method that another file adds to the type, and a function that is a parameter.
    const NO_FUNCTIONS_IN_SWIFT = words(`${KEYWORDS} accessibilityElement array bool canImport cb decodeBase64url handler internal modifier nonisolated number os private
      subscript utsname`)
    const missing = new Map<string, string>()
    for (const file of globSync('packages/{core,fundamentals}/*/native/swift*/**/*.swift', { cwd: REPO })) {
      for (const name of bareCalls(swiftCode(read(file)))) if (!RUNTIME_NAMES.has(name) && !NO_FUNCTIONS_IN_SWIFT.has(name)) missing.set(name, file)
    }
    expect([...missing]).toEqual([])
  })

  it('that stands for a function of `Math` is on the list', () => {
    const functions = new Set<string>()
    walk('packages/native/compiler/src/emit-swift.ts', (node) => {
      if (node.type === 'VariableDeclarator' && node.id.name === 'SWIFT_MATH_DOUBLE') for (const { key } of node.init.properties) functions.add(key.name)
    })
    expect(functions.size).toBeGreaterThan(10)
    expect([...functions].filter((name) => !RUNTIME_NAMES.has(name))).toEqual([])
  })
})

describe('an export that is known by its name', () => {
  /** What the compiler and the plugins compare the name of a called function with. */
  function comparedNames(): Set<string> {
    const names = new Set<string>()
    for (const file of SOURCES) {
      walk(file, (node, source) => {
        if (node.type !== 'BinaryExpression' || !/^[!=]==$/.test(node.operator)) return
        const [value, compared] = node.left.type === 'Literal' ? [node.right, node.left] : [node.left, node.right]
        // Not `typeof callee === 'string'`.
        const text = value.type === 'UnaryExpression' ? '' : source.slice(value.start, value.end)
        if (compared.type === 'Literal' && typeof compared.value === 'string' && /^[a-z]\w*$/.test(compared.value) && /(?:callee\)?\??\.name(?: as string\))?|callee|calleeName)$/i.test(text)) names.add(compared.value)
      })
    }

    return names
  }

  /** Which of `names` an app has for its own things as own names. */
  function ownNamesOf(names: readonly string[]): string[] {
    const own: string[] = []
    const probe: CompilerPlugin = {
      name: 'probe',
      apiVersion: 2,
      prepareIR(module) {
        own.push(...module.helperFns.map(({ name }) => name).filter((name) => authorsNames(name) !== name).map(authorsNames))

        return module
      },
    }
    const source = names.map((name) => `export function ${name}(value: number): number { return value }`).join('\n')
    createCompiler({ plugins: [...FIRST_PARTY_PLUGINS, probe] }).transform(source, { target: 'swift', filename: '/app/App.tsx' })

    return own
  }

  it('is another one than what an app calls by that name', () => {
    // Functions of JavaScript, a function of another package, and one that is compared together with where it comes from.
    const NO_EXPORTS = words('fetch isFinite isNaN parseFloat parseInt setInterval setTimeout type webSocketChannel')
    const names = [...comparedNames()].filter((name) => !NO_EXPORTS.has(name))
    expect(names.length).toBeGreaterThan(40)
    const own = new Set(ownNamesOf(names))
    expect(names.filter((name) => !own.has(name))).toEqual([])
  })
})
