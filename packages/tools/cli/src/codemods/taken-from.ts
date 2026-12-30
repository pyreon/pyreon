import { type Ctx, moduleOf } from './bindings'
import { walk } from './scope'
import type { ByHand } from './types'

type Node = import('typescript').Node

/** A place where a file gets an export of a module. */
export interface Taken {
  name: string
  node: Node
  /** `import { name }` and `export { name } from`; `zero.name`; `const { name } = zero` and `zero['name']`. */
  by: 'name' | 'member' | 'key'
}

/** Where the file gets one of `names` from one of `modules`, also through `import * as zero`, `await import(…)` and `require(…)`. */
export function takenFrom(ctx: Ctx, modules: ReadonlySet<string>, names: ReadonlySet<string>): Taken[] {
  const { ts, sf } = ctx
  const found: Taken[] = []
  const namespaces = new Set<string>()
  const see = (name: string | undefined, node: Node, by: Taken['by']): void => {
    if (name !== undefined && names.has(name)) found.push({ name, node, by })
  }
  for (const st of sf.statements) {
    if (!(ts.isImportDeclaration(st) || ts.isExportDeclaration(st)) || !modules.has(moduleOf(ts, st.moduleSpecifier))) continue
    const named = ts.isImportDeclaration(st) ? st.importClause?.namedBindings : st.exportClause
    if (named === undefined) continue
    if (ts.isNamespaceImport(named)) namespaces.add(named.name.text)
    else if (!ts.isNamespaceExport(named)) for (const el of named.elements) see((el.propertyName ?? el.name).text, el, 'name')
  }
  const isModule = (node: Node | undefined): boolean => {
    if (node === undefined) return false
    if (ts.isAwaitExpression(node) || ts.isParenthesizedExpression(node)) return isModule(node.expression)
    if (ts.isCallExpression(node)) {
      const { expression: by } = node

      return (by.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(by) && by.text === 'require')) && modules.has(moduleOf(ts, node.arguments[0]))
    }

    return ts.isIdentifier(node) && namespaces.has(node.text)
  }
  walk(ctx, (node) => {
    if (ts.isPropertyAccessExpression(node) && isModule(node.expression)) see(node.name.text, node, 'member')
    if (ts.isQualifiedName(node) && isModule(node.left)) see(node.right.text, node, 'member')
    if (ts.isElementAccessExpression(node) && isModule(node.expression) && ts.isStringLiteralLike(node.argumentExpression)) see(node.argumentExpression.text, node, 'key')
    if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name) && isModule(node.initializer)) {
      for (const el of node.name.elements) {
        const key = el.propertyName ?? el.name
        if (ts.isIdentifier(key)) see(key.text, el, 'key')
      }
    }
  })

  return found
}

/** What to do at `node`, for the list that `pyreon upgrade` prints. */
export const placeAt = ({ sf }: Ctx, node: Node, message: string): ByHand => ({ line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1, message })
