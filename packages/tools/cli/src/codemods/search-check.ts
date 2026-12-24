/** What one file shows about the check of a route's search. */
import { type Ctx, moduleOf } from './bindings'
import { declarationOf, declaredBy, resolved, unwrap } from './scope'

type Node = import('typescript').Node
type ObjectLiteral = import('typescript').ObjectLiteralExpression

const SCHEMAS = /^(?:zod|valibot|@pyreon\/validate)(?:\/|$)/

/** The library whose `parse` gives the value itself, also as `validateSearch: schema.parse`. */
const ZOD = /^zod(?:\/|$)/

/** The values that a file can show without running anything. */
type Literal = string | number | boolean | null

/**
 * What the key of a schema may be made of: types and rules of the library, no
 * code of the app. Each says whether it takes a default, because a library may
 * read a default with the rules of its key.
 */
const RULES: Record<string, (value: Literal, of: unknown) => boolean> = {
  string: (value) => typeof value === 'string',
  number: (value) => Number.isFinite(value),
  boolean: (value) => typeof value === 'boolean',
  date: () => false,
  enum: (value, list) => Array.isArray(list) && list.includes(value),
  picklist: (value, list) => Array.isArray(list) && list.includes(value),
  int: (value) => Number.isSafeInteger(value),
  min: (value, least) => typeof value === 'number' && value >= Number(least),
  max: (value, most) => typeof value === 'number' && value <= Number(most),
  positive: (value) => typeof value === 'number' && value > 0,
  nonnegative: (value) => typeof value === 'number' && value >= 0,
  trim: () => true,
}

/** The operators that give a value for any two values that are no objects. */
const OPERATORS = new Set(['&&', '||', '??', '===', '!==', '==', '!=', '<', '<=', '>', '>='])

const CONVERTS = new Set(['String', 'Number', 'Boolean', 'Array.isArray'])

/** `'a'`, `-1`, `true` and `null`; `undefined` for all that is no literal. */
function literalOf(ctx: Ctx, value: Node): Literal | undefined {
  const { ts } = ctx
  const node = unwrap(ctx, value)
  if (ts.isStringLiteralLike(node)) return node.text
  if (ts.isNumericLiteral(node)) return Number(node.text)
  if (ts.isPrefixUnaryExpression(node)) return node.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(node.operand) ? -Number(node.operand.text) : undefined
  if (node.kind === ts.SyntaxKind.NullKeyword) return null

  return node.kind === ts.SyntaxKind.TrueKeyword || (node.kind === ts.SyntaxKind.FalseKeyword ? false : undefined)
}

/** Is `node` a schema library, by the name it is imported under? */
function isLibrary(ctx: Ctx, node: Node, library: RegExp = SCHEMAS): boolean {
  const { ts } = ctx
  let at = ts.isIdentifier(node) ? declaredBy(ctx, node)?.parent : undefined
  while (at && !ts.isImportDeclaration(at) && !ts.isSourceFile(at)) at = at.parent

  return at !== undefined && ts.isImportDeclaration(at) && library.test(moduleOf(ts, at.moduleSpecifier))
}

/** `a.name(…)`: what it is called on and with. */
function callOf({ ts }: Ctx, node: Node, ...names: string[]): { name: string; on: Node; args: readonly Node[] } | undefined {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return undefined
  const { name, expression } = node.expression

  return names.includes(name.text) ? { name: name.text, on: expression, args: node.arguments } : undefined
}

/** `z.coerce.number().min(1)`: may `value` be its default? Without a `value`: is it made of `RULES` and literals only? */
function isKey(ctx: Ctx, key: Node, value?: Literal): boolean {
  const { ts } = ctx
  const rule = callOf(ctx, key, ...Object.keys(RULES))
  if (!rule) return false
  const args = rule.args.map((arg) => {
    const list = unwrap(ctx, arg)

    return ts.isArrayLiteralExpression(list) ? list.elements.map((el) => literalOf(ctx, el)) : literalOf(ctx, list)
  })
  if (args.flat().includes(undefined) || (value !== undefined && !RULES[rule.name]!(value, args[0]))) return false
  const on = ts.isPropertyAccessExpression(rule.on) && rule.on.name.text === 'coerce' ? rule.on.expression : rule.on

  return isLibrary(ctx, on) || isKey(ctx, on, value)
}

