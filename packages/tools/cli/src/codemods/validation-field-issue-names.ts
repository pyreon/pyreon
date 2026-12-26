import { loadTs } from '../typescript'
import type { ByHand, Codemod } from './types'

type TS = typeof import('typescript')
type Node = import('typescript').Node
type SourceFile = import('typescript').SourceFile
type Symbol_ = import('typescript').Symbol

/**
 * 0.60 gave the issue types of the validation stack one name per concept:
 *  - the per-field error STRING type `ValidationError` (from `@pyreon/validation`
 *    and `@pyreon/form`) is now `FieldError` — `ValidationError` names only
 *    `@pyreon/validate`'s thrown class;
 *  - the issue shape `ValidationIssue` (`@pyreon/validation`, `@pyreon/meta`) and
 *    its alias `SchemaIssue` (`@pyreon/validation`, `@pyreon/store`) are now
 *    `FieldIssue`.
 * The shapes are unchanged (`FieldIssue` only gains optional `code` / `key` /
 * `params`), so renaming is the whole migration.
 */
const RENAMES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  '@pyreon/validation': { ValidationError: 'FieldError', ValidationIssue: 'FieldIssue', SchemaIssue: 'FieldIssue' },
  '@pyreon/form': { ValidationError: 'FieldError' },
  '@pyreon/store': { SchemaIssue: 'FieldIssue' },
  '@pyreon/meta': { ValidationIssue: 'FieldIssue' },
}

interface Edit {
  start: number
  end: number
  text: string
}

interface Analysis {
  edits: Edit[]
  byHand: ByHand[]
}

/**
 * Rewrites the names imported from those packages and every reference that
 * RESOLVES to such an import (a type checker over the one file: a local
 * declaration that happens to be named `ValidationError` is left alone, and so
 * is a property name). Also: a namespace import's `V.ValidationError`, an
 * import type `import('@pyreon/form').ValidationError`, and `{@link …}` in
 * comments.
 *
 * A file's PUBLIC names never change silently: `export type { ValidationError }`
 * (of a renamed import) and `export { ValidationError } from '@pyreon/validation'`
 * become `FieldError as ValidationError`, so a library's API stays the same, and
 * `pyreon upgrade` lists it, to be renamed on purpose. A file that already
 * binds the new name from another import keeps the old local name
 * (`FieldError as ValidationError`) — renaming would collide.
 */
export const validationFieldIssueNames: Codemod = {
  id: 'validation-field-issue-names',
  package: '@pyreon/validation',
  alsoMigrates: ['@pyreon/form', '@pyreon/store', '@pyreon/meta'],
  introducedIn: '0.60.0',
  description:
    'Rename the issue types to one name per concept: `ValidationError` (type) → `FieldError`, `ValidationIssue` / `SchemaIssue` → `FieldIssue`; public re-exports keep their name.',
  matches: (p) => /\.[mc]?[jt]sx?$/.test(p),
  transform(source, relPath) {
    const result = analyse(source, relPath)
    if (result === null || result.edits.length === 0) return null
    let out = source
    for (const e of result.edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end)

    return out
  },
  byHand(source, relPath) {
    return analyse(source, relPath)?.byHand ?? []
  },
}

