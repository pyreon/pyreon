import { loadTs } from '../typescript'
import type { Codemod } from './types'

type TS = typeof import('typescript')
type Identifier = import('typescript').Identifier
type Specifier = import('typescript').ImportSpecifier | import('typescript').ExportSpecifier

const ID = 'zero-revalidate-handler'
const MODULE = '@pyreon/zero/server'

const RENAMED: ReadonlyMap<string, string> = new Map([
  ['vercelRevalidateHandler', 'revalidateHandler'],
  ['VercelRevalidateHandlerOptions', 'RevalidateHandlerOptions'],
])

/** The import and export specifiers of `MODULE` that name something that was renamed. */
function renamedSpecifiers(ts: TS, sf: import('typescript').SourceFile): Specifier[] {
  return sf.statements.flatMap((st): Specifier[] => {
    if (!ts.isImportDeclaration(st) && !ts.isExportDeclaration(st)) return []
    if (st.moduleSpecifier === undefined || !ts.isStringLiteral(st.moduleSpecifier) || st.moduleSpecifier.text !== MODULE) return []
    const named = ts.isImportDeclaration(st) ? st.importClause?.namedBindings : st.exportClause
    if (named === undefined || (!ts.isNamedImports(named) && !ts.isNamedExports(named))) return []

    return [...named.elements].filter((el) => RENAMED.has((el.propertyName ?? el.name).text))
  })
}

/** `name(…)`, a type `name`, or `typeof name`: the places where a new name means the same. */
function isPlainUse(ts: TS, id: Identifier): boolean {
  const p = id.parent

  return (ts.isCallExpression(p) && p.expression === id) || (ts.isTypeReferenceNode(p) && p.typeName === id) || (ts.isTypeQueryNode(p) && p.exprName === id)
}

function identifiers(ts: TS, sf: import('typescript').SourceFile): Identifier[] {
  const found: Identifier[] = []
  const visit = (node: import('typescript').Node): void => {
    if (ts.isIdentifier(node)) found.push(node)
    ts.forEachChild(node, visit)
  }
  visit(sf)

  return found
}

/**
 * `vercelRevalidateHandler` is `revalidateHandler` from 0.60 on: it never had
 * anything to do with Vercel. The codemod renames the import and its uses. It
 * keeps the old local name (`revalidateHandler as vercelRevalidateHandler`)
 * when the file has the new name already, or uses the old one in another way
 * than a call or a type.
 *
 * It does not touch the options or the call: `note` says what changed there, and
 * the type checker names the places.
 */
export const zeroRevalidateHandler: Codemod = {
  id: ID,
  package: '@pyreon/zero',
  introducedIn: '0.60.0',
  description: "Rename `vercelRevalidateHandler` and its options type to `revalidateHandler` in imports from '@pyreon/zero/server'.",
  note: '`onRevalidate` is required now and returns what happened, the handler takes the context of the API route (`handler(ctx)`), `manifestPath` is gone, and the secret is in `PYREON_REVALIDATE_SECRET`: https://pyreon.dev/docs/upgrading-to-v1#the-webhook-route-is-revalidatehandler',
  matches: (p) => /\.[mc]?[jt]sx?$/.test(p),
  transform(source, relPath) {
    if (!source.includes(MODULE) || !/ercelRevalidateHandler/.test(source)) return null
    const ts = loadTs(ID)
    const kind = /\.[mc]?tsx$|\.jsx$/.test(relPath) ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    const sf = ts.createSourceFile(relPath, source, ts.ScriptTarget.ESNext, true, kind)
    const all = identifiers(ts, sf)
    const edits: { at: Identifier; text: string }[] = []

    for (const spec of renamedSpecifiers(ts, sf)) {
      if (spec.propertyName !== undefined && ts.isIdentifier(spec.propertyName)) {
        edits.push({ at: spec.propertyName, text: RENAMED.get(spec.propertyName.text) as string })
        continue
      }
      if (!ts.isIdentifier(spec.name)) continue
      const from = spec.name.text
      const to = RENAMED.get(from) as string
      const uses = all.filter((id) => id.text === from && id !== spec.name)
      const rename = ts.isImportSpecifier(spec) && !all.some((id) => id.text === to) && uses.every((id) => isPlainUse(ts, id))
      edits.push({ at: spec.name, text: rename ? to : `${to} as ${from}` })
      if (rename) edits.push(...uses.map((at) => ({ at, text: to })))
    }
    if (edits.length === 0) return null

    return edits
      .sort((a, b) => b.at.getStart(sf) - a.at.getStart(sf))
      .reduce((out, { at, text }) => out.slice(0, at.getStart(sf)) + text + out.slice(at.getEnd()), source)
  },
}
