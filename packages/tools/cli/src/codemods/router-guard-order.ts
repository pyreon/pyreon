import { type Ctx, isMemberName, moduleOf, parse } from './bindings'
import { declaredBy, isConstant, resolved, unwrap, walk } from './scope'
import { placeAt } from './taken-from'
import type { ByHand, ProjectCodemod, ProjectFile } from './types'
import { viewsBeside } from './views-beside'

type Node = import('typescript').Node
type ObjectLiteral = import('typescript').ObjectLiteralExpression

const ID = 'router-guard-order'
const DOCS = 'https://pyreon.dev/docs/router#guard-execution-order'

const GUARD =
  'This global guard runs before the `middleware` and the `beforeEnter` of the routes now. If it reads something that one of them writes, ' +
  `write that in a global guard in front of this one: ${DOCS}`

const LEAVE =
  'The `beforeLeave` of a route with `children` is asked when the visitor leaves all of them, no longer for every page inside. ' +
  `To ask for every page, use a global guard: ${DOCS}`

const VIEW =
  'Two `<RouterView>` in one component show the same page now. If this one showed the child of the page in the first one, ' +
  'move it into the component of that page: https://pyreon.dev/docs/router#nested-routes'

const propertyOf = ({ ts }: Ctx, object: ObjectLiteral, name: string): Node | undefined =>
  object.properties.find((p) => p.name !== undefined && ts.isIdentifier(p.name) && p.name.text === name)

/** `useRouter()`, `createRouter(…)`, or something that is called a router. */
function isRouter(ctx: Ctx, node: Node): boolean {
  const { ts } = ctx
  const at = unwrap(ctx, node)
  if (ts.isCallExpression(at)) return ts.isIdentifier(at.expression) && /^(?:use|create|getActive)Router$/.test(at.expression.text)
  if (ts.isPropertyAccessExpression(at)) return /router$/i.test(at.name.text)

  return ts.isIdentifier(at) && (/router$/i.test(at.text) || (resolved(ctx, at) !== at && isRouter(ctx, resolved(ctx, at))))
}

const SAFE_GLOBALS = new Set(['undefined', 'Boolean', 'String', 'Number', 'Array', 'Object', 'Math', 'Promise', 'URL', 'URLSearchParams', 'console'])

/** A guard that is written out here and asks only about its routes and about constants: `(to) => to.path !== '/admin'`. */
function readsNoState(ctx: Ctx, guard: Node): boolean {
  const { ts } = ctx
  const fn = resolved(ctx, guard)
  if (!ts.isArrowFunction(fn) && !ts.isFunctionExpression(fn) && !ts.isFunctionDeclaration(fn)) return false
  let isPure = true
  const visit = (node: Node): void => {
    if (ts.isTypeNode(node)) return
    if (ts.isIdentifier(node) && node !== fn.name && !isMemberName(ts, node)) {
      const name = declaredBy(ctx, node)
      const isOwn = name !== undefined && name.getStart(ctx.sf) >= fn.getStart(ctx.sf) && name.getEnd() <= fn.getEnd()
      if (!isOwn && !(name === undefined ? SAFE_GLOBALS.has(node.text) : isPlainValue(ctx, name.parent))) isPure = false
    }
    ts.forEachChild(node, visit)
  }
  visit(fn)

  return isPure
}

/** `const PUBLIC = ['/login']`: text, a number, a pattern, or a list of them. */
function isPlainValue(ctx: Ctx, declaration: Node): boolean {
  const { ts } = ctx
  const isPlain = (value: Node): boolean => {
    const at = unwrap(ctx, value)

    return ts.isStringLiteralLike(at) || ts.isNumericLiteral(at) || ts.isRegularExpressionLiteral(at) || (ts.isArrayLiteralExpression(at) && at.elements.every(isPlain))
  }

  return isConstant(ctx, declaration) && isPlain(declaration.initializer)
}

