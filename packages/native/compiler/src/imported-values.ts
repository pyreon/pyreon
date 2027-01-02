// The value of a constant that another file of the app exports, where the build needs it: `createI18n({ messages: { en } })`
// with `import { en } from './messages/en'`. The file need not be one that native code is made from: only its value is
// read, as the web's bundler reads it.
//
// The value is given as one literal. Every name in it is followed, in its own file and through the imports there, and a
// value that is only known when the app runs (a call, a signal) has none.
import type { ModuleIndex } from './module-index'
import { withJsonImports } from './json-imports'
import { parseModule } from './module-language'
import { nameTable, type NameTable } from './name-table'
import { hasDynamicKey, staticPropKey, unwrapTypeLayers } from './plugin-ast'

// oxlint-disable-next-line typescript/no-explicit-any -- a parser node
type Node = any

interface Module {
  readonly path: string
  readonly names: NameTable
  readonly body: readonly Node[]
}

/** The literal that `name` of the module `spec` is, imported in the file at `from`; its nodes stand where `at` does. */
export function importedValue(from: string, spec: string, name: string, at: Node, index: ModuleIndex): Node | undefined {
  const literal = exportedLiteral(from, spec, name, { index, seen: new Set() })

  return literal === undefined ? undefined : placed(literal, at)
}

interface Search {
  readonly index: ModuleIndex
  /** The constants on the way to this one. */
  readonly seen: ReadonlySet<string>
}

function moduleAt(path: string, { index }: Search): Module | undefined {
  return index.memo(`values\0${path}`, () => {
    const source = index.source(path, withJsonImports(index))
    const parsed = source === undefined ? undefined : parseModule(path, source)
    if (parsed === undefined || parsed.errors.length > 0) return undefined

    return { path, names: nameTable(parsed.program), body: (parsed.program as Node).body }
  })
}

function exportedLiteral(from: string, spec: string, name: string, search: Search): Node | undefined {
  const { index } = search
  if (name === '*' || !index.isAppImport(from, spec)) return undefined
  const target = index.resolve(from, spec)
  const found = target === undefined ? undefined : index.resolveExport(target.path, name, withJsonImports(index))
  const home = found !== undefined && 'reason' in found ? found.declaredAt : found
  const module = home === undefined ? undefined : moduleAt(home.path, search)
  if (home === undefined || module === undefined) return undefined
  if (home.name !== 'default') return constantLiteral(module, home.name, search)
  const stmt = module.body.find((s) => s.type === 'ExportDefaultDeclaration')

  return stmt === undefined ? undefined : literalOf(stmt.declaration, module, search)
}

function constantLiteral(module: Module, name: string, { index, seen }: Search): Node | undefined {
  const key = `${module.path}#${name}`
  const declaration = module.names.top(name, 'value')
  if (declaration === undefined || seen.has(key)) return undefined
  const search = { index, seen: new Set([...seen, key]) }
  if (declaration.kind === 'import') return exportedLiteral(module.path, declaration.module, declaration.name, search)
  if (declaration.kind !== 'top' || !declaration.isConst || declaration.by.id?.type !== 'Identifier') return undefined

  return literalOf(declaration.by.init, module, search)
}

/** `node` with every name in it followed; `undefined` where a part of it is only known when the app runs. */
function literalOf(node: Node, module: Module, search: Search): Node | undefined {
  const n = unwrapTypeLayers(node)
  switch (n?.type) {
    case 'Literal':
      return n.regex || n.bigint ? undefined : n
    case 'UnaryExpression':
      return n.operator === '-' && typeof n.argument.value === 'number' ? n : undefined
    case 'TemplateLiteral':
      return textOf(n, module, search)
    case 'Identifier':
      return constantLiteral(module, n.name, search)
    case 'MemberExpression':
      return propertyOf(literalOf(n.object, module, search), n.computed ? literalOf(n.property, module, search)?.value : n.property.name)
    case 'ArrayExpression': {
      const elements = (n.elements as Node[]).map((e) => (e === null || e.type === 'SpreadElement' ? undefined : literalOf(e, module, search)))

      return elements.includes(undefined) ? undefined : { ...n, elements }
    }
    case 'ObjectExpression':
      return objectOf(n, module, search)
    default:
      return undefined
  }
}

