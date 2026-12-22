import { loadTs } from './load-ts'
import type { Codemod } from './types'

type TS = typeof import('typescript')
type Node = import('typescript').Node
type Edit = { start: number; end: number; text: string }

/** The entries `setLocale` was exported from. `@pyreon/ambient`'s own `setLocale(tag)` is a different function. */
const ZERO_ENTRIES = new Set(['@pyreon/zero', '@pyreon/zero/i18n-routing'])

/**
 * `@pyreon/zero` 0.60 renamed `setLocale(locale, config)` to `switchLocale(locale)`:
 * the config is the one `zero({ i18n })` registered, so the second argument goes.
 * Only `setLocale` imported from `@pyreon/zero` or `@pyreon/zero/i18n-routing`
 * is touched (aliases included); `@pyreon/ambient`'s `setLocale` is left alone.
 * The import specifier is renamed, every reference to an unaliased binding is
 * renamed, and a call's second argument is dropped.
 *
 * Review the result: `switchLocale` now throws a `[Pyreon]` error for a tag
 * that is not a configured locale (`setLocale` wrote it into the cookie and
 * the URL), and does nothing on the server.
 */
export const zeroSwitchLocale: Codemod = {
  id: 'zero-switch-locale',
  package: '@pyreon/zero',
  introducedIn: '0.60.0',
  description:
    "Rename zero's `setLocale(locale, config)` to `switchLocale(locale)`; the config is the one `zero({ i18n })` registered.",
  matches: (p) => /\.[mc]?[jt]sx?$/.test(p),
  transform(source, relPath) {
    if (!source.includes('@pyreon/zero') || !/\bsetLocale\b/.test(source)) return null
    const ts: TS = loadTs('zero-switch-locale')
    const kind = /\.[mc]?tsx$|\.jsx$/.test(relPath) ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    const sf = ts.createSourceFile(relPath, source, ts.ScriptTarget.ESNext, true, kind)

    const edits: Edit[] = []
    // Local names bound to zero's setLocale; `renamed` are the unaliased ones whose references change too.
    const locals = new Set<string>()
    const renamed = new Set<string>()
    for (const st of sf.statements) {
      if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier)) continue
      if (!ZERO_ENTRIES.has(st.moduleSpecifier.text)) continue
      const named = st.importClause?.namedBindings
      if (named === undefined || !ts.isNamedImports(named)) continue
      for (const el of named.elements) {
        const imported = el.propertyName ?? el.name
        if (imported.text !== 'setLocale') continue
        edits.push({ start: imported.getStart(sf), end: imported.getEnd(), text: 'switchLocale' })
        locals.add(el.name.text)
        if (el.propertyName === undefined) renamed.add(el.name.text)
      }
    }
    if (locals.size === 0) return null

    const visit = (node: Node): void => {
      if (ts.isImportDeclaration(node)) return
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && locals.has(node.expression.text)) {
        const [first, second] = node.arguments
        if (first !== undefined && second !== undefined) {
          edits.push({ start: first.getEnd(), end: node.arguments[node.arguments.length - 1]!.getEnd(), text: '' })
        }
      }
      if (ts.isShorthandPropertyAssignment(node) && renamed.has(node.name.text)) {
        // `{ setLocale }` keeps its key: `{ setLocale: switchLocale }`.
        edits.push({ start: node.name.getEnd(), end: node.name.getEnd(), text: ': switchLocale' })
      } else if (ts.isIdentifier(node) && renamed.has(node.text) && isReference(ts, node)) {
        edits.push({ start: node.getStart(sf), end: node.getEnd(), text: 'switchLocale' })
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)

    let out = source
    for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end)

    return out
  },
}

/** An identifier that reads a binding: not a property name, a member name or a declaration of its own. */
function isReference(ts: TS, node: import('typescript').Identifier): boolean {
  const parent = node.parent
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
  if (ts.isPropertyAssignment(parent) && parent.name === node) return false
  if (ts.isShorthandPropertyAssignment(parent)) return false
  if ((ts.isVariableDeclaration(parent) || ts.isFunctionDeclaration(parent) || ts.isParameter(parent)) && parent.name === node) return false
  if (ts.isJsxAttribute(parent) && parent.name === node) return false

  return true
}
