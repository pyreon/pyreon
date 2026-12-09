/**
 * Route export splitting (#5085): the module that holds ONE export of a route
 * file (`validateSearch`) without the page.
 *
 * The router calls `validateSearch` while a URL is matched, before the page's
 * lazy chunk can load, so the generated routes module imports it statically:
 * `<route file>?zero-route-export=validateSearch`, served by zero's plugin
 * from {@link routeExportModule}. A static import of the route file itself
 * would put the whole page module in the entry chunk (a module lives in one
 * chunk). The page module is untouched and stays in its own chunk.
 *
 * How the split copy is cut — from the WHOLE module DOWN, so an analysis
 * mistake can only keep bytes, never change what the validator computes:
 *
 * 1. Fast path: `export { validateSearch } from './search-params'` (or
 *    `export { x as validateSearch } from …`) is the whole split module; the
 *    page is not read. This is the recommended shape.
 * 2. Removed up front: the page's exports — the default export and every
 *    route export the file-system router reads (`loader`, `action`, `meta`, …,
 *    `route-export-names.ts`) — types, `export *` / other re-exports, and
 *    side-effect imports of assets (stylesheets, images, fonts, media, and
 *    any `?url` / `?raw` / `?inline` / `?worker` import): they belong to the
 *    page chunk and cannot change a value the validator reads.
 * 3. Then, to a fixed point, a top-level declaration or import binding is
 *    removed only when nothing left references it (scope-aware: a parameter,
 *    a local, a property key, a member name or a JSX attribute name is not a
 *    reference) AND evaluating it provably runs no code: a function, a
 *    literal, an object/array/JSX of such, a class without decorators, static
 *    blocks or computed keys. Anything else — an expression statement, an
 *    `if`, a call, `new`, a tagged template, `await`, a member read, a value
 *    `namespace`, a side-effect import of code — is KEPT, with everything it
 *    references.
 *
 * Consequences, stated where users read them (zero.md): a kept impure
 * top-level statement runs in BOTH copies (the split module and the page
 * module), so keep route modules free of top-level side effects or put the
 * validator in its own module; a kept top-level `await` makes the entry wait
 * (a build warning names it); a page export removed in step 2 whose
 * initializer runs code that references a binding the validator keeps is a
 * build error (its effect on the validator would be lost), and so is
 * `export default definePage({ validateSearch, … })` touching one; the
 * validator itself must be the NAMED export. Finally a safety net: every
 * top-level name of the route module that the emitted code references must
 * be declared in it, else the build fails naming it.
 */
/* oxlint-disable complexity, max-lines-per-function -- an ESTree walker: one switch over node types per concern (statement kinds, purity, scopes), which splitting would scatter rather than simplify */
import { parseSync } from 'oxc-parser'
import { ROUTE_EXPORT_NAMES } from './route-export-names'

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

interface ImportBinding {
  local: string
  /** `default`, `*`, or the imported name. */
  imported: string
}

