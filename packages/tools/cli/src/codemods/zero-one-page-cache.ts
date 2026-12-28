import { loadTs } from '../typescript'
import { parse } from './bindings'
import { placeAt, takenFrom } from './taken-from'
import type { ByHand, Codemod } from './types'

type TS = typeof import('typescript')
type Node = import('typescript').Node
type CallExpression = import('typescript').CallExpression
type ImportSpecifier = import('typescript').ImportSpecifier
type ObjectLiteral = import('typescript').ObjectLiteralExpression
type SourceFile = import('typescript').SourceFile
type Statement = import('typescript').Statement
type Edit = { start: number; end: number; text: string }

const ID = 'zero-one-page-cache'

const PACKAGES = new Set(['@pyreon/server', '@pyreon/zero', '@pyreon/zero/server'])

const CHANGED = new Map([
  ['createISRHandler', "`createISRHandler` around `createServer` is an error now: remove it, and give its options to `createServer({ …, config: { mode: 'isr', isr: { … } } })`. Around anything else it stays"],
  ['keepCacheFront', '`keepCacheFront(fn, server)` is `wrapServer(server, fn)` now'],
])

/** A file with the names it imports from a Pyreon package and every use of an identifier. */
interface Module {
  ts: TS
  sf: SourceFile
  imports: Map<string, ImportSpecifier>
  uses: Map<string, Node[]>
}

function readModule(ts: TS, source: string, relPath: string): Module {
  const kind = /\.[mc]?tsx$|\.jsx$/.test(relPath) ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const sf = ts.createSourceFile(relPath, source, ts.ScriptTarget.ESNext, true, kind)
  const imports = new Map<string, ImportSpecifier>()
  const uses = new Map<string, Node[]>()
  const visit = (node: Node): void => {
    if (ts.isImportDeclaration(node)) {
      const names = node.importClause?.namedBindings
      const isPyreon = ts.isStringLiteral(node.moduleSpecifier) && /^@pyreon\/(?:server|zero)(?:\/server)?$/.test(node.moduleSpecifier.text)
      // A renamed import is left alone.
      if (isPyreon && names && ts.isNamedImports(names)) for (const name of names.elements) if (!name.propertyName) imports.set(name.name.text, name)

      return
    }
    if (ts.isIdentifier(node)) uses.set(node.text, [...(uses.get(node.text) ?? []), node])
    ts.forEachChild(node, visit)
  }
  visit(sf)

  return { ts, sf, imports, uses }
}

const textOf = ({ sf }: Module, node: Node): string => node.getText(sf)

/** The calls of an imported function with two plain arguments, or `undefined` when it is used in another way too. */
function callsOf(module: Module, name: string): CallExpression[] | undefined {
  const { ts, imports, uses } = module
  if (!imports.has(name)) return undefined
  const calls = (uses.get(name) ?? []).map(({ parent }) => parent)
  const isPlain = (node: Node): node is CallExpression =>
    ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name && node.arguments.length === 2 && !node.arguments.some(ts.isSpreadElement)

  return calls.length > 0 && calls.every(isPlain) ? (calls as CallExpression[]) : undefined
}

/** Take `name` out of its import. */
function dropImport({ sf, imports }: Module, name: string): Edit {
  const specifier = imports.get(name) as ImportSpecifier
  const rest = specifier.parent.elements.filter((other) => other !== specifier)
  const clause = specifier.parent.parent
  if (rest.length > 0) return { start: specifier.parent.getStart(sf), end: specifier.parent.getEnd(), text: `{ ${rest.map((other) => other.getText(sf)).join(', ')} }` }

  return clause.name ? { start: clause.name.getEnd(), end: specifier.parent.getEnd(), text: '' } : wholeLine(sf, clause.parent)
}

/** `statement` with the line end after it. */
function wholeLine(sf: SourceFile, statement: Node): Edit {
  const end = statement.getEnd()

  return { start: statement.getStart(sf), end: sf.text[end] === '\n' ? end + 1 : end, text: '' }
}

/** `keepCacheFront(fn, server)` → `wrapServer(server, fn)`. */
function renameKeepCacheFront(module: Module): Edit[] {
  const calls = callsOf(module, 'keepCacheFront')
  if (!calls || module.uses.has('wrapServer') || module.imports.has('wrapServer')) return []
  const specifier = module.imports.get('keepCacheFront') as ImportSpecifier

  return [
    { start: specifier.getStart(module.sf), end: specifier.getEnd(), text: 'wrapServer' },
    ...calls.map((call) => ({
      start: call.getStart(module.sf),
      end: call.getEnd(),
      text: `wrapServer(${textOf(module, call.arguments[1] as Node)}, ${textOf(module, call.arguments[0] as Node)})`,
    })),
  ]
}

interface ServerCall {
  options: ObjectLiteral
  call: CallExpression
  /** The `const` the call was in, when nothing else uses that. */
  statement?: Statement
}

/** `call` when it is `createServer({ … })`. */
function directServerCall({ ts, imports }: Module, call: CallExpression): ServerCall | undefined {
  const [options, more] = call.arguments
  const isServer = ts.isIdentifier(call.expression) && call.expression.text === 'createServer' && imports.has('createServer')

  return isServer && options && !more && ts.isObjectLiteralExpression(options) ? { options, call } : undefined
}

/** The call that `statement` gives the name `name`, when it is a `const` of its own that is not exported. */
function namedCall({ ts }: Module, statement: Statement, name: string): CallExpression | undefined {
  if (!ts.isVariableStatement(statement) || statement.modifiers || !(statement.declarationList.flags & ts.NodeFlags.Const)) return undefined
  const [declaration, second] = statement.declarationList.declarations
  if (second || !declaration?.initializer || !ts.isIdentifier(declaration.name) || declaration.name.text !== name) return undefined

  return ts.isCallExpression(declaration.initializer) ? declaration.initializer : undefined
}

