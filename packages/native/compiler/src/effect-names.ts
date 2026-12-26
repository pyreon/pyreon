// What a name in the body of an effect stands for: a signal, a function with a body to go into, a store, or something that
// is not in the source. `effect-deps.ts` asks this while it follows what the effect does.

import { pluginItemScopes } from './registry-lookup'
import type { MemberEmitScope } from './emit-context'
import type { ComponentIR, DeclIR, ExprIR, ExtModuleItem, StatementIR } from './types'

export type FunctionDecl = Extract<DeclIR, { kind: 'function' }>

/** What the functions of one file can reach by name. */
export interface EffectFile {
  /** The native name of the object that holds the file's module-scope signals (`module-state.ts`). */
  readonly stateOwner: string
  readonly state: readonly DeclIR[]
  readonly functions: readonly FunctionDecl[]
  /** Its stores, models and other plugin items, with the ones it imports. */
  readonly items: readonly ExtModuleItem[]
  /** By name: the file that declares a function or an item this one imports. */
  readonly imported: ReadonlyMap<string, EffectFile>
}

/** Before a file is compiled. */
export const NO_FILE: EffectFile = { stateOwner: '', state: [], functions: [], items: [], imported: new Map() }

/** A function the walk can go into. */
export interface Callable {
  /** The IR node it is written as. */
  readonly node: object
  readonly params: readonly { readonly name: string; readonly defaultValue?: ExprIR | undefined }[]
  readonly body: readonly StatementIR[] | ExprIR
  readonly async: boolean
  /** Where the names in its body are looked up. */
  readonly names: Names
}

/** An expression a trigger can be written with, and the item it is rooted at when it is not the component's. */
export interface Place {
  readonly expr: ExprIR
  readonly item?: ExtModuleItem | undefined
}

/** What a name stands for. */
export type Bound =
  /** `open`: it may also be a function that is not known here, or no function at all. */
  | { readonly kind: 'functions'; readonly of: readonly Callable[]; readonly open: boolean }
  | { readonly kind: 'place'; readonly at: Place }
  | { readonly kind: 'state'; readonly file: EffectFile; readonly decl: Extract<DeclIR, { kind: 'signal' | 'computed' }> }

export const UNKNOWN: Bound = { kind: 'functions', of: [], open: true }

/**
 * The names of one scope: a block, a function call, a component, a file. It answers two questions: which declaration a name
 * means, and which function a parameter holds in this call. The first belongs to the resolver the whole compiler shares.
 */
export class Names {
  private readonly own = new Map<string, Bound>()

  constructor(
    private readonly outer: Names | undefined,
    /** Which call of its function it belongs to, 0 outside any, and how many calls deep that is. */
    readonly call: { readonly id: number; readonly depth: number },
  ) {}

  find(name: string): Bound | undefined {
    return this.own.get(name) ?? this.outer?.find(name)
  }

  declare(name: string, bound: Bound): void {
    this.own.set(name, bound)
  }

  /** A later write to a local: from then on it may be either function. */
  assign(name: string, bound: Bound): void {
    const was = this.own.get(name)
    if (was === undefined) this.outer?.assign(name, bound)
    else this.own.set(name, eitherOf(was, bound))
  }
}

export const OUTSIDE = { id: 0, depth: 0 }

export function eitherOf(a: Bound, b: Bound): Bound {
  const of = [a, b].flatMap((x) => (x.kind === 'functions' ? x.of : []))

  return { kind: 'functions', of, open: [a, b].some((x) => x.kind !== 'functions' || x.open) }
}

/** The names that the effects of the component `c` can use, looked up from its file. */
export class EffectNames {
  /** The component's own. */
  readonly component: Names
  private readonly ownNames: ReadonlySet<string>
  private readonly files = new Map<EffectFile, Names>()
  /** By item: the file that declares it. */
  private readonly homes = new Map<unknown, EffectFile>()
  private readonly ids = new Map<unknown, number>()

