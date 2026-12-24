import type { Rule, VisitorCallbacks } from '../../types'
import { getSpan } from '../../utils/ast'
import { extractImportInfo } from '../../utils/imports'
import { isProjectDependency } from '../../utils/project-deps'

/**
 * Opt-in, dependency-gated `@pyreon/router` best-practice rule.
 *
 * Hand-parsing the query string with `new URLSearchParams(...)` inside
 * a routed component goes past the `search` of the route: `useSearch()`
 * reads what that schema or function made of the address, typed, checked
 * and reactive, and a URL cell (`useUrlState(search)` of
 * `@pyreon/url-state`) writes a key of it. The manual
 * `new URLSearchParams(location.search).get('page')` path is stringly
 * typed, not reactive, and unchecked.
 *
 * Conservative, zero-false-positive shape: fires ONLY on a literal
 * `new URLSearchParams(` construction in a file that ALSO imports from
 * `@pyreon/router`. Anything else (a bare `URLSearchParams` reference,
 * a non-router file, a `.get()` on an existing instance) is left alone
 * — the router import is the proof the file is router-aware, so the
 * suggestion is always applicable.
 *
 * Stays completely silent in projects that don't depend on
 * `@pyreon/router` (no noise, no config).
 */
export const preferTypedSearchParams: Rule = {
  meta: {
    id: 'pyreon/prefer-typed-search-params',
    category: 'router',
    description:
      'In @pyreon/router projects, declare the `search` of the route and read it with useSearch() instead of constructing URLSearchParams manually.',
    severity: 'info',
    requiresDependency: '@pyreon/router',
    fixable: false,
    optIn: true,
    schema: { exemptPaths: 'string[]' },
  },
  create(context) {

    if (!isProjectDependency(context.getFilePath(), '@pyreon/router')) {
      return {}
    }

    let importsRouter = false

    const callbacks: VisitorCallbacks = {
      ImportDeclaration(node: any) {
        const info = extractImportInfo(node)
        if (info && info.source === '@pyreon/router') {
          importsRouter = true
        }
      },
      NewExpression(node: any) {
        if (!importsRouter) return
        const callee = node.callee
        if (
          !callee ||
          callee.type !== 'Identifier' ||
          callee.name !== 'URLSearchParams'
        ) {
          return
        }

        context.report({
          message:
            'Manual `new URLSearchParams(...)` in a routed file — declare the keys in the `search` of the route and read them with `useSearch()` from @pyreon/router: typed, checked and reactive. To write one, use `useUrlState(search)` from @pyreon/url-state.',
          span: getSpan(node),
        })
      },
    }
    return callbacks
  },
}
