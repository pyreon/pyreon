// The TYPE a module constant gives to `typeof X`, `(typeof X)[number]` and `keyof typeof X`, read from its initializer.
//
// `const LOCALES = ['en', 'cs'] as const; type Locale = (typeof LOCALES)[number]` is the usual way to keep a list and
// its union together, so the alias is the same native enum as `'en' | 'cs'` written out (#5017), in every spelling that
// keeps the literals: `as const`, `as const satisfies readonly string[]`, `Object.freeze([…] as const)`, parentheses,
// and a list imported from another file of the app.

import { isAbsolute, resolve } from 'node:path'
import { parseSync } from 'oxc-parser'
import type { ImportResolution } from './module-index'
import type { TypeIR } from './types'

// oxc's ESTree output, read structurally.
// oxlint-disable-next-line typescript/no-explicit-any
type Node = any

/** `init` without the layers that do not change its value, and whether one of them keeps its literal types. */
export function constInitializer(init: Node | undefined): { readonly node: Node | undefined; readonly literal: boolean } {
  let node = init
  let literal = false
  for (;;) {
    if (node?.type === 'ParenthesizedExpression' || node?.type === 'TSSatisfiesExpression') node = node.expression
    else if (node?.type === 'TSAsExpression') {
      if (node.typeAnnotation?.type !== 'TSTypeReference' || node.typeAnnotation.typeName?.name !== 'const') return { node: undefined, literal: false }
      literal = true
      node = node.expression
    } else if (frozenLiteral(node) !== undefined) node = frozenLiteral(node)
    else return { node, literal }
  }
}

/**
 * The argument of `Object.freeze(<a literal>)`. A frozen literal is the literal: nothing else holds it, and a write to
 * it throws on the web, where TypeScript already refuses it.
 */
export function frozenLiteral(call: Node | undefined): Node | undefined {
  if (call?.type !== 'CallExpression' || call.arguments?.length !== 1) return undefined
  const callee = call.callee
  if (callee?.type !== 'MemberExpression' || callee.computed === true) return undefined
  if (callee.object?.name !== 'Object' || callee.property?.name !== 'freeze') return undefined
  let inner = call.arguments[0] as Node
  while (['ParenthesizedExpression', 'TSAsExpression', 'TSSatisfiesExpression'].includes(inner?.type)) inner = inner.expression

  return inner?.type === 'ArrayExpression' || inner?.type === 'ObjectExpression' ? call.arguments[0] : undefined
}

/** The strings of a constant list that keeps its literal types, or undefined for any other initializer. */
function constStringList(init: Node | undefined): string[] | undefined {
  const { node, literal } = constInitializer(init)
  if (!literal || node?.type !== 'ArrayExpression') return undefined
  const values = ((node.elements as Node[]) ?? []).map((el) => (el?.type === 'Literal' && typeof el.value === 'string' ? (el.value as string) : undefined))

  return values.length > 0 && values.every((v) => v !== undefined) ? (values as string[]) : undefined
}

/** Every `const name = init` at the top level of `body`, exported or not. */
function constDeclarators(body: readonly Node[]): { name: string; init: Node }[] {
  return body.flatMap((node) => {
    const decl = node.type === 'ExportNamedDeclaration' ? node.declaration : node
    if (decl?.type !== 'VariableDeclaration' || decl.kind !== 'const') return []

    return (decl.declarations as Node[]).filter((d) => typeof d.id?.name === 'string').map((d) => ({ name: d.id.name as string, init: d.init as Node }))
  })
}

/** Module `const X = ['a', 'b'] as const` (exported or not): each list whose elements are all string literals. */
export function collectConstStringLists(body: readonly Node[]): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const { name, init } of constDeclarators(body)) {
    const values = constStringList(init)
    if (values !== undefined) out.set(name, values)
  }

  return out
}

/**
 * The lists `body` imports from other files of the app, by local name. Only those whose type `source` asks for
 * (`typeof X`): a file that asks for none reads no other file.
 */