function analyse(source: string, relPath: string): Analysis | null {
  if (!/\b(ValidationError|ValidationIssue|SchemaIssue)\b/.test(source)) return null
  if (!Object.keys(RENAMES).some((pkg) => source.includes(pkg))) return null
  const ts = loadTs('validation-field-issue-names')
  const { sf, checker } = checkOneFile(ts, source, relPath)

  const edits: Edit[] = []
  const byHand: ByHand[] = []
  // Import binding symbol → its new local name.
  const renamed = new Map<Symbol_, { from: string; to: string }>()
  // Namespace import symbol → that package's renames.
  const namespaces = new Map<Symbol_, Readonly<Record<string, string>>>()
  const boundNames = collectBoundImportNames(ts, sf)
  const keepPublic = (el: import('typescript').ExportSpecifier, from: string, to: string): void => {
    edits.push({ start: el.name.getStart(sf), end: el.name.getEnd(), text: `${to} as ${from}` })
    byHand.push({
      line: sf.getLineAndCharacterOfPosition(el.getStart(sf)).line + 1,
      message: `still exports \`${from}\`, now an alias of \`${to}\`; rename that export on purpose when your own API may change.`,
    })
  }

  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st)) {
      const renames = renamesOf(ts, st.moduleSpecifier)
      const named = st.importClause?.namedBindings
      if (renames === undefined || named === undefined) continue
      if (ts.isNamespaceImport(named)) {
        const sym = checker.getSymbolAtLocation(named.name)
        if (sym !== undefined) namespaces.set(sym, renames)
        continue
      }
      // New names this declaration already lists: `ValidationIssue, SchemaIssue`
      // both become `FieldIssue`, and a duplicate specifier is an error.
      const listed = new Set(named.elements.map((el) => el.name.text))
      named.elements.forEach((el, i) => {
        const imported = (el.propertyName ?? el.name).text
        const next = renames[imported]
        if (next === undefined) return
        if (el.propertyName !== undefined) {
          // `ValidationError as X` → `FieldError as X`: the local name stays.
          edits.push({ start: el.propertyName.getStart(sf), end: el.propertyName.getEnd(), text: next })
          return
        }
        const sym = checker.getSymbolAtLocation(el.name)
        if (listed.has(next) && i > 0) {
          // Drop `, SchemaIssue` — the declaration already binds `FieldIssue`.
          edits.push({ start: named.elements[i - 1]!.getEnd(), end: el.getEnd(), text: '' })
          if (sym !== undefined) renamed.set(sym, { from: imported, to: next })
        } else if (boundNames.has(next)) {
          edits.push({ start: el.name.getStart(sf), end: el.name.getEnd(), text: `${next} as ${imported}` })
        } else {
          edits.push({ start: el.name.getStart(sf), end: el.name.getEnd(), text: next })
          listed.add(next)
          boundNames.add(next)
          if (sym !== undefined) renamed.set(sym, { from: imported, to: next })
        }
      })
    } else if (ts.isExportDeclaration(st) && st.moduleSpecifier !== undefined) {
      // `export { ValidationError } from '@pyreon/validation'` — a public name.
      const renames = renamesOf(ts, st.moduleSpecifier)
      const clause = st.exportClause
      if (renames === undefined || clause === undefined || !ts.isNamedExports(clause)) continue
      for (const el of clause.elements) {
        const next = renames[(el.propertyName ?? el.name).text]
        if (next === undefined) continue
        if (el.propertyName !== undefined) edits.push({ start: el.propertyName.getStart(sf), end: el.propertyName.getEnd(), text: next })
        else keepPublic(el, el.name.text, next)
      }
    }
  }

  const visit = (node: Node): void => {
    if (ts.isImportDeclaration(node)) return
    if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined) return
    if (ts.isExportSpecifier(node)) {
      const local = node.propertyName ?? node.name
      const hit = renamed.get(checker.getExportSpecifierLocalTargetSymbol(node) as Symbol_)
      if (hit !== undefined) {
        if (node.propertyName !== undefined) edits.push({ start: local.getStart(sf), end: local.getEnd(), text: hit.to })
        else keepPublic(node, hit.from, hit.to)
      }

      return
    }
    if (ts.isImportTypeNode(node)) {
      const arg = node.argument
      const renames =
        ts.isLiteralTypeNode(arg) && ts.isStringLiteral(arg.literal) ? RENAMES[arg.literal.text] : undefined
      const q = node.qualifier
      if (renames !== undefined && q !== undefined && ts.isIdentifier(q) && renames[q.text] !== undefined) {
        edits.push({ start: q.getStart(sf), end: q.getEnd(), text: renames[q.text]! })
      }

      return
    }
    const member = ts.isQualifiedName(node) || ts.isPropertyAccessExpression(node) ? namespaceMember(ts, checker, node, namespaces, sf) : undefined
    if (member !== undefined) {
      edits.push(member)

      return
    }
    if (ts.isIdentifier(node)) {
      const hit = renamed.get(checker.getSymbolAtLocation(node) as Symbol_)
      if (hit !== undefined) edits.push({ start: node.getStart(sf), end: node.getEnd(), text: hit.to })
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  renameJsDocLinks(ts, source, renamed, edits)

  return { edits, byHand }
}

