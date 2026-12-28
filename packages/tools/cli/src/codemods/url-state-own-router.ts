import { applyEdits, type Ctx, isDeclared, isMemberName, moduleOf, parse, removeStatements } from './bindings'
import type { ByHand, Codemod } from './types'

type Node = import('typescript').Node
type Identifier = import('typescript').Identifier
type ImportSpecifier = import('typescript').ImportSpecifier

const PACKAGES = new Set(['@pyreon/url-state', '@pyreon/meta'])
const REACTIVITY = '@pyreon/reactivity'
const NAMES = ['setUrlRouter', 'batchUrlUpdates', 'UrlRouter', 'UrlNavigateOptions'] as const

interface Found {
  /** The import of each removed name, unaliased or not. */
  specifiers: Map<string, ImportSpecifier>
  /** Every use of its local name. */
  uses: Map<string, Identifier[]>
}

function find({ ts, sf }: Ctx): Found {
  const specifiers = new Map<string, ImportSpecifier>()
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !PACKAGES.has(moduleOf(ts, st.moduleSpecifier))) continue
    const named = st.importClause?.namedBindings
    if (!named || !ts.isNamedImports(named)) continue
    for (const el of named.elements) {
      const name = (el.propertyName ?? el.name).text
      if ((NAMES as readonly string[]).includes(name)) specifiers.set(name, el)
    }
  }
  const uses = new Map([...specifiers.keys()].map((name) => [name, [] as Identifier[]]))
  const visit = (node: Node): void => {
    if (ts.isIdentifier(node) && !ts.isImportSpecifier(node.parent) && !isMemberName(ts, node)) {
      for (const [name, el] of specifiers) if (el.name.text === node.text) uses.get(name)?.push(node)
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)

  return { specifiers, uses }
}

/** `setUrlRouter(router)` standing alone as a statement. */
function statementOf({ ts }: Ctx, id: Identifier): Node | null {
  const call = id.parent

  return ts.isCallExpression(call) && call.expression === id && ts.isExpressionStatement(call.parent) ? call.parent : null
}

/** Its argument is a router to be found (a name, `useRouter()`), not one the app wrote or made here. */
function takesFoundRouter({ ts }: Ctx, statement: Node): boolean {
  const arg = ((statement as import('typescript').ExpressionStatement).expression as import('typescript').CallExpression).arguments[0]

  return arg === undefined || ts.isIdentifier(arg) || arg.kind === ts.SyntaxKind.NullKeyword || (ts.isCallExpression(arg) && arg.arguments.length === 0)
}

/** Take `gone` out of the import of url-state; `extra` is a line to put in its place. */
function rewriteImport(ctx: Ctx, gone: readonly ImportSpecifier[], extra: string | null): void {
  const declarations = new Set(gone.map((el) => el.parent.parent.parent as import('typescript').ImportDeclaration))
  for (const declaration of declarations) {
    const clause = declaration.importClause as import('typescript').ImportClause
    const named = clause.namedBindings as import('typescript').NamedImports
    const kept = named.elements.filter((el) => !gone.includes(el))
    if (kept.length > 0) {
      ctx.edits.push({ start: named.getStart(ctx.sf), end: named.getEnd(), text: `{ ${kept.map((el) => el.getText(ctx.sf)).join(', ')} }` })
    } else if (clause.name) ctx.edits.push({ start: clause.name.getEnd(), end: named.getEnd(), text: '' })
    else removeStatements(ctx, [declaration])
  }
  const first = [...declarations][0]
  if (extra !== null && first) {
    const start = first.getStart(ctx.sf)
    ctx.edits.push({ start, end: start, text: `${extra}\n` })
  }
}

/** The file's named import from `@pyreon/reactivity`, and what it calls `batch`. */
function reactivityImport({ ts, sf }: Ctx): { list: import('typescript').NamedImports | null; imported: string | null } {
  let imported: string | null = null
  let list: import('typescript').NamedImports | null = null
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || moduleOf(ts, st.moduleSpecifier) !== REACTIVITY || st.importClause?.isTypeOnly) continue
    const named = st.importClause?.namedBindings
    if (!named || !ts.isNamedImports(named)) continue
    list = named
    for (const el of named.elements) if ((el.propertyName ?? el.name).text === 'batch') imported = el.name.text
  }

  return { list, imported }
}

