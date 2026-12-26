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
  readonly kind: 'function'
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

/** A list or object written in the source: `[() => a(), b]`, `{ save: () => … }`. */
export interface Holder {
  readonly kind: 'holder'
  readonly node: Extract<ExprIR, { kind: 'array' | 'object' }>
  readonly names: Names
}

/** One thing a name can stand for. */
export type Held =
  | Callable
  | Holder
  | { readonly kind: 'place'; readonly at: Place }
  | { readonly kind: 'state'; readonly file: EffectFile; readonly decl: Extract<DeclIR, { kind: 'signal' | 'computed' }> }
  /** Its body is not in the source: a function that came in, or what one answered. */
  | { readonly kind: 'unknown' }

/** What a name stands for: one of these, by a key of its own. None of them is a plain value, which nobody can call. */
export type Bound = ReadonlyMap<string, Held>

export const NOTHING: Bound = new Map()
export const UNKNOWN: Bound = new Map([['?', { kind: 'unknown' }]])

export function eitherOf(...bounds: readonly Bound[]): Bound {
  return new Map(bounds.flatMap((bound) => [...bound]))
}

/**
 * The names of one scope: a block, a function call, a component, a file. It answers two questions: which declaration a name
 * means, and what it can hold in this call. The first belongs to the resolver the whole compiler shares.
 */
export class Names {
  private readonly own = new Map<string, Bound>()

  constructor(
    private readonly outer: Names | undefined,
    /** A scope made later has a higher one. */
    readonly id: number,
    /** The functions whose calls it hangs on: the one it is a call of, and those that made the functions it was given. */
    readonly within: ReadonlySet<object>,
  ) {}

  find(name: string): Bound | undefined {
    return this.own.get(name) ?? this.outer?.find(name)
  }

  declare(name: string, bound: Bound): void {
    this.own.set(name, bound)
  }

  /** `name` can hold `bound` from now on, next to what it held. Gives the scope back when that is new for it. */
  hold(name: string, bound: Bound): Names | undefined {
    const was = this.own.get(name)
    const now = was === undefined ? bound : eitherOf(was, bound)
    this.own.set(name, now)

    return was !== undefined && now.size > was.size ? this : undefined
  }

  /** A later write to a local. */
  assign(name: string, bound: Bound): Names | undefined {
    return this.own.has(name) ? this.hold(name, bound) : this.outer?.assign(name, bound)
  }
}

/** Expressions whose value nobody can call. */
const PLAIN: ReadonlySet<ExprIR['kind']> = new Set(['literal', 'template', 'binary', 'comparison', 'update'])

/** With more calls than this in one effect, the calls of one function are no longer told apart. */
const MAX_CALLS = 200

const NO_CALL: ReadonlySet<object> = new Set()

/** The names that the effects of the component `c` can use, looked up from its file. */
export class EffectNames {
  /** The component's own. */
  readonly component: Names
  /** The id of the newest scope. */
  newest = 0
  private readonly ownNames: ReadonlySet<string>
  private readonly files = new Map<EffectFile, Names>()
  /** By item: the file that declares it. */
  private readonly homes = new Map<unknown, EffectFile>()
  private readonly ids = new Map<unknown, number>()
  /** Scopes that are met again: of a block, a call, a store. */
  private readonly scopes = new Map<string, Names>()
  private readonly itemScopes = new Map<ExtModuleItem, readonly MemberEmitScope[]>()
  /** By list or object: what was put into it later. */
  private readonly stored = new Map<string, Bound>()
  /** The lists and objects whose parts are being looked up: one can hold a part of itself. */
  private readonly opened = new Set<string>()
  private calls = 0

  constructor(
    private readonly c: ComponentIR,
    file: EffectFile,
  ) {
    this.ownNames = new Set([...c.decls.flatMap((d) => ('name' in d && typeof d.name === 'string' ? [d.name] : [])), ...(c.propsParamName === undefined ? [] : [c.propsParamName])])
    this.component = this.scope(this.namesOfFile(file))
    const here = (name: string): Bound => this.one({ kind: 'place', at: { expr: { kind: 'identifier', name } } })
    // A prop the component took apart is a plain value, and a function among them has its body somewhere else.
    if (c.propsParamName === undefined) for (const p of c.props) this.component.declare(p.name, UNKNOWN)
    else this.component.declare(c.propsParamName, here(c.propsParamName))
    for (const d of c.decls) {
      if (!('name' in d) || typeof d.name !== 'string') continue
      this.component.declare(d.name, d.kind === 'function' ? this.one(callable(d, this.component)) : here(d.name))
    }
    // `const pick = props.big ? a : b` stands for either signal, `const same = count` is the signal itself. Any other value
    // was read when the component was set up, and stays a place of its own.
    for (const d of c.decls) {
      if (d.kind !== 'value') continue
      const same = isOtherName(d.expr)
      const bound = same ? this.boundOf(d.expr, this.component) : this.lasting(this.boundOf(d.expr, this.component))
      const held = [...bound.values()]
      if (same || held.some((h) => h.kind === 'function' || h.kind === 'holder') || (held.length > 1 && held.some((h) => h.kind !== 'unknown'))) this.component.declare(d.name, bound)
    }
  }

