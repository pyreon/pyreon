/**
 * The `island()` calls of a module: how each island is called, what it loads
 * and when it becomes interactive.
 *
 * The server writes an island's name into the page, and the browser looks the
 * loader up under that name (`virtual:pyreon/islands-registry`). Both come
 * from here. If one of them read the call differently, the island would be on
 * the page and never become interactive.
 *
 * A call without a `name` gets one from its variable, so nobody has to write
 * it down and keep it unique:
 *
 *   const Counter = island(() => import('./Counter'), { hydrate: 'load' })
 *   // → name: 'Counter$<fnv1a6(relPath)>'
 *
 * The part from the file's path keeps two files with a `Counter` apart. The
 * derivation itself lives in `@pyreon/compiler` (`island-naming.ts`), because
 * its project scanner reports the same names. A call without a variable stays
 * without a name: there is nothing stable to derive one from, and `island()`
 * says so when it runs.
 */
import { deriveIslandName, islandRelPath } from '@pyreon/compiler'
import {
  type Argument,
  type CallExpression,
  type ImportDeclarationSpecifier,
  type ImportExpression,
  type ObjectExpression,
  type ObjectProperty,
  type Program,
  Visitor,
} from 'oxc-parser'
import { bareValue, type ModuleSyntax } from './module-syntax'
import type { TextEdit } from './source-map-chain'

export interface IslandCall {
  /** The name it has when it runs, or `undefined` when the call does not tell. */
  readonly name: string | undefined
  readonly hydrate: string
  /** What the loader imports, when it does nothing but `import('…')`. */
  readonly source: string | undefined
  /** Writes the derived name into a call that has no name of its own. */
  readonly nameEdit: TextEdit | undefined
}

/** The module's `island()` calls, in the order of the text. `root` is Vite's root. */
export function islandCalls(module: ModuleSyntax, root: string): IslandCall[] {
  if (!module.code.includes('island') || !module.program) return []
  const callees = localNames(module.program, 'island')
  const isImported = importsIsland(module.program)
  const derive = (variable: string): string =>
    deriveIslandName(variable, islandRelPath(root, module.id.split('?')[0]!))
  const variables = new Map<unknown, string>()
  const calls: IslandCall[] = []
  new Visitor({
    VariableDeclarator({ id, init }) {
      if (init && id.type === 'Identifier') variables.set(bareValue(init), id.name)
    },
    CallExpression(call) {
      if (call.callee.type !== 'Identifier' || !callees.has(call.callee.name)) return
      const source = call.arguments[0] && importedBy(call.arguments[0])
      // An app may have an `island()` of its own that does something else.
      if (!isImported && source === undefined) return
      calls.push({ source, ...optionsOf(call, module.code, variables.get(call), derive) })
    },
  }).visit(module.program)

  return calls
}

/** A call that loads a component on demand: `island(() => import('…'), { name })`, `lazy(() => import('…'))`. */
export interface LoaderCall {
  /** The `name` in its options, when it is written down there. */
  readonly name: string | undefined
  /** The `hydrate` in its options, `'load'` without one, `undefined` when the call does not tell. */
  readonly hydrate: string | undefined
  /** Every `import('…')` in its loader, as it is written. */
  readonly imports: readonly string[]
}

/** The calls of `callee` in the module that load something, in the order of the text. */
export function loaderCalls(module: ModuleSyntax, callee: 'island' | 'lazy'): LoaderCall[] {
  if (!module.code.includes(callee) || !module.program) return []
  const callees = localNames(module.program, callee)
  const calls: (Omit<LoaderCall, 'imports'> & { loader: Argument })[] = []
  const imports: ImportExpression[] = []
  new Visitor({
    CallExpression({ callee: fn, arguments: [loader, second] }) {
      if (!loader || fn.type !== 'Identifier' || !callees.has(fn.name)) return
      const options = second && bareValue(second)
      calls.push({ loader, ...(options?.type === 'ObjectExpression' ? writtenOptions(options) : { name: undefined, hydrate: options ? undefined : 'load' }) })
    },
    ImportExpression(node) {
      imports.push(node)
    },
  }).visit(module.program)

  return calls
    .map(({ loader, ...options }) => ({
      ...options,
      imports: imports.filter((node) => loader.start <= node.start && node.end <= loader.end).flatMap((node) => textOf(node.source) ?? []),
    }))
    .filter((call) => call.imports.length > 0)
}