/** One top-level statement of the route module. */
interface Unit {
  node: Node
  /** Emitted text (a declaration without `export`). `null` for an import (rebuilt from its used bindings). */
  text: string | null
  /** Top-level names it binds. */
  declares: Set<string>
  /** Free identifier references inside it (scope-aware). */
  refs: Set<string>
  /** Evaluating it may run code. */
  impure: boolean
  /** A page export (removed unless kept code references a name it declares). */
  pageExport: boolean
  /** May be removed when nothing references what it declares. */
  removable: boolean
  kept: boolean
  /** For an import with bindings. */
  importFrom?: string
  bindings?: ImportBinding[]
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/

/** Side-effect imports that belong to the page chunk and cannot change a value. */
const ASSET_IMPORT =
  /\.(?:css|scss|sass|less|styl|stylus|pcss|postcss|png|jpe?g|gif|svg|webp|avif|ico|bmp|woff2?|ttf|otf|eot|mp4|webm|ogg|mp3|wav|flac|aac)(?:\?.*)?$|[?&](?:url|raw|inline|worker|sharedworker)(?:&|=|$)/

/** Type-only TypeScript statements: erased, never needed at runtime. */
const TYPE_ONLY = new Set(['TSInterfaceDeclaration', 'TSTypeAliasDeclaration', 'TSDeclareFunction'])
const PAGE_EXPORTS: ReadonlySet<string> = new Set(ROUTE_EXPORT_NAMES.filter((n) => n !== 'validateSearch'))

/** Options for {@link routeExportModule}. */
export interface RouteExportModuleOptions {
  /** Receives build warnings (a kept top-level `await`). */
  warn?: (message: string) => void
}

/**
 * `source` (a route file) cut down to `exportName` and what it may depend on.
 * Throws a `[Pyreon]` error naming the file when `exportName` is not a named
 * export, when a removed page export would have affected it, or when the cut
 * module references a top-level name it no longer declares.
 */
export function routeExportModule(
  source: string,
  filename: string,
  exportName: RouteSplitExport,
  options: RouteExportModuleOptions = {},
): string {
  const lang = /\.[mc]?ts$/.test(filename) ? 'ts' : /\.[mc]?jsx?$/.test(filename) ? 'jsx' : 'tsx'
  const body = (parseSync(filename, source, { sourceType: 'module', lang }).program as unknown as { body: Node[] }).body
  const slice = (n: { start: number; end: number }): string => source.slice(n.start, n.end)

  const reexport = findReexport(body, exportName, slice)
  if (reexport !== null) return `${reexport}\n`

  let exportLocal: string | null = null
  const units: Unit[] = []
  for (const stmt of body) {
    const local = classify(stmt, units, exportName, slice)
    if (local !== null) exportLocal = local
  }
  if (exportLocal === null) {
    throw new Error(
      `[Pyreon] ${filename}: the route scan found an \`${exportName}\` export, but it is not a top-level ` +
        `\`export const|function ${exportName}\` or \`export { … as ${exportName} }\`, so it cannot be split ` +
        `out of the page chunk. Declare it in one of those forms, or in its own module re-exported from the ` +
        `route: export { ${exportName} } from './search-params'`,
    )
  }

  removeUnreferenced(units, exportLocal)
  refuseLostEffects(units, filename, exportName, slice)
  warnTopLevelAwait(units, filename, slice, options.warn)
  assertSelfContained(units, filename, exportName)

  const out: string[] = []
  for (const u of units) {
    if (!u.kept) continue
    if (u.bindings !== undefined) out.push(...importLines(u))
    else if (u.text !== null) out.push(u.text)
  }
  out.push(exportLocal === exportName ? `export { ${exportName} }` : `export { ${exportLocal} as ${exportName} }`)

  return `${out.join('\n')}\n`
}

/** `export { x as validateSearch } from './m'` → that statement, alone; else `null`. */
function findReexport(body: Node[], name: string, slice: (n: Node) => string): string | null {
  for (const stmt of body) {
    if (stmt.type !== 'ExportNamedDeclaration' || !stmt.source || stmt.exportKind === 'type') continue
    for (const spec of (stmt.specifiers as Node[]) ?? []) {
      if (spec.exportKind === 'type' || moduleExportName(spec.exported as Node) !== name) continue
      const local = moduleExportName(spec.local as Node)

      return `export { ${local === name ? name : `${local} as ${name}`} } from ${slice(stmt.source as Node)}`
    }
  }

  return null
}

function unit(node: Node, text: string | null, extra: Partial<Unit> = {}): Unit {
  return {
    node,
    text,
    declares: new Set(),
    refs: freeReferences(node),
    impure: true,
    pageExport: false,
    removable: false,
    kept: true,
    ...extra,
  }
}

/** Add the units of one top-level statement; returns the local exported as `exportName`, if it is here. */
function classify(stmt: Node, units: Unit[], exportName: string, slice: (n: Node) => string): string | null {
  switch (stmt.type) {
    case 'ImportDeclaration': {
      if (stmt.importKind === 'type') return null
      const specs = ((stmt.specifiers as Node[] | undefined) ?? []).filter((s) => s.importKind !== 'type')
      const from = slice(stmt.source as Node)
      if (specs.length === 0) {
        // A type-only clause is erased; a bare asset import belongs to the page.
        const bare = ((stmt.specifiers as Node[] | undefined) ?? []).length === 0
        if (bare && !ASSET_IMPORT.test(String((stmt.source as Node).value))) units.push(unit(stmt, slice(stmt)))
        return null
      }
      const bindings = specs.map((spec) => ({
        local: (spec.local as { name: string }).name,
        imported:
          spec.type === 'ImportDefaultSpecifier'
            ? 'default'
            : spec.type === 'ImportNamespaceSpecifier'
              ? '*'
              : moduleExportName(spec.imported as Node),
      }))
      units.push(
        unit(stmt, null, {
          declares: new Set(bindings.map((b) => b.local)),
          refs: new Set(),
          impure: false,
          removable: true,
          importFrom: from,
          bindings,
        }),
      )

      return null
    }
    case 'ExportNamedDeclaration': {
      if (stmt.exportKind === 'type' || stmt.source) return null
      const decl = stmt.declaration as Node | null
      if (decl) {
        if (isTypeOnly(decl)) return null
        const declares = declaredNames(decl)
        const isExport = declares.has(exportName)
        const isPage = !isExport && [...declares].some((n) => PAGE_EXPORTS.has(n))
        units.push(declarationUnit(decl, slice(decl), declares, isPage, isExport))

        return isExport ? exportName : null
      }
      for (const spec of (stmt.specifiers as Node[]) ?? []) {
        if (spec.exportKind !== 'type' && moduleExportName(spec.exported as Node) === exportName) {
          return moduleExportName(spec.local as Node)
        }
      }

      return null
    }
    case 'ExportDefaultDeclaration': {
      const decl = stmt.declaration as Node
      if (decl.type === 'FunctionDeclaration' || decl.type === 'ClassDeclaration') {
        // The page component: removed unless the validator references it by name.
        units.push(declarationUnit(decl, decl.id ? slice(decl) : null, declaredNames(decl), true, false))
        return null
      }
      // An expression: never copied (it is the page). It is a build error only
      // if evaluating it runs code that touches what the validator keeps.
      if (!isPure(decl)) units.push(unit(decl, null, { pageExport: true, removable: true }))

      return null
    }
    case 'ExportAllDeclaration':
      return null
    default:
      break
  }
  if (isTypeOnly(stmt)) return null
  if (stmt.type === 'ExpressionStatement' && typeof stmt.directive === 'string') return null
  if (isDeclaration(stmt)) {
    units.push(declarationUnit(stmt, slice(stmt), declaredNames(stmt), false, false))
    return null
  }
  // Any other statement runs for its own sake: always kept.
  units.push(unit(stmt, slice(stmt)))

  return null
}

function isTypeOnly(node: Node): boolean {
  if (TYPE_ONLY.has(node.type) || node.declare === true) return true
  // `namespace X { type … }` only: a value namespace runs code and is kept.
  return node.type === 'TSModuleDeclaration' && node.kind === 'global'
}

function isDeclaration(node: Node): boolean {
  return (
    node.type === 'VariableDeclaration' ||
    node.type === 'FunctionDeclaration' ||
    node.type === 'ClassDeclaration' ||
    node.type === 'TSEnumDeclaration' ||
    node.type === 'TSModuleDeclaration' ||
    node.type === 'TSImportEqualsDeclaration'
  )
}

function declarationUnit(decl: Node, text: string | null, declares: Set<string>, pageExport: boolean, isExport: boolean): Unit {
  const impure = !isPureDeclaration(decl)

  return unit(decl, text, {
    declares,
    impure,
    pageExport,
    // The export itself is the root; a page export goes unless referenced; any
    // other declaration only when evaluating it runs no code.
    removable: !isExport && (pageExport || !impure),
  })
}

/**
 * The fixed point: remove a removable unit (or import binding) when nothing
 * kept references what it declares. Self-references do not count.
 */
function removeUnreferenced(units: Unit[], exportLocal: string): void {
  for (let changed = true; changed; ) {
    changed = false
    const referencedBy = (name: string, except: Unit): boolean =>
      name === exportLocal || units.some((u) => u.kept && u !== except && u.refs.has(name))
    for (const u of units) {
      if (!u.kept || !u.removable) continue
      if (u.bindings !== undefined) {
        const used = u.bindings.filter((b) => referencedBy(b.local, u))
        if (used.length !== u.bindings.length) {
          u.bindings = used
          changed = true
        }
        if (used.length === 0) u.kept = false
        continue
      }
      if (![...u.declares].some((n) => referencedBy(n, u))) {
        u.kept = false
        changed = true
      }
    }
  }
}

/** A removed page export whose evaluation runs code touching a kept binding: its effect would be lost. */
function refuseLostEffects(units: Unit[], filename: string, exportName: string, slice: (n: Node) => string): void {
  const kept = new Set<string>()
  for (const u of units) if (u.kept) for (const n of keptNames(u)) kept.add(n)
  for (const u of units) {
    if (u.kept || !u.pageExport || !u.impure) continue
    const touched = [...u.refs].filter((n) => kept.has(n))
    if (touched.length === 0) continue
    const text = slice(u.node)
    throw new Error(
      `[Pyreon] ${filename}: \`${exportName}\` is split out of the page chunk (the router needs it before the page ` +
        `loads), and the page export \`${text.length > 70 ? `${text.slice(0, 67)}...` : text}\` runs code that uses ` +
        `${touched.map((n) => `\`${n}\``).join(', ')}, which \`${exportName}\` also uses — the split copy cannot ` +
        `run it without the page. Export \`${exportName}\` by name from its own module and re-export it from the ` +
        `route: export { ${exportName} } from './search-params'`,
    )
  }
}