/** The `createServer({ … })` that `node` is, or that is in a `const` only `node` uses. */
function serverCall(module: Module, node: Node): ServerCall | undefined {
  const { ts, sf, uses } = module
  if (ts.isCallExpression(node)) return directServerCall(module, node)
  if (!ts.isIdentifier(node) || uses.get(node.text)?.length !== 2) return undefined
  for (const statement of sf.statements) {
    const call = namedCall(module, statement, node.text)
    const found = call && directServerCall(module, call)
    if (found) return { ...found, statement }
  }

  return undefined
}

/** The options of `createServer` with `isr` in `config`, or `undefined` when they have such options already, or may have. */
function withCache(module: Module, options: ObjectLiteral, isr: string): string | undefined {
  const { ts, sf } = module
  const nameOf = (property: Node): string | undefined =>
    (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property) || ts.isMethodDeclaration(property)) &&
    (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
      ? property.name.text
      : undefined
  const isOpen = (object: ObjectLiteral): boolean => object.properties.some((property) => nameOf(property) === undefined)
  /** `object` with `property` added in front of what it has. */
  const add = (object: ObjectLiteral, property: string): string => {
    const start = object.getStart(sf)
    const inside = sf.text.slice(start + 1, object.getEnd())

    return object.properties.length > 0 ? `{ ${property},${inside}` : `{ ${property} }`
  }
  const cache = `mode: 'isr', isr: ${isr}`
  if (isOpen(options)) return undefined
  const config = options.properties.find((property) => nameOf(property) === 'config')
  if (!config) {
    const last = options.properties.at(-1)
    if (!last) return `{ config: { ${cache} } }`
    const start = options.getStart(sf)

    return `${sf.text.slice(start, last.getEnd())}, config: { ${cache} }${sf.text.slice(last.getEnd(), options.getEnd())}`
  }
  if (!ts.isPropertyAssignment(config) || !ts.isObjectLiteralExpression(config.initializer)) return undefined
  const own = config.initializer
  if (isOpen(own) || own.properties.some((property) => ['isr', 'mode'].includes(nameOf(property) as string))) return undefined

  return sf.text.slice(options.getStart(sf), own.getStart(sf)) + add(own, cache) + sf.text.slice(own.getEnd(), options.getEnd())
}

/** `createISRHandler(createServer({ … }), y)` → `createServer({ …, config: { mode: 'isr', isr: y } })`. */
function moveCacheIntoServer(module: Module): Edit[] {
  const { sf } = module
  const calls = callsOf(module, 'createISRHandler') ?? []
  const edits: Edit[] = []
  for (const call of calls) {
    const [inner, isr] = call.arguments as unknown as [Node, Node]
    const server = serverCall(module, inner)
    const options = server && withCache(module, server.options, textOf(module, isr))
    if (!options) return []
    edits.push({ start: call.getStart(sf), end: call.getEnd(), text: `createServer(${options})` })
    if (server.statement) edits.push(wholeLine(sf, server.statement))
  }

  return edits.length > 0 ? [...edits, dropImport(module, 'createISRHandler')] : []
}

/**
 * zero 0.60: a server has one page cache.
 *
 * - `createISRHandler(createServer({ … }), options)`, which is an error now,
 *   → `createServer({ …, config: { mode: 'isr', isr: options } })`. The result has
 *   the purges, so what the app does with the handler goes on working.
 * - `keepCacheFront(fn, server)` of `@pyreon/server` → `wrapServer(server, fn)`.
 *
 * Only what the file spells out is rewritten: `createServer` called with an
 * object literal, in place or in a `const` that nothing else uses, without a
 * spread and without `isr` or `mode` in its `config`. Everything else is listed
 * by hand, and the build stops at it.
 */
export const zeroOnePageCache: Codemod = {
  id: ID,
  package: '@pyreon/zero',
  alsoMigrates: ['@pyreon/server'],
  introducedIn: '0.60.0',
  description:
    "Rewrite `createISRHandler(createServer({ … }), options)` to `createServer({ …, config: { mode: 'isr', isr: options } })`, and `keepCacheFront(fn, server)` to `wrapServer(server, fn)`.",
  matches: (p) => /\.[mc]?[jt]sx?$/.test(p),
  transform(source, relPath) {
    let out = source
    for (const [name, rewrite] of [['keepCacheFront', renameKeepCacheFront], ['createISRHandler', moveCacheIntoServer]] as const) {
      if (!new RegExp(`\\b${name}\\b`).test(out) || !out.includes('@pyreon/')) continue
      const edits = rewrite(readModule(loadTs(ID), out, relPath))
      for (const { start, end, text } of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, start) + text + out.slice(end)
    }

    return out === source ? null : out
  },
  byHand(source, relPath) {
    if (!/\bcreateISRHandler\b|\bkeepCacheFront\b/.test(source) || !source.includes('@pyreon/')) return []
    // What the codemod does not rewrite is still there after it.
    const rest = parse(ID, zeroOnePageCache.transform(source, relPath) ?? source, relPath)
    const stays = new Set(takenFrom(rest, PACKAGES, new Set(CHANGED.keys())).map(({ name }) => name))
    // Around a `createHandler` it is right.
    if (/\bcreateHandler\b/.test(source) && !/\bcreateServer\b/.test(source)) stays.delete('createISRHandler')
    const ctx = parse(ID, source, relPath)

    return takenFrom(ctx, PACKAGES, stays).map(({ name, node }): ByHand => placeAt(ctx, node, CHANGED.get(name) as string))
  },
}
