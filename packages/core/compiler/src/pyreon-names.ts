/**
 * Whose is a name, and does a repair keep what the code does?
 *
 * `For`, `signal` and `VNodeChild` are names in other packages too: Chakra UI and
 * Solid have a `<For>`, Vue has a `VNodeChild`, and an app can write its own
 * `signal`. A finding may go by the name, a change of the code may not. This
 * module asks what the name means at the place where it is used, and by which
 * import it came. Where the file does not say it (a name out of `./ui`, which can
 * be Pyreon's passed on; a wrapper; no declaration at all), nothing is written.
 *
 * `@pyreon/lint` parses with oxc and has the same question for its fixes in
 * `utils/fix.ts`; `write-only-pyreon-names.test.ts` in the CLI holds the two together.
 */
import ts from 'typescript'
import { LexicalScopes } from './lexical-scope'

export interface SourceOptions {
  /**
   * The source is a part of a file, such as code in a chat, and its imports can be missing. A name that it neither
   * imports nor declares is then taken for Pyreon's. In a whole file such a name can come from anywhere, so nothing that
   * goes by it is changed. Default `false`.
   */
  isExcerpt?: boolean | undefined
  /**
   * A compat layer runs the file, so the packages of its framework stand where Pyreon's would: TanStack's `useQuery`, the
   * `<For>` of Chakra UI. A finding that goes by such a name needs its import from Pyreon. Without this, the name is enough
   * for a finding: the file may be on its way to Pyreon. Default `false`.
   */
  isCompat?: boolean | undefined
}

/** Pyreon's packages, without the compat layers: the names of those are the names of their framework. */
const PYREON_PACKAGE = /^@pyreon\/(?!.*-compat)/

export class PyreonNames {
  private readonly scopes = new LexicalScopes()
  private readonly isExcerpt: boolean
  private readonly isCompat: boolean

  constructor(options: SourceOptions = {}) {
    this.isExcerpt = options.isExcerpt ?? false
    this.isCompat = options.isCompat ?? false
  }

  /** What the file itself says that `id` is. */
  declarationOf(id: ts.Identifier): ts.Identifier | undefined {
    return ts.isTypeReferenceNode(id.parent) ? this.scopes.resolveType(id) : this.scopes.resolve(id)
  }

  /** Is `id` what Pyreon exports as `name`, by its import? */
  isPyreons(id: ts.Identifier, name: string): boolean {
    const specifier = this.declarationOf(id)?.parent
    if (!specifier) return this.isExcerpt
    if (!ts.isImportSpecifier(specifier)) return false
    const { moduleSpecifier } = specifier.parent.parent.parent

    return (
      ts.isStringLiteral(moduleSpecifier) &&
      PYREON_PACKAGE.test(moduleSpecifier.text) &&
      (specifier.propertyName ?? specifier.name).text === name
    )
  }

  /** Is `id` right as it is, because it only has the name of Pyreon's `name`? */
  isAnothers(id: ts.Identifier, name: string): boolean {
    return this.isCompat && !this.isPyreons(id, name)
  }

  /** `true` for a name that only an excerpt leaves open. */
  isLeftOut(id: ts.Identifier): boolean {
    return this.isExcerpt && this.declarationOf(id) === undefined
  }
}

/** `signal` in `const count = signal(0)`, for a `count` at another place. `null` when that `count` is something else. */
export function signalFactoryOf(callee: ts.Identifier, names: PyreonNames): ts.Identifier | null {
  const declaration = names.declarationOf(callee)?.parent
  if (!declaration || !ts.isVariableDeclaration(declaration)) return null
  // Another value can go into a `let` or a `var`.
  if ((declaration.parent.flags & ts.NodeFlags.Const) === 0) return null
  const factory = declaration.initializer && ts.isCallExpression(declaration.initializer) && declaration.initializer.expression
  if (!factory || !ts.isIdentifier(factory)) return null

  return factory.text === 'signal' || factory.text === 'computed' ? factory : null
}

/** Without what changes how an expression is typed or grouped. */
function unwrap(expression: ts.Expression): ts.Expression {
  let node = expression
  while (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isTypeAssertionExpression(node)
  ) {
    node = node.expression
  }

  return node
}

const isFunction = (node: ts.Node | undefined): boolean =>
  node !== undefined && (ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node))

/** Is `value` a function, as `by` takes one? Another value can be the key of the `<For>` itself in a list. */
export function canBeKeyFunction(value: ts.Expression, names: PyreonNames): boolean {
  const node = unwrap(value)
  if (isFunction(node)) return true
  if (!ts.isIdentifier(node)) return false
  const declared = names.declarationOf(node)?.parent
  if (!declared) return names.isLeftOut(node)
  if (!ts.isVariableDeclaration(declared)) return isFunction(declared)

  return declared.initializer !== undefined && isFunction(unwrap(declared.initializer))
}

/** Does the type have a function in it, or a name? What has a name can be a function as well. */
const canTypeFunction = (node: ts.Node): boolean =>
  ts.isFunctionLike(node) ||
  ts.isTypeReferenceNode(node) ||
  ts.isTypeQueryNode(node) ||
  ts.isImportTypeNode(node) ||
  ts.forEachChild(node, (child) => canTypeFunction(child) || undefined) === true

