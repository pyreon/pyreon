/**
 * The browser's copy of a route file has no server exports.
 *
 * A route file is one module for both sides: the browser needs its component,
 * loader and guard, the server also its `middleware`. A production build drops
 * what the browser's route records don't read, but the dev server serves
 * modules whole, and code with side effects stays in a build too. So the
 * exports only the server reads (`ROUTE_EXPORTS`) are taken out of the
 * browser's copy, with every import and declaration of the file that nothing
 * else in it uses. Dev and build run the same rule.
 *
 * What a file's other code uses stays, and so does `import './x'`. A top-level
 * declaration that nothing refers to runs as well (`const stats = init(env)`),
 * so what it uses stays with it. Names are compared, not scopes: a local
 * variable with the name of an import counts as a use of it, so a doubt keeps
 * the code. A file with neither a default export nor `layout` is a helper that
 * lies next to the routes, and stays whole.
 *
 * Removed text becomes spaces: every line and column stays where it was, and
 * the source map with it.
 */
import { realpathSync } from 'node:fs'
import { parseSync } from 'oxc-parser'
import type { Plugin } from 'vite'
import { isRouteFile, routeLang, toPosixPath } from './fs-router'
import { type AstNode, walk } from './module-ast'
import { SERVER_ROUTE_EXPORTS } from './route-exports'

interface Range {
  start: number
  end: number
  /** A whole statement: what follows must not join the line before it. */
  statement?: boolean
}

/** A top-level part of the file that can go on its own: an import's name, a declarator, a function, a class. */
interface Part {
  /** The names it declares. */
  names: string[]
  /** The names its code uses. */
  uses: Set<string>
  /** The route exports it declares, when all it exports is for the server. */
  serverExport: boolean
  /** Does its code run when the module loads? A function's runs only for who calls it. */
  runs: boolean
  node: AstNode
}

const mentions = (names: ReadonlySet<string>): RegExp => new RegExp(`\\b(?:${[...names].join('|')})\\b`)

const MAY_HAVE_SERVER_EXPORT = mentions(SERVER_ROUTE_EXPORTS)

/** TypeScript nodes that wrap a value: only their `expression` runs. */
const TS_VALUE_WRAPPERS = new Set([
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
  'TSTypeAssertion',
  'TSInstantiationExpression',
])

/** TypeScript nodes that run. Every other `TS…` node is a type. */
const TS_CODE = new Set([
  'TSEnumDeclaration',
  'TSEnumBody',
  'TSEnumMember',
  'TSModuleDeclaration',
  'TSModuleBlock',
  'TSParameterProperty',
  'TSExportAssignment',
  'TSImportEqualsDeclaration',
  'TSExternalModuleReference',
  'TSAbstractPropertyDefinition',
  'TSAbstractMethodDefinition',
])

/** `node`'s name when it is only a label for a value (`ctx.middleware`, `{ middleware: x }`), not a use of one. */
function isLabel(node: AstNode, parent: AstNode | null): boolean {
  if (parent === null) return false
  if (parent.type === 'MemberExpression' || parent.type === 'JSXMemberExpression') {
    return parent.property === node && parent.computed !== true
  }
  if (parent.type === 'JSXAttribute') return parent.name === node
  if (parent.type === 'LabeledStatement' || parent.type === 'BreakStatement' || parent.type === 'ContinueStatement') {
    return parent.label === node
  }

  return parent.key === node && parent.computed !== true && parent.shorthand !== true
}

/** The names the code under `node` uses. */
export function namesUsed(node: unknown, into = new Set<string>()): Set<string> {
  walk(node, null, (n, parent) => {
    if (n.type === 'MetaProperty') return false
    if (TS_VALUE_WRAPPERS.has(n.type)) {
      namesUsed(n.expression, into)

      return false
    }
    if (n.type.startsWith('TS') && !TS_CODE.has(n.type)) return false
    if ((n.type === 'Identifier' || n.type === 'JSXIdentifier') && !isLabel(n, parent)) into.add(n.name as string)
  })

  return into
}

