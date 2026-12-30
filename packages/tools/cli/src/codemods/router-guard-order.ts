import { type Ctx, isDeclared, isMemberName } from './bindings'
import { type At, keyOf, type ProjectValues, projectValues, valueOf } from './project-values'
import { declarationOf, declaredBy, resolved, unwrap, walk } from './scope'
import { placeAt } from './taken-from'
import type { ByHand, ProjectCodemod } from './types'
import { viewsBeside } from './views-beside'

type Node = import('typescript').Node

const ID = 'router-guard-order'
const DOCS = 'https://pyreon.dev/docs/router#guard-execution-order'

const GUARD =
  'This global guard runs before the `middleware` and the `beforeEnter` of the routes now, also for a page that one of them refuses. ' +
  'If it reads something that they write, write that in a global guard in front of this one. If it counts or marks a page, ' +
  `do that in \`afterEach\`: ${DOCS}`

const PARENT =
  'This `beforeEnter` runs before the `middleware` of the routes inside its route now. If it checks what one of them loads, ' +
  `move the check into that route, behind the step that loads it: ${DOCS}`

const left = (what: string): string =>
  `${what} is asked when the visitor leaves the layout, no longer for every page inside. To ask for every page, use a global guard: ${DOCS}`

const LEAVE = left('The `beforeLeave` of a route with `children`')
const LEAVE_HOOK = left('An `onBeforeRouteLeave` in a layout, also one in a hook or a component that a layout uses,')

const VIEW =
  'Two `<RouterView>` in one component show the same page now. If this one showed the child of the page in the first one, ' +
  'move it into the component of that page: https://pyreon.dev/docs/router#nested-routes'

const elsewhere = (places: readonly string[]): string =>
  `${places.length === 1 ? 'This router gets its options' : `${places.length} routers (${places.join(', ')}) get their options`} from elsewhere, ` +
  `read ${places.length === 1 ? 'its' : 'their'} global guards yourself: ${DOCS}`

const TEST_RUNNER = /^(?:bun:test|node:test|vitest|mocha|qunit|@jest\/globals|@?playwright\b.*)$/

/** `test.beforeEach()` of Playwright and the like. */
function isTestRunner(ctx: Ctx, node: Node): boolean {
  const { ts } = ctx
  const at = unwrap(ctx, node)
  if (!ts.isIdentifier(at)) return false
  const by = resolved(ctx, at)
  const from = ts.isImportSpecifier(by) ? by.parent.parent.parent : ts.isImportClause(by) ? by.parent : undefined

  return /^(?:test|it|describe|suite|setup|hooks|QUnit)$/.test(at.text) || (from !== undefined && ts.isStringLiteral(from.moduleSpecifier) && TEST_RUNNER.test(from.moduleSpecifier.text))
}

/** `router.beforeEach` and `router['beforeEach']`, or the name that `const { beforeEach } = router` gave it. */
function isBeforeEach(ctx: Ctx, node: Node): boolean {
  const { ts } = ctx
  if (ts.isPropertyAccessExpression(node)) return node.name.text === 'beforeEach' && !isTestRunner(ctx, node.expression)
  if (ts.isElementAccessExpression(node)) return ts.isStringLiteralLike(node.argumentExpression) && node.argumentExpression.text === 'beforeEach' && !isTestRunner(ctx, node.expression)
  const name = ts.isIdentifier(node) ? declaredBy(ctx, node) : undefined
  if (!name || name === node || !ts.isBindingElement(name.parent) || (name.parent.propertyName ?? name).getText() !== 'beforeEach') return false
  const from = declarationOf(ctx, name)

  return !ts.isVariableDeclaration(from) || !from.initializer || !isTestRunner(ctx, from.initializer)
}

/** The global guards of the file: the entries of a `beforeEach` option, and what `beforeEach()` is given. */
function globalGuards(values: ProjectValues, ctx: Ctx): At[] {
  const { ts } = ctx
  const guards: At[] = []
  walk(ctx, (node) => {
    if (ts.isObjectLiteralElement(node) && keyOf(ctx, node) === 'beforeEach') {
      const list = values.follow({ ctx, node: valueOf(ctx, node) })
      guards.push(...(ts.isArrayLiteralExpression(list.node) ? list.node.elements.map((guard) => ({ ctx: list.ctx, node: guard })) : [{ ctx, node }]))
    } else if (isBeforeEach(ctx, node)) {
      const { parent } = node
      guards.push({ ctx, node: ts.isCallExpression(parent) && parent.expression === node ? (parent.arguments[0] ?? node) : node })
    }
  })

  return guards
}

/** `createRouter(…)` of the router, not a function of the project with that name. */
function isCreateRouter({ follow }: ProjectValues, ctx: Ctx, node: Node): node is import('typescript').CallExpression {
  const { ts } = ctx
  if (!ts.isCallExpression(node)) return false
  const callee = follow({ ctx, node: node.expression }).node
  if (ts.isImportSpecifier(callee)) return (callee.propertyName ?? callee.name).text === 'createRouter'

  return (ts.isIdentifier(callee) && callee.text === 'createRouter') || (ts.isPropertyAccessExpression(callee) && callee.name.text === 'createRouter')
}