/** A kept top-level `await` makes every importer of the split module — the entry — wait for it. */
function warnTopLevelAwait(units: Unit[], filename: string, slice: (n: Node) => string, warn?: (m: string) => void): void {
  if (!warn) return
  for (const u of units) {
    if (!u.kept || !hasTopLevelAwait(u.node)) continue
    const text = slice(u.node)
    warn(
      `[Pyreon] ${filename}: the split \`validateSearch\` module keeps a top-level await ` +
        `(\`${text.length > 60 ? `${text.slice(0, 57)}...` : text}\`), so the app entry waits for it before the ` +
        `first route matches. Move the validator to its own module without top-level await.`,
    )
  }
}

/** The safety net: a top-level name of the route module referenced by the cut module must be declared in it. */
function assertSelfContained(units: Unit[], filename: string, exportName: string): void {
  const topLevel = new Set<string>()
  const declared = new Set<string>()
  for (const u of units) {
    for (const n of u.declares) topLevel.add(n)
    if (u.kept) for (const n of keptNames(u)) declared.add(n)
  }
  for (const u of units) {
    if (!u.kept) continue
    for (const n of u.refs) {
      if (topLevel.has(n) && !declared.has(n)) {
        throw new Error(
          `[Pyreon] ${filename}: the split \`${exportName}\` module references \`${n}\`, which the cut removed. ` +
            `This is a zero bug — please report it — and meanwhile move \`${exportName}\` to its own module and ` +
            `re-export it from the route: export { ${exportName} } from './search-params'`,
        )
      }
    }
  }
}

