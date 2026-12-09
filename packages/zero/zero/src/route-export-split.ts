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
 * zero's plugin serves from {@link routeExportModule}: the route's source cut
 * down to that export, the top-level declarations it references (transitively)
 * and the import bindings those use. The default export, the other exports,
 * side-effect imports (`import './page.css'`) and top-level statements that
 * declare nothing are dropped. The page module itself is untouched and stays
 * in its own chunk.
 *
 * The cut is conservative in one direction only: any identifier NAME that
 * appears in kept code keeps a top-level declaration or import of that name
 * (shadowing and property names may keep a little extra; nothing needed is
 * dropped). A kept statement is kept whole, so every declarator of a
 * `const a = …, b = …` is kept and walked.
 *
 * The export's code runs in this module AND in the page module once the page
 * loads (two evaluations). A `validateSearch` is a pure function of the query,
 * so that is unobservable; module state it closes over is not shared between
 * the two copies.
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

/** A top-level statement the export may need, with the names it declares. */
interface Candidate {
  node: Node
  /** The statement text without `export` / `export default`. */
  text: string
  declares: Set<string>
  kept: boolean
}

interface ImportBinding {
  local: string
  /** `default`, `*`, or the imported name. */
  imported: string
  kept: boolean
}

interface ImportStmt {
  node: Node
  source: string
  bindings: ImportBinding[]
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/

/** Type-only TypeScript statements: erased, so never needed at runtime. */
const TYPE_ONLY = new Set(['TSInterfaceDeclaration', 'TSTypeAliasDeclaration', 'TSDeclareFunction', 'TSModuleDeclaration'])

/**
 * `source` (a route file) cut down to `exportName` and what it references.
 * Throws a `[Pyreon]` error when the file does not export `exportName` in a
 * form this can split (the route scan detected it, so this is a contract
 * break, not user input to tolerate).
 */
export function routeExportModule(source: string, filename: string, exportName: RouteSplitExport): string {
  const lang = /\.[mc]?ts$/.test(filename) ? 'ts' : /\.[mc]?jsx?$/.test(filename) ? 'jsx' : 'tsx'
  const program = parseSync(filename, source, { sourceType: 'module', lang }).program as unknown as {
    body: Node[]
  }
  const slice = (n: { start: number; end: number }): string => source.slice(n.start, n.end)

  const candidates: Candidate[] = []
  const imports: ImportStmt[] = []
  // What exports `exportName`: a statement to emit as is, plus the local
  // binding(s) it needs (walked like a reference).
  let exportStmt: string | null = null
  let exportRoots: Node[] = []

  for (const stmt of program.body) {
    if (stmt.type === 'ImportDeclaration') {
      if (stmt.importKind === 'type') continue
      const bindings: ImportBinding[] = []
      for (const spec of (stmt.specifiers as Node[]) ?? []) {
        if (spec.importKind === 'type') continue
        const local = (spec.local as { name: string }).name
        const imported =
          spec.type === 'ImportDefaultSpecifier'
            ? 'default'
            : spec.type === 'ImportNamespaceSpecifier'
              ? '*'
              : moduleExportName(spec.imported as Node)
        bindings.push({ local, imported, kept: false })
      }
      // A bare `import './x.css'` declares nothing the export can need.
      if (bindings.length > 0) imports.push({ node: stmt, source: slice(stmt.source as Node), bindings })
      continue
    }
    if (stmt.type === 'ExportNamedDeclaration') {
      if (stmt.exportKind === 'type') continue
      const decl = stmt.declaration as Node | null
      if (decl) {
        if (TYPE_ONLY.has(decl.type)) continue
        const declares = declaredNames(decl)
        const candidate: Candidate = { node: decl, text: slice(decl), declares, kept: false }
        candidates.push(candidate)
        if (declares.has(exportName)) {
          candidate.kept = true
          exportStmt = `export { ${exportName} }`
          exportRoots = [decl]
        }
        continue
      }
      for (const spec of (stmt.specifiers as Node[]) ?? []) {
        if (spec.exportKind === 'type' || moduleExportName(spec.exported as Node) !== exportName) continue
        const local = moduleExportName(spec.local as Node)
        if (stmt.source) {
          // `export { x as validateSearch } from './schema'`: re-export only it.
          exportStmt = `export { ${local === exportName ? exportName : `${local} as ${exportName}`} } from ${slice(stmt.source as Node)}`
          exportRoots = []
        } else {
          exportStmt = `export { ${local === exportName ? exportName : `${local} as ${exportName}`} }`
          exportRoots = [{ type: 'Identifier', name: local, start: 0, end: 0 } as Node]
        }
      }
      continue
    }
    if (stmt.type === 'ExportDefaultDeclaration') {
      // A named default function/class can be referenced by name; anything
      // else (the page component as an expression) is never needed.
      const decl = stmt.declaration as Node
      if ((decl.type === 'FunctionDeclaration' || decl.type === 'ClassDeclaration') && decl.id) {
        candidates.push({ node: decl, text: slice(decl), declares: declaredNames(decl), kept: false })
      }
      continue
    }
    if (stmt.type === 'ExportAllDeclaration' || TYPE_ONLY.has(stmt.type)) continue
    if (
      stmt.type === 'VariableDeclaration' ||
      stmt.type === 'FunctionDeclaration' ||
      stmt.type === 'ClassDeclaration' ||
      stmt.type === 'TSEnumDeclaration'
    ) {
      candidates.push({ node: stmt, text: slice(stmt), declares: declaredNames(stmt), kept: false })
    }
    // Any other top-level statement (an expression, an `if`) declares
    // nothing and is a side effect of the PAGE module: dropped.
  }

  if (exportStmt === null) {
    throw new Error(
      `[Pyreon] ${filename}: the route scan found an \`${exportName}\` export, but it is not a top-level ` +
        `\`export const|function ${exportName}\` or \`export { … as ${exportName} }\`, so it cannot be split ` +
        `out of the page chunk. Declare it in one of those forms.`,
    )
  }

  // Worklist over referenced names: keep each declaration / import binding a
  // kept statement names, then walk what it keeps.
  const pending: Node[] = [...exportRoots]
  const seen = new Set<string>()
  while (pending.length > 0) {
    const names = new Set<string>()
    collectNames(pending.pop()!, names)
    for (const name of names) {
      if (seen.has(name)) continue
      seen.add(name)
      for (const c of candidates) {
        if (!c.kept && c.declares.has(name)) {
          c.kept = true
          pending.push(c.node)
        }
      }
      for (const imp of imports) for (const b of imp.bindings) if (b.local === name) b.kept = true
    }
  }

  const out: string[] = []
  for (const imp of imports) {
    const kept = imp.bindings.filter((b) => b.kept)
    const def = kept.find((b) => b.imported === 'default')?.local
    const ns = kept.find((b) => b.imported === '*')?.local
    const named = kept
      .filter((b) => b.imported !== 'default' && b.imported !== '*')
      .map((b) => {
        const imported = IDENTIFIER.test(b.imported) ? b.imported : JSON.stringify(b.imported)
        return imported === b.local ? b.local : `${imported} as ${b.local}`
      })
    const head = def !== undefined ? [def] : []
    // A namespace binding cannot share a clause with named ones.
    if (ns !== undefined) out.push(`import ${[...head, `* as ${ns}`].join(', ')} from ${imp.source}`)
    const clause = [...(ns === undefined ? head : []), ...(named.length > 0 ? [`{ ${named.join(', ')} }`] : [])]
    if (clause.length > 0) out.push(`import ${clause.join(', ')} from ${imp.source}`)
  }
  // Source order, so a `const` is declared before a later one reads it.
  for (const c of candidates.filter((x) => x.kept).sort((a, b) => a.node.start - b.node.start)) out.push(c.text)
  out.push(exportStmt)

  return `${out.join('\n')}\n`
}

/** `name` of an export/import specifier part (an identifier or a string literal). */
function moduleExportName(node: Node): string {
  return node.type === 'Literal' ? String(node.value) : (node.name as string)
}

/** The names a top-level declaration binds (over-approximated for patterns). */
function declaredNames(decl: Node): Set<string> {
  const names = new Set<string>()
  if (decl.type === 'VariableDeclaration') {
    for (const d of decl.declarations as Node[]) collectNames(d.id as Node, names)
  } else if (decl.id) {
    names.add((decl.id as { name: string }).name)
  }

  return names
}

/** Every identifier name inside `node` (references, bindings and property names alike). */
function collectNames(node: Node, out: Set<string>): void {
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
      const v = o[key]
      if (v !== null && typeof v === 'object') stack.push(v)
    }
  }
}
