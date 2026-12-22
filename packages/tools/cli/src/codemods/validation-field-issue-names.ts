import { loadTs } from './load-ts'
import type { Codemod } from './types'

type TS = typeof import('typescript')
type Node = import('typescript').Node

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

/**
 * Rewrites the import specifiers of those names from those packages. An
 * unaliased import's local name changes too, so every reference to it in the
 * file is renamed (a property name such as `obj.ValidationError` is not a
 * reference and is left alone). A file that already binds the new name from
 * another import keeps the old local name (`FieldError as ValidationError`) —
 * renaming would collide.
 */
export const validationFieldIssueNames: Codemod = {
  id: 'validation-field-issue-names',
  package: '@pyreon/validation',
  alsoMigrates: ['@pyreon/form', '@pyreon/store', '@pyreon/meta'],
  introducedIn: '0.60.0',
  description:
    'Rename the issue types to one name per concept: `ValidationError` (type) → `FieldError`, `ValidationIssue` / `SchemaIssue` → `FieldIssue`.',
  matches: (p) => /\.[mc]?[jt]sx?$/.test(p),
  transform(source, relPath) {
    if (!/\b(ValidationError|ValidationIssue|SchemaIssue)\b/.test(source)) return null
    if (!Object.keys(RENAMES).some((pkg) => source.includes(pkg))) return null
    const ts = loadTs('validation-field-issue-names')
    const kind = /\.[mc]?tsx$|\.jsx$/.test(relPath) ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    const sf = ts.createSourceFile(relPath, source, ts.ScriptTarget.ESNext, true, kind)

    const edits: { start: number; end: number; text: string }[] = []
    // Local name → new local name, for every reference in the file.
    const localRenames = new Map<string, string>()
    const boundNames = collectBoundImportNames(ts, sf)

    for (const st of sf.statements) {
      const isImport = ts.isImportDeclaration(st)
      const isExport = ts.isExportDeclaration(st)
      if (!isImport && !isExport) continue
      const spec = st.moduleSpecifier
      if (spec === undefined || !ts.isStringLiteral(spec)) continue
      const renames = RENAMES[spec.text]
      if (renames === undefined) continue
      const elements = isImport
        ? (() => {
            const named = st.importClause?.namedBindings
            return named !== undefined && ts.isNamedImports(named) ? named.elements : undefined
          })()
        : (() => {
            const clause = st.exportClause
            return clause !== undefined && ts.isNamedExports(clause) ? clause.elements : undefined
          })()
      if (elements === undefined) continue
      // New names this declaration already lists: `ValidationIssue, SchemaIssue`
      // both become `FieldIssue`, and a duplicate specifier is an error.
      const listed = new Set(elements.map((el) => el.name.text))
      elements.forEach((el, i) => {
        const imported = (el.propertyName ?? el.name).text
        const next = renames[imported]
        if (next === undefined) return
        if (el.propertyName !== undefined) {
          // `ValidationError as X` → `FieldError as X`: the local name stays.
          edits.push({ start: el.propertyName.getStart(sf), end: el.propertyName.getEnd(), text: next })
        } else if (listed.has(next) && i > 0) {
          // Drop `, SchemaIssue` — the declaration already binds `FieldIssue`.
          edits.push({ start: elements[i - 1]!.getEnd(), end: el.getEnd(), text: '' })
          if (isImport) localRenames.set(imported, next)
        } else if (isImport && boundNames.has(next)) {
          edits.push({ start: el.name.getStart(sf), end: el.name.getEnd(), text: `${next} as ${imported}` })
        } else {
          edits.push({ start: el.name.getStart(sf), end: el.name.getEnd(), text: next })
          listed.add(next)
          if (isImport) {
            localRenames.set(imported, next)
            boundNames.add(next)
          }
        }
      })
    }

    if (localRenames.size > 0) {
      const visit = (node: Node): void => {
        if (ts.isImportDeclaration(node)) return
        if (ts.isIdentifier(node) && localRenames.has(node.text) && isReference(ts, node)) {
          edits.push({ start: node.getStart(sf), end: node.getEnd(), text: localRenames.get(node.text)! })
        }
        ts.forEachChild(node, visit)
      }
      visit(sf)
    }

    if (edits.length === 0) return null
    let out = source
    for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end)

    return out
  },
}

/** Local names every import declaration of the file binds. */
function collectBoundImportNames(ts: TS, sf: import('typescript').SourceFile): Set<string> {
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

/** Whether an identifier refers to a binding (not a property name or a member access). */
function isReference(ts: TS, node: import('typescript').Identifier): boolean {
  const parent = node.parent
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
  if (ts.isQualifiedName(parent) && parent.right === node) return false
  const named =
    ts.isPropertyAssignment(parent) ||
    ts.isPropertySignature(parent) ||
    ts.isPropertyDeclaration(parent) ||
    ts.isMethodDeclaration(parent) ||
    ts.isMethodSignature(parent)

  return !(named && parent.name === node)
}
