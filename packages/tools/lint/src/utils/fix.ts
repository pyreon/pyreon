import { visitorKeys } from 'oxc-parser'
import type { Fix } from '../types'
import { getSpan, hasJSXAttribute, isFunction, walkSubtree } from './ast'
import { type Binding, bindingsOf, countBindings } from './signal-bindings'

/**
 * Helpers for autofixes. A fix keeps what the code does, apart from the one
 * thing its rule is about. Where it cannot, the rule reports without a fix.
 */

/** The nodes around `node`, from its parent up to `root`. */
export function ancestorsOf(root: any, node: any): any[] {
  return pathTo(root, node) ?? []
}

function pathTo(from: any, node: any): any[] | null {
  if (from === node) return []
  if (from.start > node.start || from.end < node.end) return null
  for (const key of visitorKeys[from.type] ?? []) {
    for (const child of [from[key]].flat()) {
      const path = child ? pathTo(child, node) : null
      if (path) return [...path, from]
    }
  }

  return null
}

/** Where a node takes a single operand, a replacement with an operator in it needs parentheses. */
const OPERAND_KEYS: Record<string, string[]> = {
  UnaryExpression: ['argument'],
  AwaitExpression: ['argument'],
  BinaryExpression: ['left', 'right'],
  MemberExpression: ['object'],
  CallExpression: ['callee'],
  NewExpression: ['callee'],
  TaggedTemplateExpression: ['tag'],
  ClassDeclaration: ['superClass'],
  ClassExpression: ['superClass'],
  TSAsExpression: ['expression'],
  TSSatisfiesExpression: ['expression'],
  TSNonNullExpression: ['expression'],
  TSTypeAssertion: ['expression'],
}

/**
 * Put `text` in the place of the expression `node`. No fix when
 *
 * - the expression has a comment in it, which would be lost;
 * - a statement would start with `(`: without a semicolon before it, that calls
 *   the end of the line above.
 */
