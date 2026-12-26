/** What a name in one file stands for. */
import { type Ctx, isDeclared, isMemberName } from './bindings'

type Node = import('typescript').Node
type Identifier = import('typescript').Identifier

/** Called at every node of the file. */
export function walk({ ts, sf }: Ctx, see: (node: Node) => void): void {
  const visit = (node: Node): void => {
    see(node)
    ts.forEachChild(node, visit)
  }
  visit(sf)
}

/** `(a)`, `a as T`, `a satisfies T` and `a!` are `a`. */
export function unwrap({ ts }: Ctx, node: Node): Node {
  let at = node
  while (ts.isParenthesizedExpression(at) || ts.isAsExpression(at) || ts.isSatisfiesExpression(at) || ts.isNonNullExpression(at)) at = at.expression

  return at
}

/** The declaration that `id`, a name in it, belongs to: a variable, a parameter, a function, an import. */
export function declarationOf({ ts }: Ctx, id: Identifier): Node {
  let at: Node = id.parent
  while (ts.isBindingElement(at) || ts.isObjectBindingPattern(at) || ts.isArrayBindingPattern(at)) at = at.parent

  return at
}

/** Where the VALUE that `id` declares can be named: the file, a function, a block. `undefined` when it declares none. */
export function scopeOf(ctx: Ctx, id: Identifier): Node | undefined {
  const { ts, sf } = ctx
  const at = declarationOf(ctx, id)
  if (ts.isImportSpecifier(at) || ts.isImportClause(at) || ts.isNamespaceImport(at)) return sf
  if (ts.isParameter(at)) return at.parent
  if (ts.isFunctionExpression(at) || ts.isClassExpression(at)) return at
  if (ts.isVariableDeclaration(at)) {
    if (!ts.isVariableDeclarationList(at.parent)) return at.parent
    let scope: Node = ts.isVariableStatement(at.parent.parent) ? at.parent.parent.parent : at.parent.parent
    // A `var` belongs to the function around it, or to the file.
    const isVar = (at.parent.flags & ts.NodeFlags.BlockScoped) === 0
    while (isVar && scope !== sf && !ts.isFunctionLike(scope) && !ts.isModuleBlock(scope)) scope = scope.parent

    return scope
  }
  const { FunctionDeclaration, ClassDeclaration, EnumDeclaration, ModuleDeclaration, ImportEqualsDeclaration } = ts.SyntaxKind

  return [FunctionDeclaration, ClassDeclaration, EnumDeclaration, ModuleDeclaration, ImportEqualsDeclaration].some((kind) => kind === at.kind) ? at.parent : undefined
}

/** The names that a file declares a value under, and where each can be named. Read once for a file. */
const declarations = new WeakMap<Node, Map<string, { name: Identifier; scope: Node }[]>>()

function declarationsOf(ctx: Ctx): Map<string, { name: Identifier; scope: Node }[]> {
  const { ts, sf } = ctx
  const known = declarations.get(sf)
  if (known) return known
  const all = new Map<string, { name: Identifier; scope: Node }[]>()
  walk(ctx, (node) => {
    if (!ts.isIdentifier(node) || !isDeclared(node) || isMemberName(ts, node)) return
    const scope = scopeOf(ctx, node)
    if (!scope) return
    const named = all.get(node.text)
    if (named) named.push({ name: node, scope })
    else all.set(node.text, [{ name: node, scope }])
  })
  declarations.set(sf, all)

  return all
}

/** The name that declares `id`, the innermost one that it can see; `undefined` for a global one. */
export function declaredBy(ctx: Ctx, id: Identifier): Identifier | undefined {
  const named = declarationsOf(ctx).get(id.text)
  for (let at: Node | undefined = named && id; at; at = at.parent) {
    const found = named!.find(({ scope }) => scope === at)
    if (found) return found.name
  }

  return undefined
}

/** `const name = value`: the name means this value everywhere. */
export const isConstant = ({ ts }: Ctx, node: Node): node is import('typescript').VariableDeclaration & { initializer: import('typescript').Expression } =>
  ts.isVariableDeclaration(node) && node.initializer !== undefined && (node.parent.flags & ts.NodeFlags.Const) !== 0

/** `value`, or what it names in this file: a function, the value of a constant, an import, a parameter. */
export function resolved(ctx: Ctx, value: Node): Node {
  const { ts } = ctx
  const seen = new Set<Node>()
  let at = unwrap(ctx, value)
  while (ts.isIdentifier(at) && !seen.has(at)) {
    seen.add(at)
    const parent = declaredBy(ctx, at)?.parent
    if (!parent) return at
    if (!isConstant(ctx, parent)) return parent
    at = unwrap(ctx, parent.initializer)
  }

  return at
}