/** The names a kept unit still declares (an import: only its kept bindings). */
function keptNames(u: Unit): Iterable<string> {
  return u.bindings !== undefined ? u.bindings.map((b) => b.local) : u.declares
}

/** The import statement(s) for the kept bindings of one import. */
function importLines(u: Unit): string[] {
  const kept = u.bindings ?? []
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
  if (ns !== undefined) out.push(`import ${[...head, `* as ${ns}`].join(', ')} from ${u.importFrom}`)
  const clause = [...(ns === undefined ? head : []), ...(named.length > 0 ? [`{ ${named.join(', ')} }`] : [])]
  if (clause.length > 0) out.push(`import ${clause.join(', ')} from ${u.importFrom}`)

  return out
}

/** `name` of an export/import specifier part (an identifier or a string literal). */
function moduleExportName(node: Node): string {
  return node.type === 'Literal' ? String(node.value) : (node.name as string)
}

// ─── Purity ──────────────────────────────────────────────────────────────────

const TS_WRAPPERS = new Set([
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
  'TSTypeAssertion',
  'TSInstantiationExpression',
  'ParenthesizedExpression',
])

/** Evaluating `decl` provably runs no code. */
function isPureDeclaration(decl: Node): boolean {
  switch (decl.type) {
    case 'FunctionDeclaration':
      return true
    case 'ClassDeclaration':
      return isPureClass(decl)
    case 'VariableDeclaration':
      return (decl.declarations as Node[]).every((d) => {
        if (d.id && (d.id as Node).type !== 'Identifier') return false // destructuring reads properties
        return d.init === null || d.init === undefined || isPure(d.init as Node)
      })
    case 'TSEnumDeclaration':
      return ((((decl.body as Node | undefined)?.members ?? decl.members) as Node[] | undefined) ?? []).every(
        (m) => m.initializer === null || m.initializer === undefined || isPure(m.initializer as Node),
      )
    default:
      return false // a value namespace body, `import x = require()`
  }
}