function writtenOptions(options: ObjectExpression): Omit<LoaderCall, 'imports'> {
  const hydrate = propertyOf(options, 'hydrate')
  const isOpen = options.properties.some((p) => p.type === 'SpreadElement')

  return { name: textOf(propertyOf(options, 'name')), hydrate: hydrate || isOpen ? textOf(hydrate) : 'load' }
}

/** What a module calls the export `name` of a package. The plain name counts without an import: a build can add that later. */
function localNames(program: Program, name: string): Set<string> {
  const names = new Set([name])
  for (const statement of program.body) {
    if (statement.type !== 'ImportDeclaration' || statement.importKind === 'type') continue
    for (const specifier of statement.specifiers) {
      if (importedName(specifier) === name) names.add(specifier.local.name)
      else names.delete(specifier.local.name)
    }
  }

  return names
}

function importsIsland(program: Program): boolean {
  return program.body.some(
    (s) =>
      s.type === 'ImportDeclaration' &&
      s.importKind !== 'type' &&
      s.source.value.startsWith('@pyreon/') &&
      s.specifiers.some((specifier) => importedName(specifier) === 'island'),
  )
}

function importedName(specifier: ImportDeclarationSpecifier): string | undefined {
  if (specifier.type !== 'ImportSpecifier') return undefined
  const { imported } = specifier

  return imported.type === 'Identifier' ? imported.name : imported.value
}

/** The module that a loader `() => import('…')` gives as it is. */
function importedBy(loader: Argument): string | undefined {
  const fn = bareValue(loader)
  if (fn.type !== 'ArrowFunctionExpression' && fn.type !== 'FunctionExpression') return undefined
  let result = fn.body && bareValue(fn.body)
  if (result?.type === 'BlockStatement') {
    const [only, ...others] = result.body
    result = only?.type === 'ReturnStatement' && !others.length ? only.argument : null
  }
  if (result?.type === 'AwaitExpression') result = result.argument
  result &&= bareValue(result)

  return result?.type === 'ImportExpression' ? textOf(result.source) : undefined
}

function optionsOf(
  { arguments: [loader, second] }: CallExpression,
  code: string,
  variable: string | undefined,
  derive: (variable: string) => string,
): Omit<IslandCall, 'source'> {
  const options = second && bareValue(second)
  if (!loader || (options && options.type !== 'ObjectExpression')) {
    return { name: undefined, hydrate: 'load', nameEdit: undefined }
  }
  const hydrate = textOf(options && propertyOf(options, 'hydrate')) ?? 'load'
  const own = options && propertyOf(options, 'name')
  if (own || !variable) return { name: textOf(own), hydrate, nameEdit: undefined }

  const name = derive(variable)
  const property = `name: ${JSON.stringify(name)}`
  if (!options) {
    return { name, hydrate, nameEdit: insert(loader.end, `, { ${property} }`) }
  }
  const at = options.start + 1
  const needsSpace = /^[^\s}]/.test(code.slice(at, at + 1))

  return { name, hydrate, nameEdit: insert(at, ` ${property},${needsSpace ? ' ' : ''}`) }
}

const insert = (at: number, text: string): TextEdit => ({ start: at, end: at, text })

/** The value an object gives a key: the last one counts, as when it runs. */
function propertyOf(object: ObjectExpression, key: string): ObjectProperty['value'] | undefined {
  let value: ObjectProperty['value'] | undefined
  for (const p of object.properties) {
    if (p.type === 'Property' && keyOf(p) === key) value = p.value
  }

  return value
}

function keyOf({ key, computed }: ObjectProperty): string | undefined {
  if (key.type === 'Identifier') return computed ? undefined : key.name

  return key.type === 'Literal' && typeof key.value === 'string' ? key.value : undefined
}

/** The text of a string that is written down in the code. */
function textOf(value: Argument | undefined): string | undefined {
  const node = value && bareValue(value)
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value || undefined
  if (node?.type !== 'TemplateLiteral' || node.expressions.length > 0) return undefined

  return node.quasis[0]?.value.cooked || undefined
}