function renamesOf(ts: TS, spec: import('typescript').Expression): Readonly<Record<string, string>> | undefined {
  return ts.isStringLiteral(spec) ? RENAMES[spec.text] : undefined
}

/** `V.ValidationError` where `V` is a namespace import of a renamed package. */
function namespaceMember(
  ts: TS,
  checker: import('typescript').TypeChecker,
  node: import('typescript').QualifiedName | import('typescript').PropertyAccessExpression,
  namespaces: ReadonlyMap<Symbol_, Readonly<Record<string, string>>>,
  sf: SourceFile,
): Edit | undefined {
  const left = ts.isQualifiedName(node) ? node.left : node.expression
  const right = ts.isQualifiedName(node) ? node.right : node.name
  if (!ts.isIdentifier(left) || !ts.isIdentifier(right)) return undefined
  const next = namespaces.get(checker.getSymbolAtLocation(left) as Symbol_)?.[right.text]

  return next === undefined ? undefined : { start: right.getStart(sf), end: right.getEnd(), text: next }
}

/** `{@link ValidationError}` (and `@linkcode` / `@linkplain`) in comments, for a renamed import. */
function renameJsDocLinks(ts: TS, source: string, renamed: ReadonlyMap<Symbol_, { from: string; to: string }>, edits: Edit[]): void {
  const names = new Map<string, string>()
  for (const { from, to } of renamed.values()) names.set(from, to)
  if (names.size === 0) return
  const scanner = ts.createScanner(ts.ScriptTarget.ESNext, false, ts.LanguageVariant.JSX, source)
  for (let tok = scanner.scan(); tok !== ts.SyntaxKind.EndOfFileToken; tok = scanner.scan()) {
    if (tok !== ts.SyntaxKind.MultiLineCommentTrivia && tok !== ts.SyntaxKind.SingleLineCommentTrivia) continue
    const at = scanner.getTokenStart()
    const re = /\{@link(?:code|plain)?\s+([A-Za-z_$][\w$]*)\b/g
    for (const m of scanner.getTokenText().matchAll(re)) {
      const to = names.get(m[1]!)
      if (to === undefined) continue
      const start = at + m.index + m[0].length - m[1]!.length
      edits.push({ start, end: start + m[1]!.length, text: to })
    }
  }
}

/** A type checker over this one file alone (imports stay unresolved aliases). */
function checkOneFile(ts: TS, source: string, relPath: string): { sf: SourceFile; checker: import('typescript').TypeChecker } {
  const fileName = `/__pyreon_codemod__/${relPath}`
  const kind = /\.[mc]?tsx$|\.jsx$/.test(relPath) ? ts.ScriptKind.TSX : /\.[mc]?jsx?$/.test(relPath) ? ts.ScriptKind.JS : ts.ScriptKind.TS
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.ESNext, true, kind)
  const options: import('typescript').CompilerOptions = { noResolve: true, noLib: true, allowJs: true, types: [] }
  const host = ts.createCompilerHost(options, true)
  host.getSourceFile = (name) => (name === fileName ? sf : undefined)
  host.fileExists = (name) => name === fileName
  host.readFile = (name) => (name === fileName ? source : undefined)
  const program = ts.createProgram({ rootNames: [fileName], options, host })

  return { sf: program.getSourceFile(fileName) ?? sf, checker: program.getTypeChecker() }
}

/** Local names every import declaration of the file binds. */
function collectBoundImportNames(ts: TS, sf: SourceFile): Set<string> {
  const names = new Set<string>()
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st)) continue
    const clause = st.importClause
    if (clause === undefined) continue
    if (clause.name !== undefined) names.add(clause.name.text)
    const named = clause.namedBindings
    if (named === undefined) continue
    if (ts.isNamespaceImport(named)) names.add(named.name.text)
    else for (const el of named.elements) names.add(el.name.text)
  }

  return names
}
