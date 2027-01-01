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

type Root = ExprIR | readonly StatementIR[]

/** Code, and the names its parameters bind. */
interface Code {
  readonly root: Root
  readonly params: readonly string[]
}

export interface ComponentScope {
  readonly propsParamName: string | undefined
  readonly owners: ReadonlyMap<string, ComponentReadOwner>
  /** What each `derived` declaration is made of. */
  readonly derived: ReadonlyMap<string, Code>
}

export const NO_COMPONENT_SCOPE: ComponentScope = { propsParamName: undefined, owners: new Map(), derived: new Map() }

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

/** Calls `visit` for each component value that `root` reads: the name the author wrote, its owner, and the read. */
function eachRead(root: Root, params: readonly string[], scope: ComponentScope, visit: (name: string, owner: ComponentReadOwner, read: ExprIR) => void): void {
  walkScoped(root, params, (e, isBound) => {
    const { propsParamName: props, owners } = scope
    if (e.kind === 'member' && e.object.kind === 'identifier' && e.object.name === props && !isBound(props)) {
      visit(`${props}.${e.property}`, 'prop', e)

      return true
    }
    const written = _writtenNames.get(e)
    const read = written === undefined ? e : rootOf(e)
    if (read.kind !== 'identifier') return false
    const owner = isBound(read.name) ? undefined : owners.get(read.name)
    if (owner !== undefined) visit(written ?? read.name, owner, e)

    return written !== undefined
  })
}

/** The component values `root` reads, by the name the author wrote (`props.category`, `query`), with their owner. */
export function componentReads(root: Root, params: readonly string[], scope: ComponentScope): ReadonlyMap<string, ComponentReadOwner> {
  const out = new Map<string, ComponentReadOwner>()
  eachRead(root, params, scope, (name, owner) => out.set(name, owner))

  return out
}

/**
 * The props and the values of one run that `root` reads, directly or through a computed, a function or a `const`: each
 * once, as the expression that reads it.
 */
export function followedValues(root: Root, params: readonly string[], scope: ComponentScope): readonly ExprIR[] {
  const out = new Map<string, ExprIR>()
  const seen = new Set<string>()
  const collect = (from: Root, bound: readonly string[]): void =>
    eachRead(from, bound, scope, (name, owner, read) => {
      if (owner === 'prop' || owner === 'snapshot') out.set(name, read)
      const through = owner === 'derived' && !seen.has(name) ? scope.derived.get(name) : undefined
      if (through === undefined) return
      seen.add(name)
      collect(through.root, through.params)
    })
  collect(root, params)

  return [...out.values()]
}

/** What a declaration's value is made of, when that value follows what it reads (a signal's initial value does not). */
function followed(d: DeclIR): Code | undefined {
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
  const derived = new Map<string, Code>()
  const scope: ComponentScope = { propsParamName: c.propsParamName, owners, derived }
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
      derived.set(name, value)
      changed = true
    }
  }

  return scope
}