/** Every global guard of the file: the elements of a `beforeEach` option, and what `router.beforeEach()` is given. */
function globalGuards(ctx: Ctx): Node[] {
  const { ts } = ctx
  const guards: Node[] = []
  walk(ctx, (node) => {
    if (!ts.isCallExpression(node)) return
    const [first] = node.arguments
    if (!first) return
    const callee = node.expression
    if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'beforeEach' && isRouter(ctx, callee.expression)) guards.push(first)
    if (!ts.isIdentifier(callee) || callee.text !== 'createRouter') return
    const options = resolved(ctx, first)
    const option = ts.isObjectLiteralExpression(options) ? propertyOf(ctx, options, 'beforeEach') : undefined
    if (!option) return
    const list = resolved(ctx, ts.isPropertyAssignment(option) ? option.initializer : (option as import('typescript').ShorthandPropertyAssignment).name)
    guards.push(...(ts.isArrayLiteralExpression(list) ? list.elements : [option]))
  })

  return guards
}

interface Found {
  hasRouteStep: boolean
  guards: ByHand[]
  leaves: ByHand[]
  views: ByHand[]
}

function read({ path, source }: ProjectFile): Found {
  const ctx = parse(ID, source, path)
  const { ts, sf } = ctx
  // The `guard` of a route file of zero is a `beforeEnter`.
  let hasRouteStep = /(?:^|\/)routes\//.test(path) && /^export\s+(?:const|let|async\s+function|function)\s+guard\b/m.test(source)
  const leaves: ByHand[] = []
  walk(ctx, (node) => {
    if (!ts.isObjectLiteralExpression(node) || !propertyOf(ctx, node, 'path')) return
    if (propertyOf(ctx, node, 'middleware') || propertyOf(ctx, node, 'beforeEnter')) hasRouteStep = true
    const leave = propertyOf(ctx, node, 'beforeLeave')
    if (leave && propertyOf(ctx, node, 'children')) leaves.push(placeAt(ctx, leave, LEAVE))
  })
  const usesRouter = sf.statements.some((st) => ts.isImportDeclaration(st) && /^@pyreon\/(?:router|zero)/.test(moduleOf(ts, st.moduleSpecifier)))
  const guards = usesRouter || /router/i.test(source) ? globalGuards(ctx).filter((guard) => !readsNoState(ctx, guard)) : []

  return { hasRouteStep, leaves, guards: guards.map((guard) => placeAt(ctx, guard, GUARD)), views: usesRouter ? viewsBeside(ctx).map((view) => placeAt(ctx, view, VIEW)) : [] }
}

/**
 * 0.62: every navigation runs the global guards before the `middleware` and
 * `beforeEnter` of the routes, and asks a `beforeLeave` only when its record
 * is left. No code can be changed for that without knowing what a guard reads,
 * so this lists the places: each global guard that reads anything but its
 * routes, in a project whose routes have steps of their own, and each
 * `beforeLeave` of a route with children. And the second `<RouterView>` of a
 * component: each one shows the record after the one it is in, so both show
 * the same.
 */
export const routerGuardOrder: ProjectCodemod = {
  id: ID,
  package: '@pyreon/router',
  introducedIn: '0.62.0',
  description: 'List the global guards that read state, which run before the steps of the routes now, each `beforeLeave` of a route with children, and a second `<RouterView>` in one component.',
  matches: (p) => /\.[mc]?[jt]sx?$/.test(p) && !/\.(?:test|spec)\.[mc]?[jt]sx?$|\.d\.[mc]?ts$/.test(p),
  transformProject: (_root, files) => {
    const found = files
      .filter(({ source }) => /\b(?:beforeEach|beforeEnter|middleware|beforeLeave|guard|RouterView)\b/.test(source))
      .map((file) => ({ path: file.path, ...read(file) }))
    const hasRouteStep = found.some((file) => file.hasRouteStep)

    return {
      files: [],
      byHand: found.flatMap(({ path, guards, leaves, views }) => [...(hasRouteStep ? guards : []), ...leaves, ...views].map((place) => ({ path, ...place }))),
    }
  },
}