/** The names a declaration's pattern binds. */
function namesBound(pattern: AstNode | null): string[] {
  if (!pattern) return []
  switch (pattern.type) {
    case 'Identifier':
      return [pattern.name as string]
    case 'ObjectPattern':
      return (pattern.properties as AstNode[]).flatMap((p) =>
        namesBound((p.type === 'RestElement' ? p.argument : p.value) as AstNode),
      )
    case 'ArrayPattern':
      return (pattern.elements as (AstNode | null)[]).flatMap(namesBound)
    case 'AssignmentPattern':
      return namesBound(pattern.left as AstNode)
    case 'RestElement':
      return namesBound(pattern.argument as AstNode)
    default:
      return []
  }
}

/** `name` of an `Identifier` or of a string export name (`export { x as 'y' }`). */
const nameOf = (node: unknown): string => {
  const n = node as AstNode

  return (n.name ?? n.value) as string
}

/** What makes a file a page or a layout. */
const isComponentName = (name: string): boolean => name === 'default' || name === 'layout'

/** What a route file's top level says about who uses what. */
interface RouteFile {
  /** The route exports that the copy is without. */
  serverNames: ReadonlySet<string>
  parts: Part[]
  /** Names used by code that stays in any case. */
  usedByRest: Set<string>
  /** `export { gate as middleware }`: the specifiers for the server, with their local name (none in a re-export). */
  serverSpecifiers: { node: AstNode; local: string | null }[]
  /** Does it export a page or a layout? */
  isRoute: boolean
}

/**
 * `code` of a route file as the browser gets it, or `null` when it is the same.
 * `serverNames` are the route exports that go. `usedBefore` are the names that
 * code used which is gone already: what they lead to goes as well, in a helper too.
 */
export function withoutServerExports(
  code: string,
  filename: string,
  serverNames: ReadonlySet<string> = SERVER_ROUTE_EXPORTS,
  usedBefore: ReadonlySet<string> = new Set(),
): string | null {
  if (usedBefore.size === 0 && !(serverNames === SERVER_ROUTE_EXPORTS ? MAY_HAVE_SERVER_EXPORT : mentions(serverNames)).test(code)) return null
  const parsed = parseSync(filename, code, { sourceType: 'module', lang: routeLang(filename) })
  // Vite's own transform reports a syntax error.
  if (parsed.errors.length > 0) return null

  const statements = (parsed.program as unknown as AstNode).body as AstNode[]
  const file: RouteFile = { serverNames, parts: [], usedByRest: new Set(), serverSpecifiers: [], isRoute: false }
  for (const statement of statements) readStatement(file, statement)
  const gone = file.isRoute || usedBefore.size > 0 ? whatGoes(file, usedBefore) : new Set<AstNode>()
  if (gone.size === 0) return null

  let out = code
  for (const { start, end, statement } of statements.flatMap((one) => rangesGone(code, one, gone))) {
    const spaces = blank(code.slice(start, end))
    out = out.slice(0, start) + (statement ? `;${spaces.slice(1)}` : spaces) + out.slice(end)
  }

  return out
}

function readStatement(file: RouteFile, statement: AstNode): void {
  switch (statement.type) {
    case 'ImportDeclaration':
      for (const node of statement.specifiers as AstNode[]) {
        file.parts.push({ names: [nameOf(node.local)], uses: new Set(), serverExport: false, runs: false, node })
      }
      break
    case 'ExportNamedDeclaration':
      if (statement.declaration) readDeclaration(file, statement.declaration as AstNode, true)
      else readExportList(file, statement)
      break
    case 'ExportAllDeclaration':
      // `export * as middleware from './gate'`
      if (statement.exported && file.serverNames.has(nameOf(statement.exported))) {
        file.serverSpecifiers.push({ node: statement, local: null })
      }
      break
    case 'ExportDefaultDeclaration':
      file.isRoute = true
      namesUsed(statement, file.usedByRest)
      break
    default:
      readDeclaration(file, statement, false)
  }
}