  constructor(
    private readonly c: ComponentIR,
    file: EffectFile,
  ) {
    this.ownNames = new Set([...c.decls.flatMap((d) => ('name' in d && typeof d.name === 'string' ? [d.name] : [])), ...(c.propsParamName === undefined ? [] : [c.propsParamName])])
    this.component = new Names(this.namesOfFile(file), OUTSIDE)
    const here = (name: string): Bound => ({ kind: 'place', at: { expr: { kind: 'identifier', name } } })
    // A prop the component took apart is a plain value, and a function among them has its body somewhere else.
    if (c.propsParamName === undefined) for (const p of c.props) this.component.declare(p.name, UNKNOWN)
    else this.component.declare(c.propsParamName, here(c.propsParamName))
    for (const d of c.decls) {
      if (!('name' in d) || typeof d.name !== 'string') continue
      this.component.declare(d.name, d.kind === 'function' ? { kind: 'functions', of: [this.callable(d, this.component)], open: false } : here(d.name))
    }
    // `const pick = props.big ? () => a() : () => b()` holds functions, and `const same = count` is the signal itself; any
    // other value stays a place of its own.
    for (const d of c.decls) {
      if (d.kind !== 'value') continue
      const bound = this.boundOf(d.expr, this.component)
      if (bound.kind === 'functions' ? bound.of.length > 0 : isOtherName(d.expr)) this.component.declare(d.name, bound)
    }
  }

  idOf(key: unknown): number {
    const known = this.ids.get(key)
    if (known !== undefined) return known
    this.ids.set(key, this.ids.size + 1)

    return this.ids.size
  }

  namesOfFile(of: EffectFile): Names {
    const known = this.files.get(of)
    if (known !== undefined) return known
    const names = new Names(undefined, OUTSIDE)
    this.files.set(of, names)
    for (const item of of.items) {
      if (item.external !== true) this.homes.set(item.payload, of)
      names.declare(item.name, { kind: 'place', at: { expr: { kind: 'identifier', name: item.name }, item } })
    }
    for (const decl of of.state) if (decl.kind === 'signal' || decl.kind === 'computed') names.declare(decl.name, { kind: 'state', file: of, decl })
    for (const [name, home] of of.imported) {
      const bound = this.namesOfFile(home).find(name)
      if (bound !== undefined) names.declare(name, bound)
    }
    for (const f of of.functions) names.declare(f.name, { kind: 'functions', of: [this.callable(f, names)], open: false })

    return names
  }

  /** The names an action or method sees: what its store or model declares, read through `at`, then its file's. */
  namesOfItem(item: ExtModuleItem, scope: MemberEmitScope, at: Place): Names {
    const home = this.homes.get(item.payload)
    // Two of them (`left.total()`, `right.total()`) share their functions and not their state.
    const names = new Names(home === undefined ? undefined : this.namesOfFile(home), { id: this.idOf(`item ${JSON.stringify(at.expr)}`), depth: 0 })
    for (const name of scope.leftOut ?? []) names.declare(name, UNKNOWN)
    // Behind a receiver (`self.count()`) a bare name is the file's.
    if (scope.receiver !== undefined) {
      names.declare(scope.receiver, { kind: 'place', at })

      return names
    }
    for (const d of scope.declarations) {
      if (!('name' in d) || typeof d.name !== 'string') continue
      names.declare(
        d.name,
        d.kind === 'function'
          ? { kind: 'functions', of: [this.callable(d, names)], open: false }
          : { kind: 'place', at: { ...at, expr: { kind: 'member', object: at.expr, property: d.name } } },
      )
    }

    return names
  }

  callable(f: FunctionDecl, names: Names): Callable {
    return { node: f, params: f.params, body: f.body, async: f.async === true, names }
  }