export function replaceExpression(source: string, root: any, node: any, text: string): Fix | null {
  const ancestors = ancestorsOf(root, node)
  const parent = ancestors[0]
  const isName = /^\w+$/.test(text)
  const isOperand = OPERAND_KEYS[parent?.type]?.some((key) => parent[key] === node)
  const replacement = isOperand && !isName ? `(${text})` : text
  const startsStatement = ancestors.some(
    (ancestor) => ancestor.type === 'ExpressionStatement' && ancestor.start === node.start,
  )
  if (startsStatement && replacement.startsWith('(')) return null
  if (/\/[/*]/.test(source.slice(node.start, node.end))) return null
  // `return(import.meta as any).env.DEV`: keep the new word apart from `return`.
  const joins = /[\w$]/.test(source[node.start - 1] ?? '') && /^[\w$]/.test(replacement)

  return { span: getSpan(node), replacement: joins ? ` ${replacement}` : replacement }
}

/** Nodes that change how an expression is written or typed, not what it is. */
const WRAPPERS = new Set([
  'ChainExpression',
  'ParenthesizedExpression',
  'TSAsExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
])

/** Does the code write to `node` or delete it, instead of reading it? */
export function isWriteTarget(root: any, node: any): boolean {
  const ancestors = ancestorsOf(root, node)
  const at = ancestors.findIndex((ancestor) => !WRAPPERS.has(ancestor.type))
  const target = at > 0 ? ancestors[at - 1] : node
  const parent = ancestors[at]
  switch (parent?.type) {
    case 'AssignmentExpression':
    case 'AssignmentPattern':
    case 'ForInStatement':
    case 'ForOfStatement':
      return parent.left === target
    case 'ArrayPattern':
    case 'RestElement':
    case 'UpdateExpression':
      return true
    case 'Property':
      return ancestors[at + 1]?.type === 'ObjectPattern' && parent.value === target
    case 'UnaryExpression':
      return parent.operator === 'delete'
  }

  return false
}

/** Global names of a value that is no function. */
const VALUES = new Set(['undefined', 'NaN', 'Infinity'])

/** A type that is a function, or that has a name: that one can be a function as well. */
const FUNCTION_OR_NAME = new Set([
  'TSCallSignatureDeclaration',
  'TSConstructSignatureDeclaration',
  'TSConstructorType',
  'TSFunctionType',
  'TSImportType',
  'TSIndexSignature',
  'TSMethodSignature',
  'TSTypeQuery',
  'TSTypeReference',
])

function canTypeFunction(type: any): boolean {
  let can = false
  walkSubtree(type, (part) => {
    if (FUNCTION_OR_NAME.has(part.type)) can = true
  })

  return can
}

/** Where a function ends to be a part of something with a type. */
const NO_TYPE_AROUND = new Set(['VariableDeclarator', 'ClassBody', 'JSXExpressionContainer', 'ExpressionStatement'])

/**
 * Does the place of a function give its parameters such a type: the variable of `const set: Setter = (next) => …`, the
 * object that it is in, an `as Setter`, the call in `useCallback<Setter>(…)`, or what the function around it returns?
 */
function isTypedFromOutside(root: any, fn: any): boolean {
  if (fn.type === 'FunctionDeclaration') return false
  for (const node of ancestorsOf(root, fn)) {
    if (node.typeArguments?.params.some(canTypeFunction)) return true
    const type = node.returnType ?? node.typeAnnotation ?? (node.id ?? node.left)?.typeAnnotation
    if (type) return canTypeFunction(type)
    if (NO_TYPE_AROUND.has(node.type)) return false
  }

  return false
}

/** Can a binding of `name` be a function? */
function canBindFunction(root: any, name: string, { node, pattern, canChange }: Binding, known: Map<string, boolean>): boolean {
  const isVariable = node.type === 'VariableDeclarator'
  if (node.type.startsWith('Import') || (!isVariable && node.id === pattern)) return true
  const target = pattern.left ?? pattern
  const isName = target.type === 'Identifier'
  const type = target.typeAnnotation
  if (type && canTypeFunction(type)) return true
  if (type && isName) return false
  if (!type && isFunction(node) && isTypedFromOutside(root, node)) return true
  if (canChange) return true
  const values = isVariable && isName && node.init ? [node.init] : []
  walkSubtree(pattern, (part) => {
    if (part.type === 'AssignmentPattern' && part.left.name === name) values.push(part.right)
  })

  return values.some((value) => canBeFunction(root, value, known))
}

/**
 * Can the value of `expression` be a function, as far as the file tells? One that is written in it, like
 * `((n) => n + 1) as Update`, or that a name in it stands for, by any of its bindings. Yes for a name of another file and
 * for a variable that can get another value. No for a parameter whose type and default say nothing of a function.
 * `known` has the answers for the names so far, also of the ones that ask in a circle.
 */
function canBeFunction(root: any, expression: any, known: Map<string, boolean> = new Map()): boolean {
  const can = (part: any): boolean => canBeFunction(root, part, known)
  if (isFunction(expression)) return true
  if (WRAPPERS.has(expression.type)) return can(expression.expression)
  switch (expression.type) {
    case 'Identifier': {
      const { name } = expression
      if (!known.has(name)) {
        known.set(name, false)
        const bindings = bindingsOf(root, name)
        known.set(name, bindings.length === 0 ? !VALUES.has(name) : bindings.some((binding) => canBindFunction(root, name, binding, known)))
      }

      return known.get(name) === true
    }
    case 'ConditionalExpression':
      return can(expression.consequent) || can(expression.alternate)
    case 'LogicalExpression':
      return can(expression.left) || can(expression.right)
    case 'SequenceExpression':
      return can(expression.expressions.at(-1))
  }

  return false
}

/** The import statement that binds `name`. */
export const importOf = (root: any, name: string): any =>
  root.body.find(
    (node: any) =>
      node.type === 'ImportDeclaration' && node.specifiers.some((specifier: any) => specifier.local.name === name),
  )

/** Pyreon's packages, without the compat layers: the names of those are the names of their framework. */
const PYREON_PACKAGE = /^@pyreon\/(?!.*-compat)/

/** Does the file import one of these exports from a package of Pyreon? */
export const importsOneOf = (root: any, names: readonly string[]): boolean =>
  root.body.some(
    (node: any) =>
      node.type === 'ImportDeclaration' &&
      PYREON_PACKAGE.test(node.source.value) &&
      node.specifiers.some((specifier: any) => names.includes(specifier.imported?.name)),
  )

/**
 * Does `name` mean Pyreon's export `name` wherever it stands in the file? That takes the import and no other binding: the
 * rules do not follow scopes. Without it a rule may report, but not change the code.
 */
export function isImportedFromPyreon(root: any, name: string): boolean {
  const statement = importOf(root, name)
  const imported = statement?.specifiers.find((specifier: any) => specifier.local.name === name).imported

  return imported?.name === name && PYREON_PACKAGE.test(statement.source.value) && countBindings(root, name) === 1
}

/**
 * Is `name` Pyreon's, as far as the file tells? A function of the file itself or
 * of another package can have the same name: in `alien-signals`, `count(5)`
 * writes. A name without a binding is a global or an auto-import: enough for a
 * report, not for a fix.
 */
export function isPyreonFunction(root: any, name: string): boolean {
  const statement = importOf(root, name)

  return statement ? PYREON_PACKAGE.test(statement.source.value) : countBindings(root, name) === 0
}

/**
 * Turn `sig(value)` into `sig.set(value)`, where `sig` is what `factory` returned. No fix when
 *
 * - the file does not import `factory` from Pyreon: a name alone is not enough to change code;
 * - the argument is not one plain value: `sig((n) => n + 1)` means `update`;
 * - the result is used: the call returns the current value, `set` returns nothing;
 * - the file binds the name again: the rules do not follow scopes, so the call
 *   can be to the other binding.
 */
export function signalWriteFix(root: any, call: any, factory: string): { fix?: Fix } {
  if (!isImportedFromPyreon(root, factory)) return {}
  const [argument, ...others] = call.arguments
  if (argument.type === 'SpreadElement' || canBeFunction(root, argument) || others.length > 0) return {}
  if (!isResultUnused(ancestorsOf(root, call), call)) return {}
  if (countBindings(root, call.callee.name) > 1) return {}

  return { fix: { span: { start: call.callee.end, end: call.callee.end }, replacement: '.set' } }
}

/** Is the result of `node` thrown away: a statement, or what an `on*` handler returns? */
function isResultUnused(ancestors: any[], node: any): boolean {
  let value = node
  for (const [i, parent] of ancestors.entries()) {
    switch (parent.type) {
      case 'ExpressionStatement':
        return true
      case 'UnaryExpression':
        return parent.operator === 'void'
      case 'ArrowFunctionExpression':
        return parent.body === value && /^on[A-Z]/.test(ancestors[i + 2]?.name?.name ?? '')
      case 'LogicalExpression':
        if (parent.left === value) return false
        break
      case 'ConditionalExpression':
        if (parent.test === value) return false
        break
      case 'ParenthesizedExpression':
        break
      default:
        return false
    }
    value = parent
  }

  return false
}

/** Is it a DOM element? A component decides itself what its props mean. */
export function isDomElement(opening: any): boolean {
  return opening?.name?.type === 'JSXIdentifier' && /^[a-z]/.test(opening.name.name)
}

/** Rename an attribute of a DOM element. No fix when the element has the new name already. */
export function renameAttributeFix(opening: any, attribute: any, name: string): { fix?: Fix } {
  if (!isDomElement(opening) || hasJSXAttribute(opening, name)) return {}

  return { fix: { span: getSpan(attribute.name), replacement: name } }
}