  private idOf(key: unknown): number {
    const known = this.ids.get(key)
    if (known !== undefined) return known
    this.ids.set(key, this.ids.size + 1)

    return this.ids.size
  }

  /** The same thing has the same key, whoever looks it up. */
  keyOf(held: Held): string {
    switch (held.kind) {
      case 'function':
      case 'holder':
        return `${this.idOf(held.node)}@${held.names.id}`
      case 'state':
        return `s${this.idOf(held.decl)}`
      case 'place':
        return `p${held.at.item === undefined ? '' : this.idOf(held.at.item)}${JSON.stringify(held.at.expr)}`
      case 'unknown':
        return '?'
    }
  }

  private one(held: Held): Bound {
    return new Map([[this.keyOf(held), held]])
  }

  private scope(outer: Names | undefined, within = outer?.within ?? NO_CALL): Names {
    this.newest++

    return new Names(outer, this.newest, within)
  }

  private scopeBy(key: string, make: () => Names): Names {
    const known = this.scopes.get(key)
    if (known !== undefined) return known
    const made = make()
    this.scopes.set(key, made)

    return made
  }

  /** The scope of a block. A second pass through a loop meets the functions that the first one made. */
  blockIn(outer: Names, block: object): Names {
    return this.scopeBy(`block ${this.idOf(block)} ${outer.id}`, () => this.scope(outer))
  }

  /**
   * The scope of a call of `f`. Each call has one of its own, so `run(a, b)` and `run(b, a)` are told apart. A function that
   * comes back to itself, with a callback made in a call of its own, has one for all of them: there is always a new callback.
   */
  callScope(f: Callable, given: readonly Bound[]): Names {
    const from = [f.names, ...given.flatMap((bound) => [...bound.values()].flatMap((held) => (held.kind === 'function' || held.kind === 'holder' ? [held.names] : [])))]
    const again = this.calls >= MAX_CALLS || from.some((names) => names.within.has(f.node))
    const key = `call ${this.keyOf(f)}${again ? '' : `(${given.map((bound) => [...bound.keys()].join(' ')).join(',')})`}`

    return this.scopeBy(key, () => {
      this.calls++

      return this.scope(f.names, new Set([f.node, ...from.flatMap((names) => [...names.within])]))
    })
  }

  namesOfFile(of: EffectFile): Names {
    const known = this.files.get(of)
    if (known !== undefined) return known
    const names = this.scope(undefined)
    this.files.set(of, names)
    for (const item of of.items) {
      if (item.external !== true) this.homes.set(item.payload, of)
      names.declare(item.name, this.one({ kind: 'place', at: { expr: { kind: 'identifier', name: item.name }, item } }))
    }
    for (const decl of of.state) if (decl.kind === 'signal' || decl.kind === 'computed') names.declare(decl.name, this.one({ kind: 'state', file: of, decl }))
    for (const [name, home] of of.imported) {
      const bound = this.namesOfFile(home).find(name)
      if (bound !== undefined) names.declare(name, bound)
    }
    for (const f of of.functions) names.declare(f.name, this.one(callable(f, names)))

    return names
  }

  /** The names an action or method sees: what its store or model declares, read through `at`, then its file's. */
  private namesOfItem(item: ExtModuleItem, scope: MemberEmitScope, at: Place): Names {
    const home = this.homes.get(item.payload)

    // Two of them (`left.total()`, `right.total()`) share their functions and not their state.
    return this.scopeBy(`item ${this.idOf(scope)} ${this.keyOf({ kind: 'place', at })}`, () => {
      const names = this.scope(home === undefined ? undefined : this.namesOfFile(home))
      for (const name of scope.leftOut ?? []) names.declare(name, UNKNOWN)
      // Behind a receiver (`self.count()`) a bare name is the file's.
      if (scope.receiver !== undefined) {
        names.declare(scope.receiver, this.one({ kind: 'place', at }))

        return names
      }
      for (const d of scope.declarations) {
        if (!('name' in d) || typeof d.name !== 'string') continue
        names.declare(d.name, d.kind === 'function' ? this.one(callable(d, names)) : this.one({ kind: 'place', at: memberAt(at, d.name) }))
      }

      return names
    })
  }

