/**
 * Route export splitting (#5085): the module that holds ONE export of a route
 * file and only what that export needs.
 *
 * Some route exports are read by the router SYNCHRONOUSLY, before the page's
 * lazy chunk can load: `validateSearch` runs while a URL is matched. A static
 * import of the route file would put the whole page module (its component, its
 * imports) into the entry chunk, because a module lives in exactly one chunk
 * and the lazy `import()` would no longer split anything. So the generated
 * routes module imports `<route file>?zero-route-export=validateSearch`, which
 * zero's plugin serves from {@link routeExportModule}. The page module itself
 * is untouched and stays in its own chunk.
 *
 * What the split module keeps — a fixed point over the top-level statements,
 * never a silent drop of something that could change the export:
 *
 * - the export, and every declaration of a name kept code references
 *   (transitively), with the import bindings those use;
 * - every top-level statement that references a kept binding — reads it or
 *   mutates it (`extendZodWithOpenApi(z)`, `allowed.push('relevance')`, an `if`
 *   around one) — and a declaration whose initializer runs code that does;
 * - a bare side-effect import of a stylesheet is dropped (it cannot change a
 *   value); any OTHER statement or side-effect import the analysis cannot
 *   connect to the export, it cannot prove irrelevant either (a global patched
 *   by `initSomething()`, `import 'zod-openapi/extend'`), so the split FAILS
 *   with a `[Pyreon]` error naming it: move the export to its own module and
 *   re-export it from the route (`export { validateSearch } from './search'`),
 *   which this follows without reading the page at all.
 *
 * Assumption, the same one tree-shaking makes: an import with bindings and a
 * declaration are there for their values, so a named import whose bindings
 * the export never uses is not evaluated for side effects.
 *
 * References are identifier references only: a property key (`{ page: … }`)
 * or a member name (`x.page`) does not keep a top-level `page`. The export's
 * code runs in this module AND in the page module (two evaluations), so module
 * state it closes over is not shared between the copies.
 */
import { parseSync } from 'oxc-parser'

/** The query that marks a split-export import in the generated routes module. */
export const ROUTE_EXPORT_QUERY = 'zero-route-export'

/** The exports that are split out of a route module (allow-list: nothing else is served). */
export const ROUTE_SPLIT_EXPORTS = ['validateSearch'] as const

export type RouteSplitExport = (typeof ROUTE_SPLIT_EXPORTS)[number]

/** The split export a module id asks for (`<file>?zero-route-export=<name>`), or `null`. */
export function parseRouteExportId(id: string): { file: string; name: RouteSplitExport } | null {
  const q = id.indexOf('?')
  if (q === -1) return null
  const name = new URLSearchParams(id.slice(q + 1)).get(ROUTE_EXPORT_QUERY)
  if (name === null || !(ROUTE_SPLIT_EXPORTS as readonly string[]).includes(name)) return null

  return { file: id.slice(0, q), name: name as RouteSplitExport }
}

interface Node {
  type: string
  start: number
  end: number
  [key: string]: unknown
}

/** A top-level statement that may end up in the split module. */
interface Unit {
  node: Node
  /** The code emitted when kept (a declaration without `export`). */
  text: string
  /** Top-level names it binds (empty for a bare statement). */
  declares: Set<string>
  /** Identifier references inside it. */
  mentions: Set<string>
  /** A bare statement: kept only through what it references, else a build error. */
  bare: boolean
  /** Evaluating it runs code that could mutate a binding it references. */
  runsCode: boolean
  kept: boolean
}

interface ImportBinding {
  local: string
  /** `default`, `*`, or the imported name. */
  imported: string
}

interface ImportStmt {
  source: string
  bindings: ImportBinding[]
}

