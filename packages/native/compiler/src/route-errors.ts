// Whether a value is an error that a handler caught, or is made of one. A package's function that is given it reports the
// error (`captureException(e)`): it does not decide who sees the page, as `signIn()` in the same handler can.

import { isFunctionNode, namesBoundBy } from './request-scope'
import { writtenCall } from './route-calls'
import { attributeValue } from './route-props'
import { appOf, declaredAt, givenLater, identityOf, isSame, list, plainValue, readName, resultsOf, type AnyNode, type Reached, type RouteSource } from './route-source'
import { valueOf } from './route-value'

/** The calls that code in question makes, of those that run a function or are given it. */
type CallsOf = (fn: AnyNode, file: RouteSource) => readonly Reached[]

/** Two functions of one text are two handlers, so the place counts too. */
const handlerKey = (it: Reached): string => `${identityOf(it)}\0${it.node.start}`

/** The functions an app gives a promise or a boundary for what fails; an entry goes with the facts of its app. */
const handlers = new WeakMap<object, ReadonlySet<string>>()

/** The place of a promise's error handler among the arguments: `catch(f)`, `then(done, f)`. */
const HANDLER_AT: ReadonlyMap<string, number> = new Map([['catch', 0], ['then', 1]])

const handlerOf = (call: AnyNode): AnyNode | undefined => {
  const callee = plainValue(call.callee as AnyNode)!

  return callee.type === 'MemberExpression' ? list(call.arguments)[HANDLER_AT.get(readName(callee) ?? '') ?? -1] : undefined
}

function handlersOf(file: RouteSource): ReadonlySet<string> {
  const app = appOf(file)
  let known = handlers.get(app)
  if (known !== undefined) return known
  const given = app.calls.map(({ node, file: from }) => ({ value: handlerOf(node), from }))
  for (const { node, file: from } of app.elements) {
    const { name, attributes } = node.openingElement as AnyNode
    if ((name as AnyNode).name !== 'ErrorBoundary') continue
    for (const at of list(attributes)) if ((at.name as { name?: unknown } | undefined)?.name === 'fallback') given.push({ value: attributeValue(at), from })
  }
  handlers.set(app, (known = new Set(given.flatMap(({ value, from }) => (value === undefined ? [] : (valueOf(value, from) ?? []).map(handlerKey))))))

  return known
}

/** Whether `value` is a caught error, or an expression made of one: `e`, `{ cause: e }`, `new Error(String(e))`. */
export function isCaught(value: AnyNode | null | undefined, file: RouteSource, callsOf: CallsOf, seen = new Set<AnyNode>()): boolean {
  const node = plainValue(value)
  if (node === undefined || seen.has(node)) return false
  seen.add(node)
  const some = (parts: readonly (AnyNode | null | undefined)[]): boolean => parts.some((part) => isCaught(part, file, callsOf, seen))
  switch (node.type) {
    case 'Identifier':
      return isCaughtVariable(node, file, callsOf, seen)
    case 'MemberExpression':
      return some([node.object as AnyNode])
    case 'ObjectExpression':
      return some(list(node.properties).map((p) => (p.value ?? p.argument) as AnyNode))
    case 'ArrayExpression':
      return some(list(node.elements))
    case 'TemplateLiteral':
      return some(list(node.expressions))
    case 'BinaryExpression':
      return some([node.left as AnyNode, node.right as AnyNode])
    case 'CallExpression':
    case 'NewExpression':
      return some(list(node.arguments))
    default:
      return some(resultsOf(node) ?? [])
  }
}

function isCaughtVariable(node: AnyNode, file: RouteSource, callsOf: CallsOf, seen: Set<AnyNode>): boolean {
  const name = node.name as string
  const own = declaredAt(name, node, file)
  if (own === undefined) return false
  if (!own.parameter) {
    const init = own.node.init as AnyNode | null | undefined
    const given = [...(init == null ? [] : [init]), ...givenLater(name, file).flatMap(({ target, value }) => (declaredAt(name, target, file)?.node === own.node ? [value] : []))]

    return given.length > 0 && given.every((value) => isCaught(value, file, callsOf, seen))
  }

  return !isFunctionNode(own.node) || isCaughtParameter(own.node, name, file, callsOf, seen)
}

/** Whether everything that runs `fn` gives its parameter an error. */
function isCaughtParameter(fn: AnyNode, name: string, file: RouteSource, callsOf: CallsOf, seen: Set<AnyNode>): boolean {
  const index = list(fn.params).findIndex((p) => namesBoundBy(p).has(name))
  const isIt = (value: AnyNode, from: RouteSource): boolean => valueOf(value, from)?.some((it) => it.made === undefined && isSame(it, { node: fn, file })) === true
  let isGiven = index === 0 && handlersOf(file).has(handlerKey({ node: fn, file }))
  for (const { node: call, file: from } of callsOf(fn, file)) {
    const { args } = writtenCall(call)
    const handler = handlerOf(call)
    if (handler !== undefined && isIt(handler, from)) continue
    // Given to something else, it can be called with anything.
    if (args.some((arg) => isIt(arg, from)) || !isCaught(args[index], from, callsOf, seen)) return false
    isGiven = true
  }

  return isGiven
}
