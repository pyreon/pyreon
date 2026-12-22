/**
 * What an expression reads from the component around it (`ComponentInfo.reads`).
 *
 * A lowering that moves a callback out of the component's body (into a stored property's initializer on SwiftUI, a
 * `remember` block on Compose) must know this: there the callback does not see the component's CURRENT values, and the
 * result either does not build or keeps the first value it saw.
 *
 * The walk is by scope, not by name alone: a callback parameter, a `let` and a loop variable hide a component name of
 * the same spelling inside their own scope only. A `props.x` read is told from a bare `x`, which beside a props
 * PARAMETER is a module-scope name.
 */
import type { ComponentIR, DeclIR, ExprIR, StatementIR } from './types'

/**
 * Who owns a value an expression reads: a prop; a body-level computed, function or `const` that FOLLOWS a prop, directly
 * or through another one; or any other body-level declaration.
 */
export type ComponentReadOwner = 'prop' | 'derived' | 'local'

export interface ComponentScope {
  readonly propsParamName: string | undefined
  readonly owners: ReadonlyMap<string, ComponentReadOwner>
}

export const NO_COMPONENT_SCOPE: ComponentScope = { propsParamName: undefined, owners: new Map() }

interface IrNode {
  readonly kind?: string
  readonly name?: string
  readonly item?: string
  readonly property?: string
  readonly object?: IrNode
  readonly params?: readonly unknown[]
  readonly catchParam?: string
}

/** The names a statement list declares for itself. */
const declaredBy = (list: readonly unknown[]): string[] =>
  (list as readonly IrNode[]).flatMap((s) => ((s?.kind === 'let' || s?.kind === 'declare') && s.name !== undefined ? [s.name] : []))

const withNames = (bound: ReadonlySet<string>, names: readonly string[]): ReadonlySet<string> =>
  names.length === 0 ? bound : new Set([...bound, ...names])

/** The names `node` binds for everything inside it. */
function boundInside(node: IrNode): string[] {
  if (node.kind === 'arrow') return (node.params ?? []) as string[]
  if ((node.kind === 'for-of' || node.kind === 'for-range') && node.item !== undefined) return [node.item]
  if (node.kind === 'try' && node.catchParam !== undefined) return [node.catchParam]

  return []
}

/** The component values `root` reads, by the name the author wrote (`props.category`, `query`), with their owner. */
export function componentReads(
  root: ExprIR | readonly StatementIR[],
  params: readonly string[],
  scope: ComponentScope,
): ReadonlyMap<string, ComponentReadOwner> {
  const out = new Map<string, ComponentReadOwner>()
  const visit = (n: unknown, bound: ReadonlySet<string>): void => {
    if (n === null || typeof n !== 'object') return
    if (Array.isArray(n)) {
      const inner = withNames(bound, declaredBy(n))
      for (const child of n) visit(child, inner)

      return
    }
    const node = n as IrNode
    const props = scope.propsParamName
    if (node.kind === 'member' && node.object?.kind === 'identifier' && node.object.name === props && props !== undefined && !bound.has(props)) {
      out.set(`${props}.${node.property ?? ''}`, 'prop')

      return
    }
    if (node.kind === 'identifier' && node.name !== undefined) {
      const owner = bound.has(node.name) ? undefined : scope.owners.get(node.name)
      if (owner !== undefined) out.set(node.name, owner)

      return
    }
    const inner = withNames(bound, boundInside(node))
    for (const child of Object.values(node)) visit(child, inner)
  }
  visit(root, new Set(params))

  return out
}

/** What a declaration's value is made of, when that value follows what it reads (a signal's initial value does not). */
function followed(d: DeclIR): { root: ExprIR | readonly StatementIR[]; params: readonly string[] } | undefined {
  if (d.kind === 'function') return { root: d.body, params: d.params.map((p) => p.name) }
  if (d.kind === 'value') return { root: d.expr, params: [] }
  if (d.kind === 'computed') return { root: d.expr ?? d.body ?? [], params: [] }

  return undefined
}

/** The names `c` owns and who owns each; a body-level declaration hides a destructured prop of the same name, as in JS. */
export function componentScope(c: ComponentIR): ComponentScope {
  const owners = new Map<string, ComponentReadOwner>()
  if (c.propsParamName === undefined) for (const p of c.props) owners.set(p.name, 'prop')
  else owners.set(c.propsParamName, 'prop')
  for (const d of c.decls) {
    const { name } = d as { name?: unknown }
    if (typeof name === 'string') owners.set(name, 'local')
  }
  const scope: ComponentScope = { propsParamName: c.propsParamName, owners }
  // To a fixed point: a computed over a computed over a prop follows the prop, in whatever order they are written.
  for (let changed = true; changed; ) {
    changed = false
    for (const d of c.decls) {
      const value = followed(d)
      if (value === undefined) continue
      const { name } = d as { name: string }
      if (owners.get(name) !== 'local') continue
      if ([...componentReads(value.root, value.params, scope).values()].every((o) => o === 'local')) continue
      owners.set(name, 'derived')
      changed = true
    }
  }

  return scope
}