/** Point the uses of `batchUrlUpdates` at `batch`. Gives the import line that needs. */
function useBatch(ctx: Ctx, uses: readonly Identifier[], local: string): string | null {
  const { ts, sf } = ctx
  const { list, imported } = reactivityImport(ctx)
  let taken = false
  const visit = (node: Node): void => {
    if (ts.isIdentifier(node) && node.text === 'batch' && isDeclared(node) && !isMemberName(ts, node) && !ts.isImportSpecifier(node.parent)) taken = true
    ts.forEachChild(node, visit)
  }
  visit(sf)
  // `batch` is something else in this file: keep the local name the code uses.
  const name = taken ? local : (imported ?? 'batch')
  if (name !== local) {
    for (const use of uses) {
      const text = ts.isShorthandPropertyAssignment(use.parent) ? `${local}: ${name}` : name
      ctx.edits.push({ start: use.getStart(sf), end: use.getEnd(), text })
    }
  }
  if (!taken && imported !== null) return null
  const specifier = name === 'batch' ? 'batch' : `batch as ${name}`
  const last = list?.elements.at(-1)
  if (!last) return `import { ${specifier} } from '${REACTIVITY}'`
  ctx.edits.push({ start: last.getEnd(), end: last.getEnd(), text: `, ${specifier}` })

  return null
}

/**
 * 0.60: a URL cell finds the router of the app by itself, and all writes of one
 * tick are one navigation.
 *
 * - `setUrlRouter(router)` standing alone as a statement is removed.
 * - `batchUrlUpdates(fn)` becomes `batch(fn)` of `@pyreon/reactivity`, which
 *   also keeps effects that read several of the cells to one run.
 *
 * Left with a note: a router the app wrote itself, any other use of
 * `setUrlRouter`, and the types `UrlRouter` and `UrlNavigateOptions`.
 */
export const urlStateOwnRouter: Codemod = {
  id: 'url-state-own-router',
  package: '@pyreon/url-state',
  alsoMigrates: ['@pyreon/meta'],
  introducedIn: '0.60.0',
  description: 'URL cells find the router themselves: `setUrlRouter(router)` is removed, and `batchUrlUpdates(fn)` becomes `batch(fn)` of `@pyreon/reactivity`.',
  matches: (p) => /\.[mc]?[jt]sx?$/.test(p),
  transform(source, relPath) {
    if (!/setUrlRouter|batchUrlUpdates/.test(source)) return null
    const ctx = parse('url-state-own-router', source, relPath)
    const { specifiers, uses } = find(ctx)
    const gone: ImportSpecifier[] = []
    let extra: string | null = null

    const router = specifiers.get('setUrlRouter')
    if (router) {
      const statements = (uses.get('setUrlRouter') ?? []).map((id) => statementOf(ctx, id))
      const plain = statements.filter((st): st is Node => st !== null && takesFoundRouter(ctx, st))
      if (plain.length === statements.length) {
        removeStatements(ctx, plain)
        gone.push(router)
      }
    }
    const batched = specifiers.get('batchUrlUpdates')
    if (batched && !(uses.get('batchUrlUpdates') ?? []).some((id) => ctx.ts.isExportSpecifier(id.parent))) {
      extra = useBatch(ctx, uses.get('batchUrlUpdates') ?? [], batched.name.text)
      gone.push(batched)
    }
    if (gone.length > 0) rewriteImport(ctx, gone, extra)

    return applyEdits(ctx, source)
  },
  byHand(source, relPath) {
    if (!/setUrlRouter|UrlRouter|UrlNavigateOptions/.test(source)) return []
    const ctx = parse('url-state-own-router', source, relPath)
    const { uses } = find(ctx)
    const places: ByHand[] = []
    const add = (id: Identifier, message: string): void => {
      places.push({ line: ctx.sf.getLineAndCharacterOfPosition(id.getStart(ctx.sf)).line + 1, message })
    }
    const calls = (uses.get('setUrlRouter') ?? []).map((id) => ({ id, statement: statementOf(ctx, id) }))
    for (const { id, statement } of calls) {
      if (statement === null || !takesFoundRouter(ctx, statement)) {
        add(id, 'remove this call, `setUrlRouter` is gone: URL cells go through the router of @pyreon/router above them, and through the history of the page when there is none')
      }
    }
    for (const name of ['UrlRouter', 'UrlNavigateOptions']) {
      for (const id of uses.get(name) ?? []) add(id, `remove this type, \`${name}\` is gone with \`setUrlRouter\``)
    }

    return places.sort((a, b) => a.line - b.line)
  },
}