  /** What `e` can stand for when it is given a name: a local, a parameter. */
  boundOf(e: ExprIR, names: Names): Bound {
    switch (e.kind) {
      case 'paren':
        return this.boundOf(e.inner, names)
      case 'arrow':
        return this.one({ kind: 'function', node: e, params: e.params.map((name) => ({ name })), body: e.stmts ?? e.body, async: e.async === true, names })
      case 'array':
      case 'object':
        return this.one({ kind: 'holder', node: e, names })
      case 'ternary':
        return eitherOf(this.boundOf(e.then, names), this.boundOf(e.otherwise, names))
      case 'logical':
        return eitherOf(this.boundOf(e.left, names), this.boundOf(e.right, names))
      case 'identifier':
        return names.find(e.name) ?? (this.ownNames.has(e.name) ? UNKNOWN : this.one({ kind: 'place', at: { expr: e } }))
      case 'member':
        return this.each(this.boundOf(e.object, names), (held) => this.memberOfHeld(held, e))
      case 'index':
        return this.each(this.boundOf(e.object, names), (held) => (held.kind === 'holder' ? this.partsOf(held, keyIn(e)) : UNKNOWN))
      case 'call':
        if (e.args.length > 0) return UNKNOWN

        return this.each(this.boundOf(e.callee, names), (held) =>
          held.kind === 'place' ? this.one({ kind: 'place', at: { ...held.at, expr: held.at.expr === e.callee ? e : { ...e, callee: held.at.expr } } }) : UNKNOWN,
        )
      case 'unary':
        return e.op === 'non-null' ? this.boundOf(e.argument, names) : NOTHING
      default:
        return PLAIN.has(e.kind) ? NOTHING : UNKNOWN
    }
  }

  private each(bound: Bound, of: (held: Held) => Bound): Bound {
    return eitherOf(...[...bound.values()].map(of))
  }

  private memberOfHeld(held: Held, e: Extract<ExprIR, { kind: 'member' }>): Bound {
    if (held.kind === 'holder' && held.node.kind === 'object') return this.partsOf(held, e.property)
    if (held.kind !== 'place') return UNKNOWN

    return this.one({ kind: 'place', at: { ...held.at, expr: held.at.expr === e.object ? e : { ...e, object: held.at.expr } } })
  }

  /** What is in a list or object; `name`: only what is under it. `skip` leaves fields out. */
  partsOf(held: Holder, name?: string, skip: (field: string) => boolean = () => false): Bound {
    const key = `${this.keyOf(held)} ${name ?? ''}`
    if (this.opened.has(key)) return NOTHING
    this.opened.add(key)
    const parts: Bound[] = []
    // It grows while it is walked: `all = [...all, one]` is spread into itself.
    const lists = new Map([[this.keyOf(held), held]])
    for (const [own, { node, names }] of lists) {
      const { values, spreads } = node.kind === 'array' ? inList(node.elements) : inObject(node, name, skip)
      parts.push(this.stored.get(own) ?? NOTHING, ...values.map((value) => this.lasting(this.boundOf(value, names))))
      for (const from of spreads.flatMap((spread) => [...this.boundOf(spread, names).values()])) {
        if (from.kind === 'holder') lists.set(this.keyOf(from), from)
        else parts.push(UNKNOWN)
      }
    }
    this.opened.delete(key)

    return eitherOf(...parts)
  }

  /** What a loop over `bound` meets. */
  itemsOf(bound: Bound): Bound {
    return this.each(bound, (held) => (held.kind === 'holder' ? this.partsOf(held) : UNKNOWN))
  }

  /** `bound` is put into a list or object. Gives the scope of that back when it is new for it. */
  store(into: Holder, bound: Bound): Names | undefined {
    const key = this.keyOf(into)
    const was = this.stored.get(key) ?? NOTHING
    const now = eitherOf(was, this.lasting(bound))
    this.stored.set(key, now)

    return now.size > was.size ? into.names : undefined
  }