/** May the key be missing? `z.string().min(1).optional()`, `z.string().default('')`, `v.optional(v.string(), '')`. */
function isFilledKey(ctx: Ctx, value: Node): boolean {
  const filled = callOf(ctx, unwrap(ctx, value), 'optional', 'default')
  if (!filled) return false
  const [key, other] = isLibrary(ctx, filled.on) ? filled.args : [filled.on, ...filled.args]
  if (!key) return false
  if (!other) return filled.name === 'optional' && isKey(ctx, key)
  const given = literalOf(ctx, other)

  return given !== undefined && isKey(ctx, key, given)
}

/** Is `value` a schema made in this file, `z.object({ … })`, with keys that may all be missing? */
function isFilledSchema(ctx: Ctx, value: Node, library?: RegExp): boolean {
  const { ts } = ctx
  const { on, args = [] } = callOf(ctx, resolved(ctx, value), 'object') ?? {}
  const [keys, second] = args
  if (!on || !isLibrary(ctx, on, library) || !keys || second || !ts.isObjectLiteralExpression(keys)) return false

  return keys.properties.every((p) => ts.isPropertyAssignment(p) && isFilledKey(ctx, p.initializer))
}

/** What a check may name: its parameter, and the constants above. */
interface Names {
  raw: string | undefined
  constants: ReadonlySet<string>
}

/** A value that is there without running any code of the app, and is no object. */
function isValue(ctx: Ctx, value: Node, names: Names): boolean {
  const { ts } = ctx
  const node = unwrap(ctx, value)
  const all = (...nodes: readonly Node[]): boolean => nodes.every((inner) => isValue(ctx, inner, names))
  if (ts.isIdentifier(node)) return names.constants.has(node.text) || (node.text === 'undefined' && !declaredBy(ctx, node))
  if (ts.isPropertyAccessExpression(node)) return isRaw(ctx, node.expression, names)
  if (ts.isElementAccessExpression(node)) return isRaw(ctx, node.expression, names) && ts.isStringLiteral(node.argumentExpression)
  if (ts.isTypeOfExpression(node)) return all(node.expression)
  if (ts.isBinaryExpression(node)) return OPERATORS.has(node.operatorToken.getText()) && all(node.left, node.right)
  if (ts.isConditionalExpression(node)) return all(node.condition, node.whenTrue, node.whenFalse)
  if (!ts.isCallExpression(node)) return literalOf(ctx, node) !== undefined
  const callee = ts.isPropertyAccessExpression(node.expression) ? node.expression.expression : node.expression

  return CONVERTS.has(node.expression.getText()) && ts.isIdentifier(callee) && !declaredBy(ctx, callee) && all(...node.arguments)
}

function isRaw(ctx: Ctx, value: Node, { raw }: Names): boolean {
  const node = unwrap(ctx, value)

  return ctx.ts.isIdentifier(node) && node.text === raw
}

/** `{ ...raw, page: Number(raw.page) || 1 }` */
const isObjectOfValues = (ctx: Ctx, object: ObjectLiteral, names: Names): boolean =>
  object.properties.every((p) => {
    const { ts } = ctx
    if (ts.isSpreadAssignment(p)) return isRaw(ctx, p.expression, names)
    if (ts.isShorthandPropertyAssignment(p)) return isValue(ctx, p.name, names)

    return ts.isPropertyAssignment(p) && !ts.isComputedPropertyName(p.name) && isValue(ctx, p.initializer, names)
  })

/** `schema.parse(raw)`, and `schema.safeParse(raw).data ?? {}`, of a schema that takes an address without any key. */
function isParsed(ctx: Ctx, node: Node, names: Names): boolean {
  const { ts } = ctx
  const parses = (call: Node, name: string): boolean => {
    const { on, args } = callOf(ctx, call, name) ?? {}

    return on !== undefined && args?.length === 1 && isRaw(ctx, args[0]!, names) && isFilledSchema(ctx, on, ZOD)
  }
  if (!ts.isBinaryExpression(node)) return parses(node, 'parse')
  const [data, other] = [unwrap(ctx, node.left), unwrap(ctx, node.right)]
  const isData = ts.isPropertyAccessExpression(data) && data.name.text === 'data' && parses(data.expression, 'safeParse')

  return isData && node.operatorToken.getText() === '??' && ts.isObjectLiteralExpression(other) && isObjectOfValues(ctx, other, names)
}

