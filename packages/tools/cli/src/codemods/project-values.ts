/** What a value stands for when the file that has it is another one of the project. */
import { posix } from 'node:path'
import { type Ctx, moduleOf, parse } from './bindings'
import { resolved, unwrap } from './scope'
import type { ProjectFile } from './types'

type Node = import('typescript').Node
type ObjectLiteral = import('typescript').ObjectLiteralExpression

/** A node and the file it is in, whose path is `ctx.sf.fileName`. */
export interface At<N extends Node = Node> {
  ctx: Ctx
  node: N
}

export interface ProjectValues {
  file: (path: string) => Ctx
  /** What `at` stands for: `resolved`, and on through the imports from files of the project. */
  follow: (at: At) => At
  /** What an object has as `name`, also when a `...spread` brings it, as it is written there. */
  field: (at: At, name: string) => At | undefined
}

const withoutEnd = (path: string): string => path.replace(/\.[mc]?[jt]sx?$/, '').replace(/(?:^|\/)index$/, '')

/** The name of a property that is written as a name or as text. */
export const keyOf = ({ ts }: Ctx, property: Node): string | undefined => {
  const { name } = property as { name?: Node }

  return name && (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) ? name.text : undefined
}

/** `a: value` and `a`: the value. `a() {}`: the method. */
export const valueOf = ({ ts }: Ctx, property: Node): Node => {
  if (ts.isPropertyAssignment(property)) return property.initializer

  return ts.isShorthandPropertyAssignment(property) ? property.name : property
}

/** `export const name = …`, `export function name`, `export default …`: the name or the value that a statement exports. */
function declaredExport({ ts }: Ctx, st: import('typescript').Statement, name: string): Node | undefined {
  if (ts.isExportAssignment(st)) return name === 'default' ? st.expression : undefined
  const modifiers = ts.canHaveModifiers(st) ? (ts.getModifiers(st) ?? []) : []
  if (!modifiers.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) return undefined
  if (modifiers.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) return name === 'default' ? st : undefined
  const names = ts.isVariableStatement(st) ? st.declarationList.declarations.map((d) => d.name) : [(st as { name?: Node }).name]

  return names.find((id) => id !== undefined && ts.isIdentifier(id) && id.text === name)
}

export function projectValues(codemod: string, files: readonly ProjectFile[]): ProjectValues {
  const sources = new Map(files.map(({ path, source }) => [path, source]))
  const byModule = new Map(files.map(({ path }) => [withoutEnd(path), path]))
  const parsed = new Map<string, Ctx>()

  function file(path: string): Ctx {
    const known = parsed.get(path) ?? parse(codemod, sources.get(path)!, path)
    parsed.set(path, known)

    return known
  }

  /** The file that `from` means by a specifier: `./guards`, or `~/guards` when only one file can be meant. */
  function moduleFile(from: Ctx, specifier: Node | undefined): Ctx | undefined {
    const name = moduleOf(from.ts, specifier as import('typescript').Expression | undefined)
    const isRelative = name.startsWith('.')
    if (!isRelative && !/^[~@#]\//.test(name)) return undefined
    const target = withoutEnd(isRelative ? posix.join(posix.dirname(from.sf.fileName), name) : name.slice(2))
    const paths = isRelative ? [byModule.get(target)] : [...byModule].flatMap(([module, path]) => (`/${module}`.endsWith(`/${target}`) ? [path] : []))

    return paths.length === 1 && paths[0] !== undefined ? file(paths[0]) : undefined
  }

  function exported(ctx: Ctx | undefined, name: string, seen = new Set<Ctx>()): At | undefined {
    if (!ctx || seen.has(ctx)) return undefined
    seen.add(ctx)
    const { ts, sf } = ctx
    for (const st of sf.statements) {
      if (!ts.isExportDeclaration(st)) {
        const node = declaredExport(ctx, st, name)
        if (node) return { ctx, node }
        continue
      }
      const clause = st.exportClause
      const entry = clause && ts.isNamedExports(clause) ? clause.elements.find((el) => el.name.text === name) : undefined
      if (clause && !entry) continue
      const own = entry ? (entry.propertyName ?? entry.name) : undefined
      if (own && !st.moduleSpecifier) return { ctx, node: own }
      const found = exported(moduleFile(ctx, st.moduleSpecifier), own?.text ?? name, seen)
      if (found) return found
    }

    return undefined
  }

  /** One step on from what this file knows: the import, or the member of an object or of `import * as`. */
  function next({ ctx, node }: At): At | undefined {
    const { ts } = ctx
    if (ts.isImportSpecifier(node)) return exported(moduleFile(ctx, node.parent.parent.parent.moduleSpecifier), (node.propertyName ?? node.name).text)
    if (ts.isImportClause(node)) return exported(moduleFile(ctx, node.parent.moduleSpecifier), 'default')
    if (!ts.isPropertyAccessExpression(node)) return undefined
    const of = follow({ ctx, node: node.expression })

    return ts.isNamespaceImport(of.node) ? exported(moduleFile(of.ctx, of.node.parent.parent.moduleSpecifier), node.name.text) : field(of, node.name.text)
  }

  function follow(from: At): At {
    const seen = new Set<Node>()
    let at = { ctx: from.ctx, node: resolved(from.ctx, from.node) }
    for (let on = next(at); on && !seen.has(at.node); on = next(at)) {
      seen.add(at.node)
      at = { ctx: on.ctx, node: resolved(on.ctx, on.node) }
    }

    return at
  }

  function field({ ctx, node }: At, name: string): At | undefined {
    const { ts } = ctx
    const object = unwrap(ctx, node)
    if (!ts.isObjectLiteralExpression(object)) return undefined
    for (const property of (object as ObjectLiteral).properties.toReversed()) {
      if (keyOf(ctx, property) === name) return { ctx, node: valueOf(ctx, property) }
      const found = ts.isSpreadAssignment(property) ? field(follow({ ctx, node: property.expression }), name) : undefined
      if (found) return found
    }

    return undefined
  }

  return { file, follow, field }
}