/** Are all options of a router in files of the project, so that their `beforeEach` is found there? */
function isKnown(values: ProjectValues, from: At, seen = new Set<Node>()): boolean {
  const { ctx, node } = values.follow(from)
  const { ts } = ctx
  if (seen.has(node)) return true
  seen.add(node)
  const isKnownHere = (...parts: Node[]): boolean => parts.every((part) => isKnown(values, { ctx, node: part }, seen))
  if (ts.isObjectLiteralExpression(node)) return node.properties.every((p) => (ts.isSpreadAssignment(p) ? isKnownHere(p.expression) : keyOf(ctx, p) !== undefined))
  // `...(isDev && { … })`: what is not spread is the condition.
  if (ts.isConditionalExpression(node)) return isKnownHere(node.whenTrue, node.whenFalse)
  if (ts.isBinaryExpression(node)) return node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ? isKnownHere(node.right) : isKnownHere(node.left, node.right)

  // A list of routes in the place of the options.
  return ts.isArrayLiteralExpression(node) || (ts.isIdentifier(node) && node.text === 'undefined')
}

/** Has one of these routes a `middleware`, or can that not be seen? */
function hasMiddleware(values: ProjectValues, from: At, seen = new Set<Node>()): boolean {
  const { ctx, node } = values.follow(from)
  const { ts } = ctx
  if (seen.has(node)) return false
  seen.add(node)
  if (ts.isArrayLiteralExpression(node)) return node.elements.some((el) => hasMiddleware(values, { ctx, node: ts.isSpreadElement(el) ? el.expression : el }, seen))
  if (!ts.isObjectLiteralExpression(node) || values.field({ ctx, node }, 'middleware')) return true
  const children = values.field({ ctx, node }, 'children')

  return children !== undefined && hasMiddleware(values, children, seen)
}

type Place = [at: At, message: string]

/** The steps of the routes that one file writes out. */
function routeSteps(values: ProjectValues, ctx: Ctx): Place[] {
  const found: Place[] = []
  walk(ctx, (node) => {
    if (!ctx.ts.isObjectLiteralExpression(node)) return
    const [children, enter, leave] = ['children', 'beforeEnter', 'beforeLeave'].map((name) => values.field({ ctx, node }, name))
    if (!children) return
    if (enter && hasMiddleware(values, children)) found.push([enter, PARENT])
    if (leave) found.push([leave, LEAVE])
  })

  return found
}

/** Every use of `onBeforeRouteLeave`, whatever the file calls it: which layout uses a hook or a component is not known here. */
function leaveHooks(ctx: Ctx): Node[] {
  const { ts } = ctx
  const uses: Node[] = []
  walk(ctx, (node) => {
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'onBeforeRouteLeave') uses.push(node)
    if (!ts.isIdentifier(node) || isDeclared(node) || isMemberName(ts, node)) return
    const by = resolved(ctx, node)
    if (ts.isImportSpecifier(by) && by !== node.parent && (by.propertyName ?? by.name).text === 'onBeforeRouteLeave') uses.push(node)
  })

  return uses
}

/**
 * 0.62: every navigation runs the global guards, then `middleware` and
 * `beforeEnter` of one route after the other, parent first, and asks a
 * `beforeLeave` only when its record is left. No code can be changed for that
 * without knowing what a guard reads, so this lists the places: each global
 * guard, each `beforeEnter` above a route with a `middleware`, each
 * `beforeLeave` of a route with children and each `onBeforeRouteLeave`.
 * And the second `<RouterView>` of a component: each one shows the record after
 * the one it is in, so both show the same.
 */
export const routerGuardOrder: ProjectCodemod = {
  id: ID,
  package: '@pyreon/router',
  introducedIn: '0.62.0',
  description:
    'List the global guards, which run before the steps of the routes now, each `beforeEnter` above a route with a `middleware`, each `beforeLeave` of a route with children, each `onBeforeRouteLeave`, and a second `<RouterView>` in one component.',
  matches: (p) => /\.[mc]?[jt]sx?$/.test(p) && !/\.(?:test|spec)\.[mc]?[jt]sx?$|\.d\.[mc]?ts$/.test(p),
  transformProject: (_root, files) => {
    const values = projectValues(ID, files)
    const byHand = new Map<string, { path: string } & ByHand>()
    const list = ({ ctx, node }: At, message: string): void => {
      const place = { path: ctx.sf.fileName, ...placeAt(ctx, node, message) }
      byHand.set(`${place.path}:${place.line} ${message}`, place)
    }
    const unread: At[] = []
    for (const { path, source } of files) {
      if (!/\b(?:beforeEach|beforeEnter|beforeLeave|createRouter|onBeforeRouteLeave|RouterView)\b/.test(source) || /\bfrom\s*['"]vue-router['"]/.test(source)) continue
      const ctx = values.file(path)
      for (const guard of globalGuards(values, ctx)) list(guard, GUARD)
      for (const [at, message] of routeSteps(values, ctx)) list(at, message)
      for (const node of leaveHooks(ctx)) list({ ctx, node }, LEAVE_HOOK)
      for (const node of viewsBeside(ctx)) list({ ctx, node }, VIEW)
      walk(ctx, (node) => {
        if (isCreateRouter(values, ctx, node) && node.arguments[0] && !isKnown(values, { ctx, node: node.arguments[0] })) unread.push({ ctx, node })
      })
    }
    const [first] = unread
    if (first) list(first, elsewhere(unread.map(({ ctx, node }) => `${ctx.sf.fileName}:${placeAt(ctx, node, '').line}`)))

    return { files: [], byHand: [...byHand.values()] }
  },
}