/** `raw`, `raw: Raw`: no pattern, no default, no rest. */
const isPlain = ({ ts }: Ctx, parameter: import('typescript').ParameterDeclaration): boolean =>
  ts.isIdentifier(parameter.name) && !parameter.initializer && !parameter.dotDotDotToken

/** The value that a function gives after nothing but `const` lines, and what it may name. */
function resultOf(ctx: Ctx, fn: import('typescript').FunctionLikeDeclaration): { given: Node; names: Names } | undefined {
  const { ts } = ctx
  const [parameter, second] = fn.parameters
  if (!fn.body || fn.asteriskToken || second || (parameter && !isPlain(ctx, parameter))) return undefined
  const constants = new Set<string>()
  const names: Names = { raw: parameter?.name.getText(), constants }
  if (!ts.isBlock(fn.body)) return { given: unwrap(ctx, fn.body), names }
  const last = fn.body.statements.at(-1)
  for (const st of fn.body.statements.slice(0, -1)) {
    if (!ts.isVariableStatement(st) || (st.declarationList.flags & ts.NodeFlags.Const) === 0) return undefined
    for (const { name, initializer } of st.declarationList.declarations) {
      if (!ts.isIdentifier(name) || !initializer || !isValue(ctx, initializer, names)) return undefined
      constants.add(name.text)
    }
  }

  return last && ts.isReturnStatement(last) && last.expression ? { given: unwrap(ctx, last.expression), names } : undefined
}

/**
 * Does `check` give an object at an address without any key, for sure? A
 * closed list of forms says yes: an object of plain values after `const`
 * lines, and a schema made in this file whose keys may all be missing, itself
 * or its `parse`. Anything else is a no, however harmless it is. An async
 * check is none, and was told apart before.
 */
export function givesAlways(ctx: Ctx, check: Node): boolean {
  const { ts } = ctx
  const value = resolved(ctx, check)
  if (ts.isPropertyAccessExpression(value)) return value.name.text === 'parse' && isFilledSchema(ctx, value.expression, ZOD)
  if (!ts.isFunctionLike(value) || !('body' in value)) return isFilledSchema(ctx, value)
  const { given, names } = resultOf(ctx, value as import('typescript').FunctionLikeDeclaration) ?? {}
  if (!given || !names) return false

  return ts.isObjectLiteralExpression(given) ? isObjectOfValues(ctx, given, names) : isParsed(ctx, given, names)
}

/** Is `value` known to be nothing: `undefined`, `null`, or the name of one of them? */
export function isNone(ctx: Ctx, value: Node): boolean {
  const { ts } = ctx
  const plain = resolved(ctx, value)

  return plain.kind === ts.SyntaxKind.NullKeyword || ts.isVoidExpression(plain) || (ts.isIdentifier(plain) && plain.text === 'undefined')
}

/** Is there a check for sure, or may `value` be `undefined`: a parameter, a part of one, one branch of a condition? */
export function isThere(ctx: Ctx, value: Node, seen: ReadonlySet<Node> = new Set()): boolean {
  const { ts } = ctx
  const node = unwrap(ctx, value)
  const next = (inner: Node): boolean => !seen.has(node) && isThere(ctx, inner, new Set([...seen, node]))
  if (ts.isConditionalExpression(node)) return next(node.whenTrue) && next(node.whenFalse)
  if (ts.isBinaryExpression(node)) return node.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken && next(node.right)
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) return !ts.isOptionalChain(node) && next(node.expression)
  if (!ts.isIdentifier(node)) return node.kind !== ts.SyntaxKind.ThisKeyword && !isNone(ctx, node)
  const name = declaredBy(ctx, node)
  if (!name) return node.text !== 'undefined'
  if (ts.isBindingElement(name.parent) && name.parent.initializer) return next(name.parent.initializer)
  const at = declarationOf(ctx, name)
  if (ts.isParameter(at)) return at.name === name && at.initializer !== undefined && next(at.initializer)

  return !ts.isVariableDeclaration(at) || (at.initializer !== undefined && next(at.initializer))
}