/** Evaluating `node` provably runs no code (no call, `new`, tag, `await`, getter, iterator, assignment). */
function isPure(node: Node): boolean {
  if (TS_WRAPPERS.has(node.type)) return isPure(node.expression as Node)
  switch (node.type) {
    case 'Literal':
    case 'Identifier':
    case 'ThisExpression':
    case 'ArrowFunctionExpression':
    case 'FunctionExpression':
      return true
    case 'TemplateLiteral':
      return (node.expressions as Node[]).every(isPure)
    case 'ClassExpression':
      return isPureClass(node)
    case 'ArrayExpression':
      return (node.elements as Array<Node | null>).every((e) => e === null || (e.type !== 'SpreadElement' && isPure(e)))
    case 'ObjectExpression':
      return (node.properties as Node[]).every(
        (p) =>
          p.type === 'Property' &&
          (!p.computed || isPure(p.key as Node)) &&
          (p.kind !== 'init' || p.method === true || isPure(p.value as Node)),
      )
    case 'UnaryExpression':
      return node.operator !== 'delete' && isPure(node.argument as Node)
    case 'BinaryExpression':
    case 'LogicalExpression':
      return isPure(node.left as Node) && isPure(node.right as Node)
    case 'ConditionalExpression':
      return isPure(node.test as Node) && isPure(node.consequent as Node) && isPure(node.alternate as Node)
    case 'SequenceExpression':
      return (node.expressions as Node[]).every(isPure)
    case 'JSXElement':
    case 'JSXFragment':
      // Lowered to element-creation calls, which run no user code; attribute
      // values and children must themselves be pure.
      return isPureJsx(node)
    default:
      return false
  }
}

function isPureJsx(node: Node): boolean {
  const opening = node.openingElement as Node | undefined
  for (const attr of (opening?.attributes as Node[] | undefined) ?? []) {
    if (attr.type !== 'JSXAttribute') return false
    const v = attr.value as Node | null
    if (v && v.type === 'JSXExpressionContainer' && !isPureJsxChild(v)) return false
    if (v && (v.type === 'JSXElement' || v.type === 'JSXFragment') && !isPureJsx(v)) return false
  }

  return ((node.children as Node[] | undefined) ?? []).every(isPureJsxChild)
}

function isPureJsxChild(child: Node): boolean {
  if (child.type === 'JSXText') return true
  if (child.type === 'JSXElement' || child.type === 'JSXFragment') return isPureJsx(child)
  if (child.type === 'JSXExpressionContainer') {
    const e = child.expression as Node
    return e.type === 'JSXEmptyExpression' || isPure(e)
  }

  return false
}

function isPureClass(node: Node): boolean {
  if (((node.decorators as Node[] | undefined) ?? []).length > 0) return false
  if (node.superClass && !isPure(node.superClass as Node)) return false
  for (const m of ((node.body as Node).body as Node[]) ?? []) {
    if (m.type === 'StaticBlock') return false
    if (((m.decorators as Node[] | undefined) ?? []).length > 0 || m.computed === true) return false
    if (m.static === true && m.value && m.type !== 'MethodDefinition' && !isPure(m.value as Node)) return false
  }

  return true
}