  /** What `e` stands for when it is given a name: a local, a parameter. */
  boundOf(e: ExprIR, names: Names): Bound {
    switch (e.kind) {
      case 'paren':
        return this.boundOf(e.inner, names)
      case 'arrow':
        return { kind: 'functions', of: [{ node: e, params: e.params.map((name) => ({ name })), body: e.stmts ?? e.body, async: e.async === true, names }], open: false }
      case 'ternary':
        return eitherOf(this.boundOf(e.then, names), this.boundOf(e.otherwise, names))
      case 'logical':
        return eitherOf(this.boundOf(e.left, names), this.boundOf(e.right, names))
      case 'identifier': {
        const bound = names.find(e.name)
        if (bound !== undefined) return bound
        break
      }
      default:
        break
    }
    const at = this.placeOf(e, names)

    return at === undefined ? UNKNOWN : { kind: 'place', at }
  }

  /** `e` as the component's body (or an item) can write it, or undefined when it hangs on a value only the function has. */
  placeOf(e: ExprIR, names: Names): Place | undefined {
    if (e.kind === 'paren') return this.placeOf(e.inner, names)
    if (e.kind === 'identifier') {
      const bound = names.find(e.name)
      if (bound === undefined) return this.ownNames.has(e.name) ? undefined : { expr: e }

      return bound.kind === 'place' ? bound.at : undefined
    }
    if (e.kind === 'member') {
      const at = this.placeOf(e.object, names)

      return at === undefined ? undefined : { ...at, expr: at.expr === e.object ? e : { ...e, object: at.expr } }
    }
    if (e.kind !== 'call' || e.args.length > 0) return undefined
    const at = this.placeOf(e.callee, names)

    return at === undefined ? undefined : { ...at, expr: at.expr === e.callee ? e : { ...e, callee: at.expr } }
  }

  /** The store, model or other item a place is rooted at, also through the component's `const app = useApp()`. */
  itemOf(at: Place): ExtModuleItem | undefined {
    if (at.item !== undefined) return at.item
    let root = at.expr
    while (root.kind !== 'identifier') {
      if (root.kind === 'member') root = root.object
      else if (root.kind === 'call') root = root.callee
      else return undefined
    }
    const { name } = root
    const decl = this.c.decls.find((d) => d.kind === 'value' && d.name === name)
    const held = decl?.kind === 'value' ? this.placeOf(decl.expr, this.component) : undefined

    return held === undefined || held.expr === at.expr ? undefined : this.itemOf(held)
  }

  readonly isProp = (at: Place | undefined): boolean =>
    at !== undefined && at.item === undefined && at.expr.kind === 'member' && at.expr.object.kind === 'identifier' && at.expr.object.name === this.c.propsParamName

  /** `const pick = choose(…)` in the component: whatever that call gave. */
  holdsUnknown(at: Place): boolean {
    if (at.item !== undefined || at.expr.kind !== 'identifier') return false
    const { name } = at.expr

    return this.itemOf(at) === undefined && this.c.decls.some((d) => d.kind === 'value' && d.name === name)
  }

  /** `useApp()`: the hook of a store, not one of its values. */
  readonly isItemItself = (at: Place): boolean => at.item !== undefined && at.expr.kind === 'identifier'

  /** What `at.<name>` is in the store or model `at` belongs to. */
  memberOf(at: Place, name: string): { readonly decl: DeclIR; readonly names: Names } | undefined {
    const item = this.itemOf(at)
    if (item === undefined) return undefined
    for (const scope of pluginItemScopes(item)) {
      const decl = scope.declarations.find((d) => 'name' in d && d.name === name)
      if (decl !== undefined) return { decl, names: this.namesOfItem(item, scope, at) }
    }

    return undefined
  }
}

/** `const same = count`: a second name, and no value read when the component was set up. */
function isOtherName(e: ExprIR): boolean {
  return e.kind === 'paren' ? isOtherName(e.inner) : e.kind === 'identifier'
}