export function importedConstStringLists(body: readonly Node[], source: string, filename: string | undefined, resolution: ImportResolution | undefined): Map<string, string[]> {
  const out = new Map<string, string[]>()
  const asked = new Set([...source.matchAll(/\btypeof\s+([\w$]+)/g)].map((m) => m[1]!))
  if (filename === undefined || resolution === undefined || asked.size === 0) return out
  const { index, view } = resolution
  const caller = isAbsolute(filename) ? filename : resolve(filename)
  for (const imp of body) {
    const wanted = imp.type === 'ImportDeclaration' ? (imp.specifiers as Node[]).filter((sp) => sp.type === 'ImportSpecifier' && asked.has(sp.local.name as string)) : []
    if (wanted.length === 0 || !index.isAppImport(caller, imp.source.value as string)) continue
    const mod = index.resolve(caller, imp.source.value as string)
    for (const sp of mod === undefined ? [] : wanted) {
      const found = index.resolveExport(mod!.path, (sp.imported.name ?? sp.imported.value) as string, view)
      if ('reason' in found) continue
      const lists = index.memo(`const-lists\0${view.key}\0${found.path}`, () => {
        const text = index.source(found.path, view)
        const parsed = text === undefined ? undefined : parseSync(found.path, text, { sourceType: 'module', lang: 'tsx' })

        return parsed === undefined || parsed.errors.length > 0 ? new Map<string, string[]>() : collectConstStringLists((parsed.program as Node).body as Node[])
      })
      const values = lists.get(found.name)
      if (values !== undefined) out.set(sp.local.name as string, values)
    }
  }

  return out
}

/** `X` of the type `typeof X`, seen through parentheses. */
function queriedName(type: Node | undefined): string | undefined {
  let t = type
  while (t?.type === 'TSParenthesizedType') t = t.typeAnnotation

  return t?.type === 'TSTypeQuery' ? (t.exprName?.name as string | undefined) : undefined
}

/** `X` of the type `(typeof X)[number]`. */
export function indexedListName(type: Node | undefined): string | undefined {
  return type?.type === 'TSIndexedAccessType' && type.indexType?.type === 'TSNumberKeyword' ? queriedName(type.objectType) : undefined
}

/** The string cases of `(typeof X)[number]` over a list of string literals. Undefined for any other type. */
export function indexedConstListCases(type: Node, lists: ReadonlyMap<string, readonly string[]> | undefined): string[] | undefined {
  const name = indexedListName(type)
  const cases = name === undefined ? undefined : lists?.get(name)

  return cases === undefined ? undefined : [...new Set(cases)]
}

/** The type of a constant's initializer, as wide as a native type is (a literal is its base type). */
function initializerType(init: Node | undefined): TypeIR | undefined {
  const { node } = constInitializer(init)
  if (node?.type === 'Literal') {
    if (typeof node.value === 'string') return { kind: 'string' }
    if (typeof node.value === 'boolean') return { kind: 'boolean' }

    return typeof node.value === 'number' ? { kind: 'number', ...(Number.isInteger(node.value) ? {} : { float: true as const }) } : undefined
  }
  if (node?.type !== 'ArrayExpression') return undefined
  const types = ((node.elements as Node[]) ?? []).map((el) => (el === null ? undefined : initializerType(el)))
  const first = types[0]
  if (first === undefined || first.kind === 'array' || !types.every((t) => t?.kind === first.kind)) return undefined

  return { kind: 'array', element: first.kind === 'number' && types.some((t) => t?.kind === 'number' && t.float === true) ? { kind: 'number', float: true } : first }
}

/**
 * The native type of a type that reads a module constant: `typeof X`, `(typeof X)[number]`, `(typeof X)[0]` and
 * `keyof typeof X`. Undefined for any other type, and for a constant whose initializer does not say.
 */
export function constantReadType(type: Node, constants: ReadonlyMap<string, Node> | undefined): TypeIR | undefined {
  if (type.type === 'TSTypeOperator' && type.operator === 'keyof') {
    const name = queriedName(type.typeAnnotation)
    const init = name === undefined ? undefined : constInitializer(constants?.get(name)).node

    return init?.type === 'ObjectExpression' ? { kind: 'string' } : undefined
  }
  if (type.type === 'TSTypeQuery') return initializerType(constants?.get(queriedName(type) ?? ''))
  if (type.type !== 'TSIndexedAccessType') return undefined
  const list = initializerType(constants?.get(queriedName(type.objectType) ?? ''))
  const byNumber = type.indexType?.type === 'TSNumberKeyword' || typeof type.indexType?.literal?.value === 'number'

  return list?.kind === 'array' && byNumber ? list.element : undefined
}