/** `{ type Name }` in a list. */
const isType = (node: AstNode): boolean => node.importKind === 'type' || node.exportKind === 'type'

/** `export { a, b as middleware }`, also `… from './x'`. */
function readExportList(file: RouteFile, statement: AstNode): void {
  for (const node of statement.specifiers as AstNode[]) {
    const local = statement.source ? null : nameOf(node.local)
    const exported = nameOf(node.exported)
    if (isComponentName(exported)) file.isRoute = true
    if (file.serverNames.has(exported)) file.serverSpecifiers.push({ node, local })
    else if (local !== null) file.usedByRest.add(local)
  }
}

/** A declaration, or any other statement: that one runs, so it stays with all it uses. */
function readDeclaration(file: RouteFile, statement: AstNode, exported: boolean): void {
  const isVariable = statement.type === 'VariableDeclaration'
  if (!isVariable && statement.type !== 'FunctionDeclaration' && statement.type !== 'ClassDeclaration') {
    namesUsed(statement, file.usedByRest)

    return
  }
  for (const node of isVariable ? (statement.declarations as AstNode[]) : [statement]) {
    const names = namesBound(node.id as AstNode | null)
    const serverExport = exported && names.length > 0 && names.every((name) => file.serverNames.has(name))
    if (exported && names.some(isComponentName)) file.isRoute = true
    if (serverExport || !exported) file.parts.push({ names, uses: usesOf(node), serverExport, runs: !isFunction(node), node })
    else for (const name of usesOf(node)) file.usedByRest.add(name)
  }
}

/** `function f() {}`, `const f = () => {}`. A pattern is none: `const { size = init(env) } = () => {}` runs its default. */
const isFunction = (node: AstNode): boolean =>
  node.type === 'FunctionDeclaration' ||
  ((node.id as AstNode | null)?.type === 'Identifier' && /^(?:Arrow)?FunctionExpression$/.test((node.init as AstNode | null)?.type ?? ''))

/** The server exports the rest of the file does not use, and the parts only they used. */
function whatGoes({ parts, usedByRest, serverSpecifiers }: RouteFile, usedBefore: ReadonlySet<string>): Set<AstNode> {
  const exported = [...usedBefore, ...serverSpecifiers.flatMap(({ local }) => local ?? []), ...parts.flatMap((part) => (part.serverExport ? part.names : []))]
  const forServer = reachable(parts, exported)
  // What the server exports don't lead to stays in the file. Where that runs, what it uses stays too.
  const used = new Set(usedByRest)
  for (const part of parts) if (part.runs && !forServer.has(part)) for (const name of part.uses) used.add(name)
  const stays = reachable(parts, used)
  const staysByName = new Set([...used, ...[...stays].flatMap((part) => part.names)])
  const gone = new Set<AstNode>()
  for (const { node, local } of serverSpecifiers) if (local === null || !staysByName.has(local)) gone.add(node)
  for (const part of forServer) if (!stays.has(part)) gone.add(part.node)

  return gone
}

/** The names a declaration's code uses, its own not counted. */
function usesOf(node: AstNode): Set<string> {
  if (node.type !== 'VariableDeclarator') {
    const uses = namesUsed({ ...node, id: null })
    uses.delete(nameOf(node.id))

    return uses
  }
  const uses = namesUsed(node.id)
  for (const name of namesBound(node.id as AstNode)) uses.delete(name)

  return namesUsed(node.init, uses)
}

/** The parts that code using `names` needs, directly or through other parts. */
function reachable(parts: Part[], names: Iterable<string>): Set<Part> {
  const byName = new Map<string, Part[]>()
  for (const part of parts) {
    for (const name of part.names) byName.set(name, [...(byName.get(name) ?? []), part])
  }
  const found = new Set<Part>()
  const queue = [...names]
  for (let name = queue.pop(); name !== undefined; name = queue.pop()) {
    for (const part of byName.get(name) ?? []) {
      if (found.has(part)) continue
      found.add(part)
      queue.push(...part.uses)
    }
  }

  return found
}