  /** What is left of `bound` in a value that is kept: a signal and a function stay what they are, `props.size` was read. */
  private lasting(bound: Bound): Bound {
    return this.each(bound, (held) => (held.kind === 'place' && !this.isSignal(held.at) && this.functionAt(held.at) === undefined ? UNKNOWN : this.one(held)))
  }

  /** The store, model or other item a place is rooted at, also through the component's `const app = useApp()`. */
  private itemOf(at: Place): ExtModuleItem | undefined {
    if (at.item !== undefined) return at.item
    let root = at.expr
    while (root.kind !== 'identifier') {
      if (root.kind === 'member') root = root.object
      else if (root.kind === 'call') root = root.callee
      else return undefined
    }
    const { name } = root
    const decl = this.c.decls.find((d) => d.kind === 'value' && d.name === name)
    if (decl?.kind !== 'value') return undefined
    const [held] = this.boundOf(decl.expr, this.component).values()

    return held?.kind !== 'place' || held.at.expr === at.expr ? undefined : this.itemOf(held.at)
  }

  readonly isProp = (at: Place): boolean =>
    at.item === undefined && at.expr.kind === 'member' && at.expr.object.kind === 'identifier' && at.expr.object.name === this.c.propsParamName

  /** A signal or computed itself, and no value that was read from one. */
  isSignal(at: Place): boolean {
    const { expr } = at
    const decl =
      expr.kind === 'member' ? this.memberOf({ ...at, expr: expr.object }, expr.property)?.decl : expr.kind === 'identifier' && at.item === undefined ? this.c.decls.find((d) => 'name' in d && d.name === expr.name) : undefined

    return decl?.kind === 'signal' || decl?.kind === 'computed'
  }

  /** The action or method a place names. */
  functionAt(at: Place): Callable | undefined {
    if (at.expr.kind !== 'member') return undefined
    const member = this.memberOf({ ...at, expr: at.expr.object }, at.expr.property)

    return member?.decl.kind === 'function' ? callable(member.decl, member.names) : undefined
  }

  /** `const pick = choose(…)` in the component: whatever that call gave. */
  holdsUnknown(at: Place): boolean {
    if (at.item !== undefined || at.expr.kind !== 'identifier') return false
    const { name } = at.expr

    return this.itemOf(at) === undefined && this.c.decls.some((d) => d.kind === 'value' && d.name === name)
  }

  /** What `at.<name>` is in the store or model `at` belongs to. */
  memberOf(at: Place, name: string): { readonly decl: DeclIR; readonly names: Names } | undefined {
    const item = this.itemOf(at)
    if (item === undefined) return undefined
    const scopes = this.itemScopes.get(item) ?? [...pluginItemScopes(item)]
    this.itemScopes.set(item, scopes)
    for (const scope of scopes) {
      const decl = scope.declarations.find((d) => 'name' in d && d.name === name)
      if (decl !== undefined) return { decl, names: this.namesOfItem(item, scope, at) }
    }

    return undefined
  }
}

/** What is written in a list or object, and what is spread into it. */
interface Written {
  readonly values: readonly ExprIR[]
  readonly spreads: readonly ExprIR[]
}

function inList(elements: readonly ExprIR[]): Written {
  return { values: elements.filter((e) => e.kind !== 'spread'), spreads: elements.flatMap((e) => (e.kind === 'spread' ? [e.argument] : [])) }
}

function inObject(node: Extract<ExprIR, { kind: 'object' }>, name: string | undefined, skip: (field: string) => boolean): Written {
  const fields = node.fields.filter((field) => (name === undefined || field.name === name) && !skip(field.name))
  const spreads = node.spreads ?? []

  // A spread after the field replaces it, and one before it does not.
  return { values: fields.map((field) => field.value), spreads: name === undefined || fields.length === 0 ? spreads : spreads.slice(fields.at(-1)!.afterSpreads ?? 0) }
}

function callable(f: FunctionDecl, names: Names): Callable {
  return { kind: 'function', node: f, params: f.params, body: f.body, async: f.async === true, names }
}

export function memberAt(at: Place, property: string): Place {
  return { ...at, expr: { kind: 'member', object: at.expr, property } }
}

/** The name in `actions['save']`. */
function keyIn({ index }: Extract<ExprIR, { kind: 'index' }>): string | undefined {
  return index.kind === 'literal' && typeof index.value === 'string' ? index.value : undefined
}

/** `const same = count`: a second name, and no value read when the component was set up. */
function isOtherName(e: ExprIR): boolean {
  return e.kind === 'paren' ? isOtherName(e.inner) : e.kind === 'identifier'
}
