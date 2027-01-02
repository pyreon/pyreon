/**
 * `const fmt: (n: number) => string = (n) => 'v' + n`: TypeScript gives the function the parameter types and the result
 * type of its variable. The parser reads only what is written on the function itself, so before any part of it reads
 * the tree, the types of the variable are written there. What the author wrote on the function stays.
 *
 * The same for `((n) => 'v' + n) as Fmt` and `satisfies Fmt`. A type by name is read when it is an alias of a function
 * type (a type imported from another file of the app is copied into this one before the parse). A type this file declares
 * in another way leaves the parameters without a type, which neither Swift nor Kotlin accepts: that is said here. A type
 * of a package is its plugin's to read.
 */

import type { AnyNode } from './ts-enum-shape'

/** `type Fmt = (n: number) => string` by name. */
type Aliases = ReadonlyMap<string, AnyNode>

const isFunction = (node: AnyNode | undefined): boolean => node?.type === 'ArrowFunctionExpression' || node?.type === 'FunctionExpression'

function unwrapped(node: AnyNode | undefined): AnyNode | undefined {
  let inner = node
  while (inner?.type === 'ParenthesizedExpression') inner = inner.expression as AnyNode | undefined

  return inner
}

/** The function types that `type` stands for, seen through parentheses, aliases and `| undefined`. */
function functionTypes(type: AnyNode | undefined, aliases: Aliases, seen: ReadonlySet<string> = new Set()): readonly AnyNode[] {
  switch (type?.type) {
    case 'TSFunctionType':
      return type.typeParameters ? [] : [type]
    case 'TSParenthesizedType':
      return functionTypes(type.typeAnnotation as AnyNode | undefined, aliases, seen)
    case 'TSUnionType':
      return (type.types as AnyNode[]).flatMap((t) => functionTypes(t, aliases, seen))
    case 'TSTypeReference': {
      const name = (type.typeName as AnyNode | undefined)?.name as string | undefined
      if (name === undefined || seen.has(name) || type.typeArguments) return []

      return functionTypes(aliases.get(name), aliases, new Set([...seen, name]))
    }
    default:
      return []
  }
}

/** The parameter without its default value: the node that carries the annotation. */
const bound = (param: AnyNode): AnyNode => (param.type === 'AssignmentPattern' ? (param.left as AnyNode) : param)

/**
 * Write the types of `type` onto `fn` where it has none. A function that names fewer parameters than its type takes the
 * others too: natively a call gives exactly the arguments the function declares.
 */
function annotate(fn: AnyNode, type: AnyNode): void {
  const given = type.params as AnyNode[]
  const params = fn.params as AnyNode[]
  const isRest = [...params, ...given].some((p) => p.type === 'RestElement')
  if (!isRest) {
    for (let i = params.length; i < given.length; i++) {
      params.push({ type: 'Identifier', name: `__unused${i}`, start: fn.start, end: fn.start })
    }
  }
  params.forEach((param, i) => {
    const own = bound(param)
    const from = given[i]
    if (own.type === 'RestElement' || own.typeAnnotation || !from?.typeAnnotation || from.type === 'RestElement') return
    own.typeAnnotation = from.typeAnnotation
    if (from.optional === true && own === param) own.optional = true
  })
  const result = (type.returnType as AnyNode | undefined)?.typeAnnotation as AnyNode | undefined
  if (!fn.returnType && result !== undefined && result.type !== 'TSTypePredicate') fn.returnType = type.returnType
}

const untyped = (fn: AnyNode): string[] =>
  (fn.params as AnyNode[]).flatMap((param) => {
    const own = bound(param)

    return own.type === 'Identifier' && !own.typeAnnotation && own === param ? [own.name as string] : []
  })

/** What the file declares: its aliases of plain types, and every type name. */
interface FileTypes {
  readonly aliases: Aliases
  readonly names: ReadonlySet<string>
}

/** Give every function in `program` the types of the variable (or the cast) it is written for. `unread` hears of a type that cannot be read. */
export function typeFunctionsByTheirVariable(program: AnyNode, types: FileTypes, unread: (fn: AnyNode, message: string) => void): void {
  const give = (value: AnyNode | undefined, type: AnyNode | undefined, owner: string | undefined): void => {
    const fn = unwrapped(value)
    if (fn === undefined || type === undefined || !isFunction(fn)) return
    const [known, second] = functionTypes(type, types.aliases)
    if (known !== undefined && second === undefined) return annotate(fn, known)
    const name = type.type === 'TSTypeReference' ? ((type.typeName as AnyNode | undefined)?.name as string | undefined) : undefined
    const params = second !== undefined || (name !== undefined && types.names.has(name)) ? untyped(fn) : []
    if (params.length === 0) return
    const place = owner === undefined ? 'the type written for it' : `the type of \`${owner}\``
    unread(
      fn,
      `The parameters of this function have no type natively, so the native build fails: ${place} is not one function type. Write the types on the function: \`(${params.map((p) => `${p}: …`).join(', ')}) =>\`.`,
    )
  }
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const child of node) walk(child)

      return
    }
    if (node === null || typeof node !== 'object') return
    const n = node as AnyNode
    if (n.type === 'VariableDeclarator') {
      const id = n.id as AnyNode
      give(n.init as AnyNode | undefined, (id.typeAnnotation as AnyNode | undefined)?.typeAnnotation as AnyNode | undefined, id.name as string | undefined)
    } else if (n.type === 'TSAsExpression' || n.type === 'TSSatisfiesExpression') {
      give(n.expression as AnyNode | undefined, n.typeAnnotation as AnyNode | undefined, undefined)
    }
    for (const child of Object.values(n)) if (child !== null && typeof child === 'object') walk(child)
  }
  walk(program)
}
