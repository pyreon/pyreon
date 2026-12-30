/**
 * What an expression reads from the component around it (`ComponentInfo.reads`).
 *
 * A lowering that moves a callback out of the component's body (into a stored property's initializer on SwiftUI, a
 * `remember` block on Compose) must know this: there the callback does not see the component's CURRENT values, and the
 * result either does not build or keeps the first value it saw.
 *
 * Names are resolved by scope (`walkScoped`), not by spelling alone, and reported as the author wrote them: a
 * destructure is lowered to a container (`__pyDestr0.value`) or to a nameless declaration, so the parser records the
 * names it bound (`recordPatternNames`) and the name each read was written with (`recordWrittenName`).
 */
import { ownName } from './own-names'
import { walkScoped } from './scope-resolve'
import { irSideTable } from './source-location'
import type { ComponentIR, DeclIR, ExprIR, StatementIR } from './types'

/**
 * Who owns a value an expression reads:
 * - `prop`: a prop;
 * - `snapshot`: a declaration Compose reads as a plain value each time the component runs (a route param, the colour
 *   scheme), so code that outlives one run keeps the first value;
 * - `derived`: a computed, function or `const` that follows one of those, directly or through another one;
 * - `local`: any other declaration of the component's body;
 * - `hidden`: a MODULE value a prop of the same name hides natively, where props are read by their bare name.
 */
export type ComponentReadOwner = 'prop' | 'snapshot' | 'derived' | 'local' | 'hidden'

export interface ComponentScope {
  readonly propsParamName: string | undefined
  readonly owners: ReadonlyMap<string, ComponentReadOwner>
}

export const NO_COMPONENT_SCOPE: ComponentScope = { propsParamName: undefined, owners: new Map() }

/** The names a declaration's pattern binds (`const { id } = useParams()`), where the declaration has none of its own. */
const _patternNames = irSideTable(new WeakMap<object, readonly string[]>())

/** The name the author wrote for a read that lowered to a container's field. */
const _writtenNames = irSideTable(new WeakMap<object, string>())

export function recordPatternNames(decl: object, names: readonly string[]): void {
  _patternNames.set(decl, names)
}

export function recordWrittenName<T extends object>(read: T, name: string): T {
  _writtenNames.set(read, name)

  return read
}

/** The innermost value a chain of reads starts from: `__pyDestr0` in `__pyDestr0.a[1]`. */
function rootOf(e: ExprIR): ExprIR {
  if (e.kind === 'member' || e.kind === 'index') return rootOf(e.object)

  return e.kind === 'call' ? rootOf(e.callee) : e
}

/** The component values `root` reads, by the name the author wrote (`props.category`, `query`), with their owner. */
export function componentReads(
  root: ExprIR | readonly StatementIR[],
  params: readonly string[],
  scope: ComponentScope,
): ReadonlyMap<string, ComponentReadOwner> {
  const out = new Map<string, ComponentReadOwner>()
  walkScoped(root, params, (e, isBound) => {
    const { propsParamName: props, owners } = scope
    if (e.kind === 'member' && e.object.kind === 'identifier' && e.object.name === props && !isBound(props)) {
      out.set(`${props}.${e.property}`, 'prop')

      return true
    }
    const written = _writtenNames.get(e)
    const read = written === undefined ? e : rootOf(e)
    if (read.kind !== 'identifier') return false
    const owner = isBound(read.name) ? undefined : owners.get(read.name)
    if (owner !== undefined) out.set(written ?? read.name, owner)

    return written !== undefined
  })

  return out
}

/** What a declaration's value is made of, when that value follows what it reads (a signal's initial value does not). */
function followed(d: DeclIR): { root: ExprIR | readonly StatementIR[]; params: readonly string[] } | undefined {
  if (d.kind === 'function') return { root: d.body, params: d.params.map((p) => p.name) }
  if (d.kind === 'value') return { root: d.expr, params: [] }
  if (d.kind === 'computed') return { root: d.expr ?? d.body ?? [], params: [] }

  return undefined
}

/** The names `d` binds in the component's body. */
function namesOf(d: DeclIR): readonly string[] {
  const { name } = d as { name?: unknown }

  return [...(_patternNames.get(d) ?? []), ...(typeof name === 'string' ? [name] : [])]
}

/** The names `c` owns and who owns each; a body-level declaration hides a destructured prop of the same name, as in JS. */
export function componentScope(c: ComponentIR, isSnapshot: (d: DeclIR) => boolean): ComponentScope {
  const owners = new Map<string, ComponentReadOwner>()
  for (const { name } of c.props) {
    if (c.propsParamName === undefined) owners.set(name, 'prop')
    // The module's value may be an own name, which native code writes as the prop's.
    else for (const hidden of [name, ownName(name, true)]) owners.set(hidden, 'hidden')
  }
  if (c.propsParamName !== undefined) owners.set(c.propsParamName, 'prop')
  for (const d of c.decls) for (const name of namesOf(d)) owners.set(name, isSnapshot(d) ? 'snapshot' : 'local')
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