/** The text of `statement` that goes: all of it, or some items of its list. */
function rangesGone(code: string, statement: AstNode, gone: ReadonlySet<AstNode>): Range[] {
  const whole: Range[] = [{ start: statement.start, end: statement.end, statement: true }]
  if (gone.has(statement)) return whole
  const declaration = (statement.declaration ?? statement) as AstNode
  if (gone.has(declaration)) return whole
  if (declaration.type === 'VariableDeclaration') {
    const items = declaration.declarations as AstNode[]

    return items.every((item) => gone.has(item)) ? whole : listItemsGone(code, items, gone)
  }
  const specifiers = (statement.specifiers ?? []) as AstNode[]
  if (!specifiers.some((item) => gone.has(item))) return []
  // A type next to them is no reason to load the module.
  if (specifiers.every((item) => gone.has(item) || isType(item))) return whole
  // `import Default, { a, b } from`: the braces are a list of their own.
  const first = specifiers[0] as AstNode
  const braced = specifiers.filter((item) => item !== first || item.type !== 'ImportDefaultSpecifier')
  if (braced.length === specifiers.length) return listItemsGone(code, specifiers, gone)
  if (braced[0]?.type === 'ImportNamespaceSpecifier') return listItemsGone(code, specifiers, gone)
  const defaultGone: Range[] = gone.has(first) ? [{ start: first.start, end: afterComma(code, first.end) }] : []

  return [...defaultGone, ...listItemsGone(code, braced, gone)]
}

/** The items of a comma-separated list that go, each with the comma that belongs to it. */
function listItemsGone(code: string, items: AstNode[], gone: ReadonlySet<AstNode>): Range[] {
  let before: AstNode | undefined
  const ranges: Range[] = []
  for (const [i, item] of items.entries()) {
    if (!gone.has(item)) before = item
    else if (before) ranges.push({ start: (items[i - 1] as AstNode).end, end: item.end })
    else ranges.push({ start: item.start, end: afterComma(code, item.end) })
  }

  return ranges
}

/** The position after the comma that follows `position`, or `position` when none does. */
function afterComma(code: string, position: number): number {
  // One space or comment at a time: a single pattern for all of them could split a row of slashes in countless ways.
  const between = /\s+|\/\/.*|\/\*[\s\S]*?\*\//y
  let at = position
  between.lastIndex = at
  while (between.test(code)) at = between.lastIndex

  return code[at] === ',' ? at + 1 : position
}

/** Spaces for every character but the line breaks. */
const blank = (text: string): string => text.replace(/[^\n\r\u2028\u2029]/g, ' ')

/**
 * The Vite plugin: route files under `src/routes` lose their server exports in
 * the browser's module graph. It runs before every other transform, so it
 * reads the file as it was written.
 */
export function routeServerExportsPlugin(): Plugin {
  /** The routes folder, as configured and as the file system names it. */
  let folders: string[] = []

  return {
    name: 'pyreon-zero:route-server-exports',
    enforce: 'pre',
    configResolved(config) {
      // A test imports the whole file, whichever environment it runs in.
      if (config.plugins.some((plugin) => plugin.name.startsWith('vitest'))) return
      const folder = `${config.root}/src/routes`
      folders = [folder]
      try {
        folders.push(toPosixPath(realpathSync(folder)))
      } catch {
        // An app without a routes folder.
      }
    },
    transform: {
      order: 'pre',
      filter: { code: MAY_HAVE_SERVER_EXPORT },
      handler(code, id, options) {
        if (options?.ssr === true) return null
        const file = id.split('?')[0] as string
        if (!isRouteFile(file) || !folders.some((folder) => file.startsWith(`${folder}/`))) return null
        const out = withoutServerExports(code, file)

        return out === null ? null : { code: out, map: null }
      },
    },
  }
}
