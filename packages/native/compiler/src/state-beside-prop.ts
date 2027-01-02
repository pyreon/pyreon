/**
 * The state and the functions of a component beside a prop of their name, in Swift.
 *
 * ```tsx
 * function Name(props: { value: string }) {
 *   const value = signal(props.value)
 * ```
 *
 * On the web the two never meet: one is `value`, the other `props.value`. A component is a `struct` in Swift, and a prop, a
 * signal, a computed, a function and what a hook gives are all members of it, so there are two members `value` and the file
 * does not build. What the component declares steps aside: it is `value_` in Swift. The prop keeps its name, because other
 * files pass it (`Name(value: …)`).
 *
 * A constant that holds a plain value is no member. It is a `let` of the code that reads it and hides the prop there, which
 * the emitter knows (`self.value`), so it keeps its name. Kotlin writes a prop as a parameter and the rest as locals of the
 * function: the nearer one hides the other, and both keep their names.
 */
import type { ParsedNames } from './binding-resolve'
import { FUNCTIONS, type Declaration } from './name-table'
import { nativeNames, steppedAside } from './own-names'
import { unwrapTypeLayers } from './plugin-ast'

// oxc's ESTree output, read structurally.
// oxlint-disable-next-line typescript/no-explicit-any
type Node = any

const HOOK = /^use[A-Z0-9]/

/** A timer's id is state: the component starts the timer once. */
const TIMERS: ReadonlySet<string> = new Set(['setTimeout', 'setInterval'])

/**
 * Give what the component with the body `body` declares beside one of `props` a name of its own, wherever the file has it.
 * `isKnown` says whether a function is one that the compiler or a plugin lowers. The answer has each name with its new one.
 */
export function stepAsideForProps(body: readonly Node[], props: readonly string[], names: ParsedNames, isKnown: (name: string) => boolean): ReadonlyMap<string, string> {
  const taken = new Set(props)
  const renamed = new Map<string, string>()
  const members = body.flatMap((statement) => membersOf(statement, names, isKnown)).filter((id) => taken.has(nativeNames(id.name)))
  if (members.length === 0) return renamed

  const declarations = new Map<Node, Declaration>([...names.table.declarations.keys()].map((d) => [d.id, d]))
  for (const { id } of declarations.values()) taken.add(nativeNames(id.name))
  for (const id of members) {
    const declaration = declarations.get(id)
    if (declaration === undefined) continue
    const { name } = id as { name: string }
    let times = 1
    while (taken.has(nativeNames(steppedAside(name, times)))) times++
    const own = steppedAside(name, times)
    taken.add(nativeNames(own))
    renamed.set(name, own)
    names.rename(declaration, own)
  }

  return renamed
}

/** The names that `statement` declares and Swift writes as members of the struct. */
function membersOf(statement: Node, names: ParsedNames, isKnown: (name: string) => boolean): Node[] {
  if (statement.type === 'FunctionDeclaration') return [statement.id]
  if (statement.type !== 'VariableDeclaration') return []

  return statement.declarations.flatMap(({ id, init }: Node): Node[] => {
    // A part of what a hook gives can be a member (`const { id } = useParams()`).
    if (id.type !== 'Identifier') return namesIn(id)

    return statement.kind === 'const' && isPlainValue(unwrapTypeLayers(init), names, isKnown) ? [] : [id]
  })
}

/** The names that a pattern declares. */
function namesIn(pattern: Node): Node[] {
  switch (pattern?.type) {
    case 'Identifier':
      return [pattern]
    case 'ArrayPattern':
      return pattern.elements.flatMap(namesIn)
    case 'ObjectPattern':
      return pattern.properties.flatMap((property: Node) => namesIn(property.argument ?? property.value))
    case 'AssignmentPattern':
      return namesIn(pattern.left)
    case 'RestElement':
      return namesIn(pattern.argument)
    default:
      return []
  }
}

/** Whether a constant holds a plain value: no function, no collection, and nothing that a hook or a function of the framework gives. */
function isPlainValue(init: Node, names: ParsedNames, isKnown: (name: string) => boolean): boolean {
  if (init === undefined || init === null) return true
  // A `new Set(…)` or `new Map(…)` can be changed, and the component keeps it then.
  if (FUNCTIONS.has(init.type) || init.type === 'NewExpression') return false
  if (init.type !== 'CallExpression') return true
  const { callee } = init
  if (callee.type === 'MemberExpression') return !HOOK.test(callee.property.name ?? '')
  if (callee.type !== 'Identifier') return true
  const { name } = callee as { name: string }
  if (HOOK.test(name) || TIMERS.has(name) || isKnown(name)) return false
  const declaration = names.table.at(callee)

  return declaration === null || declaration === undefined || names.meaning(declaration).kind !== 'package'
}