function textOf(node: Node, module: Module, search: Search): Node | undefined {
  let text = ''
  for (const [i, quasi] of (node.quasis as Node[]).entries()) {
    text += quasi.value.cooked
    if (i === node.expressions.length) break
    const value: unknown = literalOf(node.expressions[i], module, search)?.value
    if (typeof value !== 'string' && typeof value !== 'number') return undefined
    text += String(value)
  }

  return { type: 'Literal', start: node.start, end: node.end, value: text, raw: JSON.stringify(text) }
}

/** The value of `key` in an object literal, its last one. */
export function propertyOf(object: Node | undefined, key: unknown): Node | undefined {
  if (object?.type !== 'ObjectExpression') return undefined

  return (object.properties as Node[]).findLast((p) => staticPropKey(p) === String(key))?.value
}

/** An object with its spreads written out: a later entry replaces an earlier one, and keeps its place. */
function objectOf(node: Node, module: Module, search: Search): Node | undefined {
  const entries = new Map<string, Node>()
  for (const property of node.properties as Node[]) {
    if (property.type === 'SpreadElement') {
      const spread = literalOf(property.argument, module, search)
      if (spread?.type !== 'ObjectExpression') return undefined
      for (const p of spread.properties as Node[]) entries.set(staticPropKey(p)!, p.value)
      continue
    }
    const key = hasDynamicKey(property) ? literalOf(property.key, module, search)?.value : staticPropKey(property)
    const value = property.kind === 'init' ? literalOf(property.value, module, search) : undefined
    if (typeof key !== 'string' || value === undefined) return undefined
    entries.set(key, value)
  }

  return { ...node, properties: [...entries].map(([key, value]) => propertyNode(key, value)) }
}

const propertyNode = (key: string, value: Node): Node => ({
  type: 'Property',
  kind: 'init',
  computed: false,
  shorthand: false,
  method: false,
  start: value.start,
  end: value.end,
  key: { type: 'Literal', start: value.start, end: value.end, value: key, raw: JSON.stringify(key) },
  value,
})

/** A copy of `node` that stands where `at` does: a message about it names the line that reads it. */
function placed(node: Node, at: Node): Node {
  if (Array.isArray(node)) return node.map((child) => placed(child, at))
  if (node === null || typeof node !== 'object') return node
  const copy = Object.fromEntries(Object.entries(node).map(([key, value]) => [key, placed(value, at)]))

  return typeof node.type === 'string' ? { ...copy, start: at.start, end: at.end } : copy
}

/** Where a call that is read when the app is built looks a name up. */
export interface StaticScope {
  /** The value a `const` of the component around the call is declared with. */
  own(name: string): Node | undefined
  /** The same for a `const` at the top level of the file. */
  constant(name: string): Node | undefined
  imported(name: string): { readonly module: string; readonly name: string } | undefined
  /** The file, and the app around it; absent for a source that is compiled by itself. */
  readonly app: { readonly path: string; readonly index: ModuleIndex } | undefined
  /** A name of the file was followed. */
  read(name: string): void
}

/** `node`, or the value of the constant it names (`EN`, `locales.en`), in this file or in the one it is imported from. */
export function staticNode(node: Node | undefined, scope: StaticScope, seen: ReadonlySet<string> = new Set()): Node | undefined {
  if (node?.type === 'MemberExpression') {
    const key = node.computed ? staticNode(node.property, scope, seen)?.value : node.property.name

    return staticNode(propertyOf(unwrapTypeLayers(staticNode(unwrapTypeLayers(node.object), scope, seen)), key), scope, seen) ?? node
  }
  if (node?.type !== 'Identifier' || seen.has(node.name)) return node
  const { name } = node
  const own = scope.own(name)
  if (own !== undefined) return staticNode(own, scope, new Set([...seen, name]))
  const constant = scope.constant(name)
  if (constant !== undefined) {
    scope.read(name)

    return staticNode(constant, scope, new Set([...seen, name]))
  }
  const from = scope.imported(name)
  const value = from === undefined || scope.app === undefined ? undefined : importedValue(scope.app.path, from.module, from.name, node, scope.app.index)
  if (value !== undefined) scope.read(name)

  return value ?? node
}