/** What one pass over a route module's top-level statements found. */
interface Scan {
  exportName: RouteSplitExport
  slice: (n: { start: number; end: number }) => string
  units: Unit[]
  imports: ImportStmt[]
  /** Side-effect imports that are not stylesheets (cannot be proven irrelevant). */
  effectImports: string[]
  /** The statement that exports `exportName` (emitted as is), once found. */
  exportStmt: string | null
  /** Names that statement needs. */
  exportNeeds: Set<string>
  /** The export is a re-export from another module. */
  exportFrom: boolean
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/
const STYLESHEET = /\.(?:css|scss|sass|less|styl|stylus|pcss|postcss)(?:\?.*)?$/

/** Type-only TypeScript statements: erased, so never needed at runtime. */
const TYPE_ONLY = new Set(['TSInterfaceDeclaration', 'TSTypeAliasDeclaration', 'TSDeclareFunction', 'TSModuleDeclaration'])

const DECLARATION_TYPES = new Set(['VariableDeclaration', 'FunctionDeclaration', 'ClassDeclaration', 'TSEnumDeclaration'])

/** Initializers that bind a value without running code. */
const INERT_INIT = new Set(['ArrowFunctionExpression', 'FunctionExpression', 'Literal', 'TemplateLiteral'])

/**
 * `source` (a route file) cut down to `exportName` and what it depends on.
 * Throws a `[Pyreon]` error naming the file when `exportName` is not exported
 * in a splittable form, or when a statement or side-effect import cannot be
 * connected to it but could still affect it.
 */
export function routeExportModule(source: string, filename: string, exportName: RouteSplitExport): string {
  const lang = /\.[mc]?ts$/.test(filename) ? 'ts' : /\.[mc]?jsx?$/.test(filename) ? 'jsx' : 'tsx'
  const program = parseSync(filename, source, { sourceType: 'module', lang }).program as unknown as {
    body: Node[]
  }
  const scan: Scan = {
    exportName,
    slice: (n) => source.slice(n.start, n.end),
    units: [],
    imports: [],
    effectImports: [],
    exportStmt: null,
    exportNeeds: new Set(),
    exportFrom: false,
  }
  for (const stmt of program.body) scanStatement(scan, stmt)
  if (scan.exportStmt === null) {
    throw new Error(
      `[Pyreon] ${filename}: the route scan found an \`${exportName}\` export, but it is not a top-level ` +
        `\`export const|function ${exportName}\` or \`export { … as ${exportName} }\`, so it cannot be split ` +
        `out of the page chunk. Declare it in one of those forms.`,
    )
  }
  // `export { validateSearch } from './search-params'`: nothing of the page is
  // involved, so nothing of it is kept or checked.
  if (scan.exportFrom) return `${scan.exportStmt}\n`
  const needed = keepDependencies(scan)
  refuseUnprovable(scan, filename)

  const out = scan.imports.flatMap((imp) => importLines(imp, needed))
  // Source order: a statement runs after the declarations before it.
  for (const u of scan.units) if (u.kept) out.push(u.text)
  out.push(scan.exportStmt)

  return `${out.join('\n')}\n`
}

/** Record what one top-level statement contributes. */
function scanStatement(scan: Scan, stmt: Node): void {
  if (stmt.type === 'ImportDeclaration') return scanImport(scan, stmt)
  if (stmt.type === 'ExportNamedDeclaration') return scanNamedExport(scan, stmt)
  if (stmt.type === 'ExportDefaultDeclaration') return scanDefaultExport(scan, stmt)
  if (stmt.type === 'ExportAllDeclaration' || TYPE_ONLY.has(stmt.type)) return
  if (DECLARATION_TYPES.has(stmt.type)) {
    addUnit(scan, stmt, scan.slice(stmt), false)
    return
  }
  // A directive (`'use strict'`) is not a statement to keep or refuse.
  if (stmt.type === 'ExpressionStatement' && typeof stmt.directive === 'string') return
  addUnit(scan, stmt, scan.slice(stmt), true)
}

function addUnit(scan: Scan, node: Node, text: string, bare: boolean): Unit {
  const unit: Unit = {
    node,
    text,
    declares: bare ? new Set() : declaredNames(node),
    mentions: referencedNames(node),
    bare,
    runsCode: bare || runsCodeAtEvaluation(node),
    kept: false,
  }
  scan.units.push(unit)

  return unit
}

function scanImport(scan: Scan, stmt: Node): void {
  if (stmt.importKind === 'type') return
  const bindings: ImportBinding[] = []
  for (const spec of (stmt.specifiers as Node[]) ?? []) {
    if (spec.importKind === 'type') continue
    const imported =
      spec.type === 'ImportDefaultSpecifier'
        ? 'default'
        : spec.type === 'ImportNamespaceSpecifier'
          ? '*'
          : moduleExportName(spec.imported as Node)
    bindings.push({ local: (spec.local as { name: string }).name, imported })
  }
  if (bindings.length > 0) {
    scan.imports.push({ source: scan.slice(stmt.source as Node), bindings })
    return
  }
  // A bare side-effect import (`import './x'`); a stylesheet cannot change a
  // value. Type-only specifiers alone are erased with the types.
  const bare = ((stmt.specifiers as Node[] | undefined) ?? []).length === 0
  if (bare && !STYLESHEET.test(String((stmt.source as Node).value))) scan.effectImports.push(scan.slice(stmt))
}

function scanNamedExport(scan: Scan, stmt: Node): void {
  if (stmt.exportKind === 'type') return
  const decl = stmt.declaration as Node | null
  if (decl) {
    if (TYPE_ONLY.has(decl.type)) return
    const unit = addUnit(scan, decl, scan.slice(decl), false)
    if (unit.declares.has(scan.exportName)) {
      scan.exportStmt = `export { ${scan.exportName} }`
      scan.exportNeeds = new Set([scan.exportName])
      scan.exportFrom = false
    }

    return
  }
  const name = scan.exportName
  for (const spec of (stmt.specifiers as Node[]) ?? []) {
    if (spec.exportKind === 'type' || moduleExportName(spec.exported as Node) !== name) continue
    const local = moduleExportName(spec.local as Node)
    const clause = `export { ${local === name ? name : `${local} as ${name}`} }`
    // `export { x as validateSearch } from './schema'` re-exports only it.
    scan.exportStmt = stmt.source ? `${clause} from ${scan.slice(stmt.source as Node)}` : clause
    scan.exportNeeds = stmt.source ? new Set() : new Set([local])
    scan.exportFrom = Boolean(stmt.source)
  }
}

function scanDefaultExport(scan: Scan, stmt: Node): void {
  const decl = stmt.declaration as Node
  if ((decl.type === 'FunctionDeclaration' || decl.type === 'ClassDeclaration') && decl.id) {
    addUnit(scan, decl, scan.slice(decl), false)
    return
  }
  // `export default <expression>`: a value for the default export (the page),
  // kept only when evaluating it touches a kept binding.
  if (INERT_INIT.has(decl.type) || decl.type === 'Identifier') return
  const unit = addUnit(scan, decl, `;(${scan.slice(decl)})`, false)
  unit.runsCode = true
}

/**
 * The fixed point: keep what the export needs by name, and every statement
 * that references (reads or mutates) a kept top-level binding. Returns the
 * names kept code references.
 */
function keepDependencies(scan: Scan): Set<string> {
  const topLevel = new Set<string>()
  for (const u of scan.units) for (const n of u.declares) topLevel.add(n)
  for (const imp of scan.imports) for (const b of imp.bindings) topLevel.add(b.local)
  const needed = new Set(scan.exportNeeds)
  const touchesKept = (u: Unit): boolean => [...u.mentions].some((n) => topLevel.has(n) && needed.has(n))
  for (let changed = true; changed; ) {
    changed = false
    for (const u of scan.units) {
      if (u.kept) continue
      const byName = [...u.declares].some((n) => needed.has(n))
      if (!byName && !(u.runsCode && touchesKept(u))) continue
      u.kept = true
      changed = true
      for (const n of u.mentions) needed.add(n)
      for (const n of u.declares) needed.add(n)
    }
  }

  return needed
}

/** A bare statement or side-effect import nothing connects to the export: refuse, never drop. */
function refuseUnprovable(scan: Scan, filename: string): void {
  const unprovable = [
    ...scan.units.filter((u) => u.bare && !u.kept).map((u) => u.text),
    ...scan.effectImports,
  ]
  if (unprovable.length === 0) return
  const shown = unprovable.map((t) => `  ${t.length > 80 ? `${t.slice(0, 77)}...` : t}`).join('\n')
  throw new Error(
    `[Pyreon] ${filename}: \`${scan.exportName}\` is split out of the page chunk (the router needs it before the ` +
      `page loads), but these top-level statements run for their side effects and cannot be shown to be ` +
      `irrelevant to it:\n${shown}\nMove \`${scan.exportName}\` (and what it uses) to its own module and ` +
      `re-export it from the route: export { ${scan.exportName} } from './search-params'`,
  )
}

/** The import statement(s) for the bindings of one import that kept code references. */
function importLines(imp: ImportStmt, needed: ReadonlySet<string>): string[] {
  const kept = imp.bindings.filter((b) => needed.has(b.local))
  const def = kept.find((b) => b.imported === 'default')?.local
  const ns = kept.find((b) => b.imported === '*')?.local
  const named = kept
    .filter((b) => b.imported !== 'default' && b.imported !== '*')
    .map((b) => {
      const imported = IDENTIFIER.test(b.imported) ? b.imported : JSON.stringify(b.imported)
      return imported === b.local ? b.local : `${imported} as ${b.local}`
    })
  const head = def !== undefined ? [def] : []
  const out: string[] = []
  // A namespace binding cannot share a clause with named ones.
  if (ns !== undefined) out.push(`import ${[...head, `* as ${ns}`].join(', ')} from ${imp.source}`)
  const clause = [...(ns === undefined ? head : []), ...(named.length > 0 ? [`{ ${named.join(', ')} }`] : [])]
  if (clause.length > 0) out.push(`import ${clause.join(', ')} from ${imp.source}`)

  return out
}

/** `name` of an export/import specifier part (an identifier or a string literal). */
function moduleExportName(node: Node): string {
  return node.type === 'Literal' ? String(node.value) : (node.name as string)
}

/** The names a top-level declaration binds. */
function declaredNames(decl: Node): Set<string> {
  const names = new Set<string>()
  if (decl.type === 'VariableDeclaration') {
    for (const d of decl.declarations as Node[]) collectBindingNames(d.id as Node, names)
  } else if (decl.id) {
    names.add((decl.id as { name: string }).name)
  }

  return names
}

/** Binding identifiers of a pattern (`a`, `{ a, b: c }` → a, c; `[d, ...e]`; `f = 1`). */
function collectBindingNames(pattern: Node, out: Set<string>): void {
  switch (pattern.type) {
    case 'Identifier':
      out.add(pattern.name as string)
      break
    case 'ObjectPattern':
      for (const p of pattern.properties as Node[]) {
        collectBindingNames((p.type === 'RestElement' ? p.argument : p.value) as Node, out)
      }
      break
    case 'ArrayPattern':
      for (const e of pattern.elements as Array<Node | null>) if (e) collectBindingNames(e, out)
      break
    case 'RestElement':
      collectBindingNames(pattern.argument as Node, out)
      break
    case 'AssignmentPattern':
      collectBindingNames(pattern.left as Node, out)
      break
    default:
      break
  }
}

/** Whether evaluating a declaration runs code (an initializer that is not a function or literal). */
function runsCodeAtEvaluation(decl: Node): boolean {
  if (decl.type === 'FunctionDeclaration' || decl.type === 'TSEnumDeclaration') return false
  if (decl.type === 'ClassDeclaration') return true
  if (decl.type !== 'VariableDeclaration') return true

  return (decl.declarations as Node[]).some((d) => d.init !== null && d.init !== undefined && !INERT_INIT.has((d.init as Node).type))
}

/** Child keys that hold a name, not a reference, when not computed. */
function isNameSlot(parent: Record<string, unknown>, key: string): boolean {
  if (parent.computed === true) return false
  switch (parent.type) {
    case 'MemberExpression':
      return key === 'property'
    case 'Property':
      // `{ page }` (shorthand): the value is the reference; skip only the key.
      return key === 'key'
    case 'MethodDefinition':
    case 'PropertyDefinition':
    case 'AccessorProperty':
    case 'TSPropertySignature':
      return key === 'key'
    case 'LabeledStatement':
    case 'BreakStatement':
    case 'ContinueStatement':
      return key === 'label'
    default:
      return false
  }
}

/** Every identifier REFERENCE inside `node` (not property keys or member names). */
function referencedNames(node: Node): Set<string> {
  const out = new Set<string>()
  const stack: unknown[] = [node]
  while (stack.length > 0) {
    const n = stack.pop()
    if (Array.isArray(n)) {
      for (const x of n) stack.push(x)
      continue
    }
    if (n === null || typeof n !== 'object') continue
    const o = n as Record<string, unknown>
    if ((o.type === 'Identifier' || o.type === 'JSXIdentifier') && typeof o.name === 'string') out.add(o.name)
    for (const key in o) {
      if (key === 'type' || key === 'start' || key === 'end' || key === 'loc' || key === 'range') continue
      if (isNameSlot(o, key)) continue
      const v = o[key]
      if (v !== null && typeof v === 'object') stack.push(v)
    }
  }

  return out
}