function hasTopLevelAwait(node: Node): boolean {
  let found = false
  const visit = (n: unknown): void => {
    if (found || n === null || typeof n !== 'object') return
    if (Array.isArray(n)) {
      for (const x of n) visit(x)
      return
    }
    const o = n as Node
    if (o.type === 'AwaitExpression' || (o.type === 'ForOfStatement' && o.await === true)) {
      found = true
      return
    }
    if (o.type === 'FunctionDeclaration' || o.type === 'FunctionExpression' || o.type === 'ArrowFunctionExpression') return
    for (const k in o) if (k !== 'type' && k !== 'start' && k !== 'end') visit(o[k])
  }
  visit(node)

  return found
}

// ─── Scope-aware references ──────────────────────────────────────────────────

/** The names a top-level declaration binds. */
function declaredNames(decl: Node): Set<string> {
  const names = new Set<string>()
  if (decl.type === 'VariableDeclaration') {
    for (const d of decl.declarations as Node[]) collectBindingNames(d.id as Node, names)
  } else if (decl.id && (decl.id as Node).type === 'Identifier') {
    names.add((decl.id as { name: string }).name)
  }

  return names
}

/** Binding identifiers of a pattern (`a`, `{ a, b: c }`, `[d, ...e]`, `f = 1`, a TS parameter property). */
function collectBindingNames(pattern: Node | null | undefined, out: Set<string>): void {
  if (!pattern) return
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
      for (const e of pattern.elements as Array<Node | null>) collectBindingNames(e, out)
      break
    case 'RestElement':
      collectBindingNames(pattern.argument as Node, out)
      break
    case 'AssignmentPattern':
      collectBindingNames(pattern.left as Node, out)
      break
    case 'TSParameterProperty':
      collectBindingNames(pattern.parameter as Node, out)
      break
    default:
      break
  }
}

type Scope = { names: Set<string>; parent: Scope | null }

const resolves = (scope: Scope | null, name: string): boolean => {
  for (let s = scope; s !== null; s = s.parent) if (s.names.has(name)) return true
  return false
}

const isFunction = (n: Node): boolean =>
  n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression'

/** `var` names anywhere in a function body (not in nested functions). */
function collectVarNames(n: unknown, out: Set<string>): void {
  if (n === null || typeof n !== 'object') return
  if (Array.isArray(n)) {
    for (const x of n) collectVarNames(x, out)
    return
  }
  const o = n as Node
  if (isFunction(o) || o.type === 'ClassDeclaration' || o.type === 'ClassExpression') return
  if (o.type === 'VariableDeclaration' && o.kind === 'var') {
    for (const d of o.declarations as Node[]) collectBindingNames(d.id as Node, out)
  }
  for (const k in o) {
    if (k === 'type' || k === 'start' || k === 'end') continue
    const v = o[k]
    if (v !== null && typeof v === 'object' && (Array.isArray(v) || typeof (v as Node).type === 'string')) {
      collectVarNames(v, out)
    }
  }
}

/** Names declared directly in a statement list with block scope (let/const/class/function). */
function lexicalNames(statements: Node[], out: Set<string>): void {
  for (const s of statements) {
    if (s.type === 'VariableDeclaration' && s.kind !== 'var') {
      for (const d of s.declarations as Node[]) collectBindingNames(d.id as Node, out)
    } else if ((s.type === 'ClassDeclaration' || s.type === 'FunctionDeclaration') && s.id) {
      out.add((s.id as { name: string }).name)
    }
  }
}

/** Keys that never hold runtime references. */
const TYPE_KEYS = new Set(['typeAnnotation', 'returnType', 'typeParameters', 'typeArguments', 'superTypeArguments', 'implements'])

/**
 * Identifiers `node` references that it does not bind itself: a top-level
 * statement's references to module bindings and globals. Not references: a
 * binding (declaration id, parameter, catch parameter, import), a property
 * key or member name (unless computed), a label, a JSX attribute name, an
 * intrinsic JSX tag, and anything in a type position.
 */