/**
 * Does the place of a function give its parameters such a type: the variable of `const set: Setter = (next) => …`, the
 * object that it is in, an `as Setter`, the call in `useCallback<Setter>(…)`, or what the function around it returns?
 */
function isTypedFromOutside(fn: ts.Node): boolean {
  if (ts.isFunctionDeclaration(fn)) return false
  for (let node = fn.parent; !ts.isSourceFile(node); node = node.parent) {
    const { type, typeArguments } = node as ts.Node & { type?: ts.TypeNode; typeArguments?: ts.NodeArray<ts.TypeNode> }
    if (typeArguments?.some(canTypeFunction)) return true
    if (type) return canTypeFunction(type)
    if (ts.isVariableDeclaration(node) || ts.isClassLike(node) || ts.isJsxExpression(node) || ts.isExpressionStatement(node)) return false
  }

  return false
}

/** Global names of a value that is no function. */
const VALUES = new Set(['undefined', 'NaN', 'Infinity'])

/** Can what `declared` declares be a function? `known` has the answers so far, also of the ones that ask in a circle. */
function canDeclareFunction(declared: ts.Node, names: PyreonNames, known: Map<ts.Node, boolean>): boolean {
  if (!(ts.isVariableDeclaration(declared) || ts.isParameter(declared) || ts.isBindingElement(declared))) return true
  const whole = ts.isBindingElement(declared) ? ts.walkUpBindingElementsAndPatterns(declared) : declared
  if (whole.type && canTypeFunction(whole.type)) return true
  if (whole.type && whole === declared) return false
  if (ts.isParameter(whole) && !whole.type && isTypedFromOutside(whole.parent)) return true
  if (ts.isVariableDeclarationList(whole.parent) && (whole.parent.flags & ts.NodeFlags.Const) === 0) return true

  return declared.initializer !== undefined && canBeFunction(declared.initializer, names, known)
}

/**
 * Can the value of `expression` be a function, as far as the file tells? One that is written in it, like
 * `((n) => n + 1) as Update`, or that a name in it stands for. Yes for a name of another file and for a variable that can
 * get another value. No for a parameter whose type and default say nothing of a function.
 */
function canBeFunction(expression: ts.Expression, names: PyreonNames, known: Map<ts.Node, boolean> = new Map()): boolean {
  const node = unwrap(expression)
  const can = (part: ts.Expression): boolean => canBeFunction(part, names, known)
  if (isFunction(node)) return true
  if (ts.isIdentifier(node)) {
    const declared = names.declarationOf(node)?.parent
    if (!declared) return !names.isLeftOut(node) && !VALUES.has(node.text)
    if (!known.has(declared)) {
      known.set(declared, false)
      known.set(declared, canDeclareFunction(declared, names, known))
    }

    return known.get(declared) === true
  }
  if (ts.isConditionalExpression(node)) return can(node.whenTrue) || can(node.whenFalse)
  if (!ts.isBinaryExpression(node)) return false
  switch (node.operatorToken.kind) {
    case ts.SyntaxKind.CommaToken:
      return can(node.right)
    case ts.SyntaxKind.AmpersandAmpersandToken:
    case ts.SyntaxKind.BarBarToken:
    case ts.SyntaxKind.QuestionQuestionToken:
      return can(node.left) || can(node.right)
  }

  return false
}

/** Is the result of `call` thrown away: a statement, or what an `on*` handler returns? */
function isResultUnused(call: ts.CallExpression): boolean {
  let value: ts.Node = call
  for (let parent: ts.Node = call.parent; ; value = parent, parent = parent.parent) {
    if (ts.isExpressionStatement(parent) || ts.isVoidExpression(parent)) return true
    if (ts.isArrowFunction(parent)) {
      const attribute = parent.parent.parent
      return ts.isJsxExpression(parent.parent) && ts.isJsxAttribute(attribute) && /^on[A-Z]/.test(attribute.name.getText())
    }
    const isPassedOn =
      ts.isParenthesizedExpression(parent) ||
      (ts.isConditionalExpression(parent) && parent.condition !== value) ||
      (ts.isBinaryExpression(parent) && isLogical(parent.operatorToken.kind) && parent.right === value)
    if (!isPassedOn) return false
  }
}

const isLogical = (kind: ts.SyntaxKind): boolean =>
  kind === ts.SyntaxKind.AmpersandAmpersandToken ||
  kind === ts.SyntaxKind.BarBarToken ||
  kind === ts.SyntaxKind.QuestionQuestionToken

/**
 * Does `sig(value)` say no more than `sig.set(value)`? A function means `update`, a second argument or a spread is no
 * value to write, and the call returns the current value where `set` returns nothing.
 */
export function isOneValueWrite(call: ts.CallExpression, names: PyreonNames): boolean {
  const [value, ...others] = call.arguments
  if (!value || others.length > 0 || ts.isSpreadElement(value) || canBeFunction(value, names)) return false

  return !call.questionDotToken && isResultUnused(call)
}
