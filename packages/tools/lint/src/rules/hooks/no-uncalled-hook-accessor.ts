import type { Rule, RuleContext, VisitorCallbacks } from '../../types'
import { getSpan, walkSubtree } from '../../utils/ast'

/**
 * The state of these hooks that is a value on the native targets and an accessor everywhere: `const { user } = useAuth()`
 * is a function, so `!user` is always false and `user.name` is the name of the FUNCTION.
 */
const STATE: Readonly<Record<string, readonly string[]>> = {
  useAuth: ['status', 'user', 'error', 'isAuthenticated', 'pending'],
  useBackgroundTasks: ['runs', 'lastRun'],
  useCrashReporter: ['lastCrash', 'hadCrash'],
  useGeolocation: ['latitude', 'longitude', 'accuracy', 'error', 'isTracking'],
  useMap: ['camera', 'markers', 'selectedMarkerId', 'selectedMarker'],
  usePayments: ['products', 'ownedProductIds', 'purchasing', 'error'],
  usePush: ['token', 'lastNotification', 'notifications', 'isAuthorized', 'error', 'isRegistered'],
  useWebSocket: ['lastMessage', 'messages', 'isConnected', 'error'],
}

/** What an accessor has of its own: `user.peek()` is a call on the signal, not a read of the user. */
const OF_ACCESSOR = new Set(['peek', 'subscribe', 'set', 'update', 'call', 'apply', 'bind'])

interface Bindings {
  /** `user` out of `const { user } = useAuth()`. */
  accessors: Set<string>
  /** `auth` out of `const auth = useAuth()` → the names of its state. */
  results: Map<string, readonly string[]>
}

/**
 * TypeScript reports a function in `if (user)`, `user && …` and `user ? … : …`. It says nothing about `!user`, `user || …`,
 * `user ?? …`, `while (user)`, `user === null`, a template string and `user.name`, and nothing at all in JavaScript.
 * This rule reports those places, and its fix writes the call.
 */
export const noUncalledHookAccessor: Rule = {
  meta: {
    id: 'pyreon/no-uncalled-hook-accessor',
    category: 'hooks',
    description:
      'The state of useAuth, usePush, useGeolocation, useWebSocket, usePayments, useMap, useCrashReporter and useBackgroundTasks is an accessor: test, compare and read `user()`, not `user`.',
    severity: 'error',
    fixable: true,
    schema: { exemptPaths: 'string[]' },
  },
  create(context) {
    let found: Bindings = { accessors: new Set(), results: new Map() }
    const check = (node: any): void => {
      if (isAccessor(node, found)) report(context, node)
    }

    const callbacks: VisitorCallbacks = {
      Program(node: any) {
        found = collect(node)
      },
      UnaryExpression(node: any) {
        if (node.operator === '!') check(node.argument)
      },
      LogicalExpression(node: any) {
        check(node.left)
      },
      ConditionalExpression(node: any) {
        check(node.test)
      },
      IfStatement(node: any) {
        check(node.test)
      },
      WhileStatement(node: any) {
        check(node.test)
      },
      BinaryExpression(node: any) {
        check(node.left)
        check(node.right)
      },
      TemplateLiteral(node: any) {
        for (const part of node.expressions ?? []) check(part)
      },
      MemberExpression(node: any) {
        if (node.computed || !OF_ACCESSOR.has(node.property?.name)) check(node.object)
      },
    }

    return callbacks
  },
}

function report(context: RuleContext, node: any): void {
  const span = getSpan(node)
  const text = context.getSourceText().slice(span.start, span.end)
  context.report({
    message: `\`${text}\` is an accessor, and a function is always true and never null: read it with \`${text}()\`.`,
    span,
    fix: { span, replacement: `${text}()` },
  })
}

function isAccessor(node: any, found: Bindings): boolean {
  if (node?.type === 'Identifier') return found.accessors.has(node.name)
  if (node?.type !== 'MemberExpression' || node.computed || node.object?.type !== 'Identifier') return false

  return found.results.get(node.object.name)?.includes(node.property?.name) === true
}

/** The hook a `const … = useAuth()` calls, when it is one of `@pyreon/hooks` (imported under any name). */
function collect(program: any): Bindings {
  const hooks = importedHooks(program)
  const found: Bindings = { accessors: new Set(), results: new Map() }
  if (hooks.size === 0) return found
  const other = new Set<string>()
  walkSubtree(program, (node) => {
    if (node.type !== 'VariableDeclarator') return void bindOther(node, other)
    const state = node.init?.type === 'CallExpression' ? STATE[hooks.get(node.init.callee?.name) ?? ''] : undefined
    if (state === undefined) return void addNames(node.id, other)
    if (node.id.type === 'Identifier') found.results.set(node.id.name, state)
    for (const property of node.id.type === 'ObjectPattern' ? node.id.properties : []) {
      const isState = property.type === 'Property' && state.includes(property.key?.name) && property.value?.type === 'Identifier'
      if (isState) found.accessors.add(property.value.name)
      else addNames(property.value ?? property.argument, other)
    }
  })
  // The search knows no scopes: a name something else in the file has too could be either, so it is left alone.
  for (const name of other) {
    found.accessors.delete(name)
    found.results.delete(name)
  }

  return found
}

function importedHooks(program: any): Map<string, string> {
  const hooks = new Map<string, string>()
  for (const statement of program.body ?? []) {
    if (statement.type !== 'ImportDeclaration' || statement.source?.value !== '@pyreon/hooks') continue
    for (const spec of statement.specifiers ?? []) {
      const name = spec.imported?.name
      if (name !== undefined && STATE[name] !== undefined) hooks.set(spec.local.name, name)
    }
  }

  return hooks
}

/** Function parameters, functions, classes, catch variables: every other way to bind a name. */
function bindOther(node: any, other: Set<string>): void {
  if (/^(?:FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(node.type)) {
    for (const param of node.params?.items ?? node.params ?? []) addNames(param.pattern ?? param, other)
  }
  if ((node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') && node.id) other.add(node.id.name)
  if (node.type === 'CatchClause') addNames(node.param, other)
}

function addNames(pattern: any, out: Set<string>): void {
  if (!pattern) return
  if (pattern.type === 'Identifier') out.add(pattern.name)
  if (pattern.type === 'AssignmentPattern') addNames(pattern.left, out)
  if (pattern.type === 'RestElement') addNames(pattern.argument, out)
  if (pattern.type === 'ArrayPattern') for (const element of pattern.elements ?? []) addNames(element, out)
  if (pattern.type === 'ObjectPattern') for (const p of pattern.properties ?? []) addNames(p.value ?? p.argument, out)
}