function freeReferences(node: Node): Set<string> {
  const out = new Set<string>()
  const ref = (name: string, scope: Scope | null): void => {
    if (!resolves(scope, name)) out.add(name)
  }

  const pattern = (p: Node | null | undefined, scope: Scope | null, asReference: boolean): void => {
    if (!p) return
    switch (p.type) {
      case 'Identifier':
        if (asReference) ref(p.name as string, scope)
        return
      case 'ObjectPattern':
        for (const prop of p.properties as Node[]) {
          if (prop.type === 'RestElement') pattern(prop.argument as Node, scope, asReference)
          else {
            if (prop.computed) visit(prop.key as Node, scope)
            pattern(prop.value as Node, scope, asReference)
          }
        }

        return
      case 'ArrayPattern':
        for (const e of p.elements as Array<Node | null>) pattern(e, scope, asReference)
        return
      case 'RestElement':
        pattern(p.argument as Node, scope, asReference)
        return
      case 'AssignmentPattern':
        pattern(p.left as Node, scope, asReference)
        visit(p.right as Node, scope)
        return
      case 'TSParameterProperty':
        pattern(p.parameter as Node, scope, asReference)
        return
      default:
        // A member expression as an assignment target, a TS wrapper.
        visit(p, scope)
    }
  }

  const fn = (f: Node, outer: Scope | null): void => {
    const names = new Set<string>()
    if (f.type === 'FunctionExpression' && f.id) names.add((f.id as { name: string }).name)
    for (const p of f.params as Node[]) collectBindingNames(p, names)
    const fbody = f.body as Node | null
    if (fbody && fbody.type === 'BlockStatement') {
      collectVarNames(fbody.body, names)
      lexicalNames(fbody.body as Node[], names)
    }
    names.add('arguments')
    const scope: Scope = { names, parent: outer }
    for (const p of f.params as Node[]) pattern(p, scope, false)
    if (!fbody) return
    if (fbody.type === 'BlockStatement') for (const s of fbody.body as Node[]) visit(s, scope)
    else visit(fbody, scope)
  }

  const cls = (c: Node, outer: Scope | null): void => {
    for (const d of (c.decorators as Node[] | undefined) ?? []) visit(d, outer)
    if (c.superClass) visit(c.superClass as Node, outer)
    const names = new Set<string>()
    if (c.id) names.add((c.id as { name: string }).name)
    const scope: Scope = { names, parent: outer }
    for (const m of ((c.body as Node).body as Node[]) ?? []) {
      for (const d of (m.decorators as Node[] | undefined) ?? []) visit(d, scope)
      if (m.computed) visit(m.key as Node, scope)
      if (m.type === 'StaticBlock') {
        const inner: Scope = { names: new Set(), parent: scope }
        lexicalNames(m.body as Node[], inner.names)
        collectVarNames(m.body, inner.names)
        for (const s of m.body as Node[]) visit(s, inner)
      } else if (m.value) {
        visit(m.value as Node, scope)
      }
    }
  }

  const block = (statements: Node[], outer: Scope | null): void => {
    const names = new Set<string>()
    lexicalNames(statements, names)
    const scope: Scope = names.size > 0 ? { names, parent: outer } : (outer as Scope)
    for (const s of statements) visit(s, names.size > 0 ? scope : outer)
  }

  function visit(n: Node | null | undefined, scope: Scope | null): void {
    if (!n || typeof n !== 'object') return
    if (TS_WRAPPERS.has(n.type) && n.type !== 'ParenthesizedExpression') {
      visit(n.expression as Node, scope)
      return
    }
    switch (n.type) {
      case 'Identifier':
        ref(n.name as string, scope)
        return
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        fn(n, scope)
        return
      case 'ClassDeclaration':
      case 'ClassExpression':
        cls(n, scope)
        return
      case 'BlockStatement':
      case 'StaticBlock':
        block(n.body as Node[], scope)
        return
      case 'Program':
        block(n.body as Node[], scope)
        return
      case 'VariableDeclaration':
        for (const d of n.declarations as Node[]) {
          pattern(d.id as Node, scope, false)
          visit(d.init as Node, scope)
        }

        return
      case 'ForStatement':
      case 'ForInStatement':
      case 'ForOfStatement': {
        const head = (n.init ?? n.left) as Node | null
        const names = new Set<string>()
        if (head && head.type === 'VariableDeclaration' && head.kind !== 'var') {
          for (const d of head.declarations as Node[]) collectBindingNames(d.id as Node, names)
        }
        const inner: Scope = { names, parent: scope }
        if (n.type === 'ForStatement') {
          visit(head, inner)
          visit(n.test as Node, inner)
          visit(n.update as Node, inner)
        } else {
          if (head && head.type === 'VariableDeclaration') visit(head, inner)
          else pattern(head, inner, true)
          visit(n.right as Node, inner)
        }
        visit(n.body as Node, inner)

        return
      }
      case 'CatchClause': {
        const names = new Set<string>()
        collectBindingNames(n.param as Node, names)
        const inner: Scope = { names, parent: scope }
        pattern(n.param as Node, inner, false)
        visit(n.body as Node, inner)

        return
      }
      case 'SwitchStatement': {
        visit(n.discriminant as Node, scope)
        const all = (n.cases as Node[]).flatMap((c) => c.consequent as Node[])
        const names = new Set<string>()
        lexicalNames(all, names)
        const inner: Scope = { names, parent: scope }
        for (const c of n.cases as Node[]) {
          visit(c.test as Node, inner)
          for (const s of c.consequent as Node[]) visit(s, inner)
        }

        return
      }
      case 'AssignmentExpression':
        pattern(n.left as Node, scope, true)
        visit(n.right as Node, scope)
        return
      case 'MemberExpression':
        visit(n.object as Node, scope)
        if (n.computed) visit(n.property as Node, scope)
        return
      case 'Property':
      case 'MethodDefinition':
      case 'PropertyDefinition':
      case 'AccessorProperty':
        if (n.computed) visit(n.key as Node, scope)
        visit(n.value as Node, scope)
        return
      case 'LabeledStatement':
        visit(n.body as Node, scope)
        return
      case 'MetaProperty':
        return
      case 'BreakStatement':
      case 'ContinueStatement':
        return
      case 'JSXAttribute':
        visit(n.value as Node, scope)
        return
      case 'JSXOpeningElement':
        jsxName(n.name as Node, scope)
        for (const a of n.attributes as Node[]) visit(a, scope)
        return
      case 'JSXClosingElement':
        return
      case 'TSEnumDeclaration':
        for (const m of (((n.body as Node | undefined)?.members ?? n.members) as Node[] | undefined) ?? []) {
          visit(m.initializer as Node, scope)
        }

        return
      case 'TSModuleDeclaration': {
        const mbody = n.body as Node | null
        if (mbody && mbody.type === 'TSModuleBlock') block(mbody.body as Node[], scope)
        else visit(mbody, scope)

        return
      }
      case 'TSImportEqualsDeclaration': {
        const r = n.moduleReference as Node
        if (r.type !== 'TSExternalModuleReference') {
          let left: Node = r
          while (left.type === 'TSQualifiedName') left = left.left as Node
          if (left.type === 'Identifier') ref(left.name as string, scope)
        }

        return
      }
      case 'TSExportAssignment':
        visit(n.expression as Node, scope)
        return
      default:
        if (n.type.startsWith('TS')) return
    }
    for (const k in n) {
      if (k === 'type' || k === 'start' || k === 'end' || TYPE_KEYS.has(k)) continue
      const v = n[k]
      if (Array.isArray(v)) {
        for (const x of v) if (x && typeof x === 'object' && typeof (x as Node).type === 'string') visit(x as Node, scope)
      } else if (v && typeof v === 'object' && typeof (v as Node).type === 'string') {
        visit(v as Node, scope)
      }
    }
  }

  const jsxName = (name: Node, scope: Scope | null): void => {
    if (name.type === 'JSXIdentifier') {
      // `<div>` is an intrinsic element; `<Chart>` (or `<this>`) a reference.
      const id = name.name as string
      if (/^[A-Z_$]/.test(id)) ref(id, scope)
    } else if (name.type === 'JSXMemberExpression') {
      let obj = name.object as Node
      while (obj.type === 'JSXMemberExpression') obj = obj.object as Node
      if (obj.type === 'JSXIdentifier') ref(obj.name as string, scope)
    }
  }

  // A top-level declaration's own bindings are module-level: references to
  // them from inside (recursion) are references, so they are not pre-bound.
  visit(node, null)

  return out
}
