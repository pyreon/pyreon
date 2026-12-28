import { loadTs } from '../typescript'
import { parse } from './bindings'
import { placeAt, takenFrom } from './taken-from'
import type { Codemod } from './types'

type TS = typeof import('typescript')
type Node = import('typescript').Node
type SourceFile = import('typescript').SourceFile
type ImportDeclaration = import('typescript').ImportDeclaration
type Edit = { start: number; end: number; text: string }

/** The edit that drops `i18nRouting` from one `@pyreon/zero/server` import, plus the local names it bound. */
function importEdit(ts: TS, sf: SourceFile, source: string, st: ImportDeclaration, locals: Set<string>): Edit | undefined {
  const clause = st.importClause
  const named = clause?.namedBindings
  if (clause === undefined || named === undefined || !ts.isNamedImports(named)) return undefined
  const hits = named.elements.filter((el) => (el.propertyName ?? el.name).text === 'i18nRouting')
  if (hits.length === 0) return undefined
  for (const el of hits) locals.add(el.name.text)
  const kept = named.elements.filter((el) => !hits.includes(el))
  if (kept.length > 0) {
    const text = kept.map((el) => source.slice(el.getStart(sf), el.getEnd())).join(', ')

    return { start: named.getStart(sf), end: named.getEnd(), text: `{ ${text} }` }
  }
  // `import zeroServer, { i18nRouting } from …`: keep the default import.
  if (clause.name !== undefined) return { start: clause.name.getEnd(), end: named.getEnd(), text: '' }
  // `import { i18nRouting } from '@pyreon/zero/server'`: the whole line.
  const end = source[st.getEnd()] === '\n' ? st.getEnd() + 1 : st.getEnd()

  return { start: st.getStart(sf), end, text: '' }
}

/** Replaces one `i18nRouting(…)` array element (and its trailing comma) with a comment that keeps its options. */
function callEdit(sf: SourceFile, source: string, el: Node): Edit {
  let end = el.getEnd()
  while (end < source.length && /[ \t]/.test(source[end] as string)) end++
  if (source[end] === ',') end++
  // A block comment: the array may close on the same line, which a line comment would swallow.
  const kept = source.slice(el.getStart(sf), el.getEnd()).replaceAll('*/', '*\\/')

  return {
    start: el.getStart(sf),
    end,
    text: `/* Removed by pyreon upgrade (zero-remove-i18n-routing): it did nothing, zero({ i18n }) detects the locale. Move any option it had into zero({ i18n }): ${kept} */`,
  }
}

/**
 * `@pyreon/zero` 0.60 removed `i18nRouting()` from `@pyreon/zero/server`.
 * Since #5086 it was a deprecated plugin that did nothing (locale detection
 * runs from `zero({ i18n })` in dev and production), so removing the call is
 * semantics-preserving. The call is replaced by a block comment that keeps its
 * options, so options that never reached `zero({ i18n })` (`detectLocale`,
 * `cookieName`, `strategy`) can be moved there deliberately; the import
 * specifier (or the whole import, when it was the only one) goes too.
 *
 * Only an element of an array literal (a `plugins` list) that calls
 * `i18nRouting` imported from `@pyreon/zero/server` is touched.
 */
export const zeroRemoveI18nRouting: Codemod = {
  id: 'zero-remove-i18n-routing',
  package: '@pyreon/zero',
  introducedIn: '0.60.0',
  description:
    'Remove the no-op `i18nRouting(...)` plugin call (its options kept in a comment, to move into `zero({ i18n })`) and its import.',
  matches: (p) => /(^|\/)vite\.config\.[mc]?[jt]s$/.test(p),
  transform(source, relPath) {
    if (!source.includes('@pyreon/zero/server') || !/\bi18nRouting\b/.test(source)) return null
    const ts = loadTs('zero-remove-i18n-routing')
    const sf = ts.createSourceFile(relPath, source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS)

    const edits: Edit[] = []
    const locals = new Set<string>()
    for (const st of sf.statements) {
      if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier)) continue
      if (st.moduleSpecifier.text !== '@pyreon/zero/server') continue
      const edit = importEdit(ts, sf, source, st, locals)
      if (edit !== undefined) edits.push(edit)
    }
    if (locals.size === 0) return null

    let calls = 0
    let references = 0
    const isRoutingCall = (el: Node): boolean =>
      ts.isCallExpression(el) && ts.isIdentifier(el.expression) && locals.has(el.expression.text)
    const visit = (node: Node): void => {
      if (ts.isImportDeclaration(node)) return
      if (ts.isIdentifier(node) && locals.has(node.text)) references++
      if (ts.isArrayLiteralExpression(node)) {
        for (const el of node.elements.filter(isRoutingCall)) {
          calls++
          edits.push(callEdit(sf, source, el))
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
    // A use outside a plugins array (a variable, a spread) is left for a person, with the import it needs.
    if (calls === 0 || references !== calls) return null

    let out = source
    for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end)

    return out
  },
  byHand(source, relPath) {
    if (!source.includes('@pyreon/zero/server') || !/\bi18nRouting\b/.test(source) || zeroRemoveI18nRouting.transform(source, relPath) !== null) return []
    const ctx = parse('zero-remove-i18n-routing', source, relPath)

    return takenFrom(ctx, new Set(['@pyreon/zero/server']), new Set(['i18nRouting'])).map(({ node }) =>
      placeAt(ctx, node, '`i18nRouting` is gone, and it did nothing: remove it, and put the options it had into `zero({ i18n })`'),
    )
  },
}
