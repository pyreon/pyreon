/**
 * M3.5 — `pyreon/revalidate-not-pure-literal`.
 *
 * A route's `revalidate` export must be a value known WITHOUT running the
 * module: a number literal of seconds >= 0 or `false`. `@pyreon/zero` reads it
 * at route scan (it sets the route's runtime ISR window and the build-time
 * manifest), and anything else is a build error naming the route. This rule
 * reports the same thing earlier, in the editor, with the same reader and the
 * same wording (`readRevalidateExport` / `revalidateExportProblem` from
 * `@pyreon/compiler`), so lint and build cannot disagree: `86_400`,
 * `3_600 as const`, `0x3c`, `60.` and `const revalidate = 60; export {
 * revalidate }` are all fine; `export let`, a re-export, a reference, a
 * string, `true` or a negative number are reported.
 *
 * The rule scopes to route files (anything under `src/routes/`) — the
 * `revalidate` convention only has meaning there.
 */
import { readRevalidateExport, revalidateExportProblem } from '@pyreon/compiler/fs-route-convention'
import type { Rule, VisitorCallbacks } from '../../types'

const ROUTES_PATH_RE = /[/\\]routes[/\\]/

export const revalidateNotPureLiteral: Rule = {
  meta: {
    id: 'pyreon/revalidate-not-pure-literal',
    category: 'ssg',
    description:
      'A route\'s `revalidate` export must be a number literal of seconds >= 0 or `false`, declared `const` in the route file — anything else is a build error (zero reads it without running the module).',
    severity: 'error',
    fixable: false,
  },
  create(context) {
    const filePath = context.getFilePath()
    if (!ROUTES_PATH_RE.test(filePath)) return {}

    const callbacks: VisitorCallbacks = {
      Program(node: any) {
        const result = readRevalidateExport(node)
        if (result === undefined || result.status === 'value') return
        const span = revalidateSpan(node) ?? { start: node.start ?? 0, end: node.end ?? 0 }
        context.report({ message: revalidateExportProblem(result), span })
      },
    }

    return callbacks
  },
}

/** The span of the statement that exports `revalidate` (declaration or export list). */
function revalidateSpan(program: any): { start: number; end: number } | undefined {
  for (const stmt of program.body ?? []) {
    if (stmt.type !== 'ExportNamedDeclaration') continue
    const declares = stmt.declaration?.declarations?.some((d: any) => d.id?.type === 'Identifier' && d.id.name === 'revalidate')
    const lists = (stmt.specifiers ?? []).some((sp: any) => (sp.exported?.name ?? sp.exported?.value) === 'revalidate')
    if (declares || lists) return { start: stmt.start, end: stmt.end }
  }

  return undefined
}
