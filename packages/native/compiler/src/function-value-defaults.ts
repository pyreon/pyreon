// A helper with a defaulted (or optional) parameter taken as a VALUE (`const f = hidden`) and then called without that
// argument (`f()`): on the web the call fills the default; natively a function value (a Swift closure, a Kotlin
// function reference) keeps no defaults, so the call does not build on either target. Named here, from the source,
// rather than left to swiftc / kotlinc. Both names are found by scope: another `f` of the file is another function.

import { declarationsAround, declarationsOf, declaredIn, scopesOf } from './request-scope'

type Node = { readonly type?: string; readonly [key: string]: unknown }
type AstNode = Node & { readonly type: string }
type Identifier = AstNode & { readonly name: string }
type Program = { readonly body: readonly unknown[] }

const isNode = (v: unknown): v is Node => typeof v === 'object' && v !== null && typeof (v as Node).type === 'string'

function walk(node: unknown, visit: (n: Node) => void): void {
  if (Array.isArray(node)) {
    for (const c of node) walk(c, visit)
    return
  }
  if (!isNode(node)) return
  visit(node)
  for (const [k, v] of Object.entries(node)) if (k !== 'parent' && typeof v === 'object' && v !== null) walk(v, visit)
}

/** Whether `n` is a `function` with a defaulted or optional parameter. */
const hasDefaults = (n: Node): boolean => n.type === 'FunctionDeclaration' && paramsOf(n).some((p) => p.type === 'AssignmentPattern' || p.optional === true)

const paramsOf = (fn: Node): readonly Node[] => (fn.params as Node[] | undefined) ?? []

const isNamed = (n: unknown): n is Identifier => isNode(n) && n.type === 'Identifier'

/** What declares a name where `id` reads it: a function, or the declarator of a constant. A parameter declares no value. */
function declarationFinder(program: Program): (id: Identifier) => Node | undefined {
  const module = { ...program, type: 'Program' }
  const scopes = scopesOf(module)
  const top = declarationsOf(program.body as readonly AstNode[])

  return (id) => {
    const own = scopes === undefined ? declarationsAround(module, id).get(id.name) : declaredIn(scopes, id.name, id)
    if (own === undefined) return top.get(id.name)

    return own.parameter ? undefined : own.node
  }
}

/** Throws a named error for a call through a function value of a defaulted helper that leaves an argument out. */
export function refuseDefaultsDroppedByFunctionValue(program: Program): void {
  const helpers = new Set([...declarationsOf(program.body as readonly AstNode[])].flatMap(([name, n]) => (hasDefaults(n) ? [name] : [])))
  if (helpers.size === 0) return
  const calls: { readonly callee: Identifier; readonly given: number }[] = []
  const aliases = new Set<unknown>()
  walk(program.body, (n) => {
    if (n.type === 'VariableDeclarator' && isNamed(n.id) && isNamed(n.init) && helpers.has(n.init.name)) aliases.add(n.id.name)
    if (n.type === 'CallExpression' && isNamed(n.callee)) calls.push({ callee: n.callee, given: ((n.arguments as unknown[] | undefined) ?? []).length })
  })
  if (aliases.size === 0) return
  const declarationOf = declarationFinder(program)
  for (const { callee, given } of calls) {
    const alias = aliases.has(callee.name) ? declarationOf(callee) : undefined
    if (alias?.type !== 'VariableDeclarator' || !isNamed(alias.id) || !isNamed(alias.init)) continue
    const fn = declarationOf(alias.init)
    const takes = fn !== undefined && hasDefaults(fn) ? paramsOf(fn).length : 0
    if (given >= takes) continue
    const helper = alias.init.name
    throw new Error(
      `[Pyreon] \`${callee.name}(…)\` calls \`${helper}\` through a function value with ${given} of its ${takes} arguments. On the web the call fills \`${helper}\`'s defaults; natively a function value (a Swift closure, a Kotlin function reference) keeps no defaults, so the call does not build on iOS or Android. ` +
        `Call \`${helper}\` by its name, or pass every argument.`,
    )
  }
}
