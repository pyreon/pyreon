// What a name in the body of an effect stands for: a signal, a function with a body to go into, a store, or something that
// is not in the source. `effect-deps.ts` asks this while it follows what the effect does.

import { madeIdentifier } from './binding'
import { authorsNames } from './own-names'
import { containerState, pluginItemScopes } from './registry-lookup'
import { unwrap } from './value-alias'
import type { ContainerState } from './call-lowering'
import type { MemberEmitScope } from './emit-context'
import type { StateDecl } from './module-state'
import type { ComponentIR, DeclIR, ExprIR, ExtModuleItem, StatementIR } from './types'

export type FunctionDecl = Extract<DeclIR, { kind: 'function' }>

/** What the functions of one file can reach by name. */
export interface EffectFile {
  /** The native name of the object that holds the file's module-scope signals (`module-state.ts`). */
  readonly stateOwner: string
  readonly state: readonly StateDecl[]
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

/** A container of a library (`createMachine(…)`) that is asked something. */
export interface Container {
  readonly name: string
  /** `matches` for `door.matches`; none for `door()`. */
  readonly method: string | undefined
  readonly state: ContainerState
  /** The property that stands for what it answers. */
  readonly at: Place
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
  | { readonly kind: 'state'; readonly file: EffectFile; readonly decl: StateDecl }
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

  /** `name` can hold `bound` from now on, next to what it held. Says whether that is new for it. */
  hold(name: string, bound: Bound): boolean {
    const was = this.own.get(name)
    const now = was === undefined ? bound : eitherOf(was, bound)
    this.own.set(name, now)

    return was !== undefined && now.size > was.size
  }

  /** A later write to a local. */
  assign(name: string, bound: Bound): boolean {
    return this.own.has(name) ? this.hold(name, bound) : this.outer?.assign(name, bound) === true
  }
}

/** Expressions whose value nobody can call. */
const PLAIN: ReadonlySet<ExprIR['kind']> = new Set(['literal', 'template', 'binary', 'comparison', 'unary', 'update'])

/** With more scopes than this in one effect, the calls of one function are no longer told apart. */
const MAX_SCOPES = 200

const NO_CALL: ReadonlySet<object> = new Set()

/** The names that the effects of the component `c` can use, looked up from its file. */
export class EffectNames {
  /** The component's own. */
  readonly component: Names
  /** What the component declares, by name. */
  readonly own: ReadonlyMap<string, DeclIR>
  private readonly files = new Map<EffectFile, Names>()
  /** By item: the file that declares it. */
  private readonly homes = new Map<unknown, EffectFile>()
  private readonly ids = new Map<unknown, number>()
  /** Scopes that are met again: of a block, a call, a store. */
  private readonly scopes = new Map<string, Names>()
  private readonly itemScopes = new Map<ExtModuleItem, readonly MemberEmitScope[]>()
  /** What the component's constants are handles of. */
  private readonly itemsByName = new Map<string, ExtModuleItem | undefined>()
  /** By list or object: what was put into it later. */
  private readonly stored = new Map<string, Bound>()
  /** The lists and objects whose parts are being looked up: one can hold a part of itself. */
  private readonly opened = new Set<string>()
  private made = 0

  constructor(
    private readonly c: ComponentIR,
    file: EffectFile,
  ) {
    this.own = byName(c.decls)
    this.component = this.scope(this.namesOfFile(file))
    const here = (name: string): Bound => this.place({ expr: madeIdentifier(name) })
    // A prop the component took apart is a plain value, and a function among them has its body somewhere else.
    if (c.propsParamName === undefined) for (const p of c.props) this.component.declare(p.name, UNKNOWN)
    else this.component.declare(c.propsParamName, here(c.propsParamName))
    for (const [name, d] of this.own) this.component.declare(name, d.kind === 'function' ? this.one(callable(d, this.component)) : here(name))
    // `const pick = props.big ? a : b` stands for either signal, `const same = count` is the signal itself. Any other value
    // was read when the component was set up, and stays a place of its own.
    for (const d of c.decls) {
      if (d.kind !== 'value') continue
      const same = unwrap(d.expr).kind === 'identifier'
      const bound = same ? this.boundOf(d.expr, this.component) : this.valueOf(d.expr, this.component)
      if (same || [...bound.values()].some((held) => (held.kind === 'place' ? this.isSignal(held.at) : held.kind !== 'unknown'))) this.component.declare(d.name, bound)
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

  /** What stands at a place: an action or method is the function itself. */
  place(at: Place): Bound {
    const found = this.declOf(at)

    return this.one(found?.decl.kind === 'function' ? callable(found.decl, found.names) : { kind: 'place', at })
  }

  private scope(outer: Names | undefined, within = outer?.within ?? NO_CALL): Names {
    this.made++

    return new Names(outer, this.made, within)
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
    const again = this.made >= MAX_SCOPES || from.some((names) => names.within.has(f.node))
    const key = `call ${this.keyOf(f)}${again ? '' : `(${given.map((bound) => [...bound.keys()].join(' ')).join(',')})`}`

    return this.scopeBy(key, () => this.scope(f.names, new Set([f.node, ...from.flatMap((names) => [...names.within])])))
  }

  namesOfFile(of: EffectFile): Names {
    const known = this.files.get(of)
    if (known !== undefined) return known
    const names = this.scope(undefined)
    this.files.set(of, names)
    for (const item of of.items) {
      if (item.external !== true) this.homes.set(item.payload, of)
      names.declare(item.name, this.place({ expr: madeIdentifier(item.name), item }))
    }
    for (const decl of of.state) names.declare(decl.name, this.one({ kind: 'state', file: of, decl }))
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
        names.declare(scope.receiver, this.place(at))

        return names
      }
      for (const [name, d] of byName(scope.declarations)) names.declare(name, this.one(d.kind === 'function' ? callable(d, names) : { kind: 'place', at: memberAt(at, authorsNames(name)) }))

      return names
    })
  }

  /** What `e` stands for where it is written. */
  boundOf(written: ExprIR, names: Names): Bound {
    const e = unwrap(written)
    switch (e.kind) {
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
        return names.find(e.name) ?? (this.own.has(e.name) || e.name === this.c.propsParamName ? UNKNOWN : this.place({ expr: e }))
      case 'member':
        return this.isTakenApart(e) ? UNKNOWN : this.each(this.boundOf(e.object, names), (held) => this.memberOfHeld(held, e))
      case 'index':
        return this.each(this.boundOf(e.object, names), (held) => (held.kind === 'holder' ? this.partsOf(held, keyIn(e)) : UNKNOWN))
      case 'call':
        if (e.args.length > 0) return UNKNOWN

        return this.each(this.boundOf(e.callee, names), (held) => (held.kind === 'place' ? this.place({ ...held.at, expr: { ...e, callee: held.at.expr } }) : UNKNOWN))
      default:
        return PLAIN.has(e.kind) ? NOTHING : UNKNOWN
    }
  }

  /**
   * What `e` can stand for when it is given a name: a local, a parameter. A value that was read (`props.size`, `node.next`)
   * leads to no signal and no function of the source, and `node = node.next` would never come to an end.
   */
  valueOf(e: ExprIR, names: Names): Bound {
    return this.each(this.boundOf(e, names), (held) => (held.kind === 'place' && !this.leadsOn(held.at) ? UNKNOWN : this.one(held)))
  }

  /** `props`, or a store with what is in it: `app`, `useApp().store.n`. */
  private leadsOn(at: Place): boolean {
    let root = at.expr
    let depth = 0
    for (; root.kind === 'member'; depth++) root = root.object
    if (root.kind === 'call') root = root.callee

    return root.kind === 'identifier' && depth < 4 && (depth === 0 || this.itemOf(at) !== undefined || this.containerOf(at) !== undefined)
  }

  private each(bound: Bound, of: (held: Held) => Bound): Bound {
    return eitherOf(...[...bound.values()].map(of))
  }

  private memberOfHeld(held: Held, e: Extract<ExprIR, { kind: 'member' }>): Bound {
    if (held.kind === 'holder' && held.node.kind === 'object') return this.partsOf(held, e.property)

    return held.kind === 'place' ? this.place({ ...held.at, expr: { ...e, object: held.at.expr } }) : UNKNOWN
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
      parts.push(this.stored.get(own) ?? NOTHING, ...values.map((value) => this.valueOf(value, names)))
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

  /** `bound` is put into a list or object. Says whether that is new for it. */
  store(into: Holder, bound: Bound): boolean {
    const key = this.keyOf(into)
    const was = this.stored.get(key) ?? NOTHING
    const now = eitherOf(was, bound)
    this.stored.set(key, now)

    return now.size > was.size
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
    const decl = this.own.get(name)
    if (decl?.kind !== 'value' || this.itemsByName.has(name)) return this.itemsByName.get(name)
    // Before it is looked up: `const app = app.next` is asked for itself.
    this.itemsByName.set(name, undefined)
    const [held] = this.boundOf(decl.expr, this.component).values()
    const item = held?.kind === 'place' ? this.itemOf(held.at) : undefined
    this.itemsByName.set(name, item)

    return item
  }

  readonly isProp = (at: Place): boolean =>
    at.item === undefined && at.expr.kind === 'member' && at.expr.object.kind === 'identifier' && at.expr.object.name === this.c.propsParamName

  /** `props.run`, where the author took `run` out of the props in the parameter. */
  isTakenApart(e: Extract<ExprIR, { kind: 'member' }>): boolean {
    return this.c.propsTakenApart === true && e.object.kind === 'identifier' && e.object.name === this.c.propsParamName
  }

  /** A signal or computed itself, and no value that was read from one. */
  isSignal(at: Place): boolean {
    const kind = this.declOf(at)?.decl.kind

    return kind === 'signal' || kind === 'computed'
  }

  /** The container that a call of the function at `at` asks, one of the component or of a file. */
  containerOf({ expr, item }: Place): Container | undefined {
    const [root, method] = expr.kind === 'member' ? [expr.object, expr.property] : [expr, undefined]
    if (root.kind !== 'identifier') return undefined
    const { name } = root
    const made = item ?? this.own.get(name)
    const state = made !== undefined && 'plugin' in made ? containerState(made) : undefined
    if (state === undefined) return undefined
    if (item !== undefined && this.isHidden(name)) {
      throw new Error(
        `[Pyreon] Component ${this.c.name}: effect() calls a function that reads \`${name}\` of its file, and the component calls something else \`${name}\`. ` +
          'On iOS and Android the effect finds what it depends on by its name, so give one of the two another name.',
      )
    }

    return { name, method, state, at: memberAt({ expr: root, item }, state.property) }
  }

  /** Whether the component calls something of its own `name`. A prop hides a name only when it was taken apart. */
  private isHidden(name: string): boolean {
    return this.own.has(name) || (this.c.propsParamName === undefined && this.c.props.some((p) => p.name === name))
  }

  /** `const pick = choose(…)` in the component: whatever that call gave. */
  holdsUnknown(at: Place): boolean {
    return this.declOf(at)?.decl.kind === 'value' && this.itemOf(at) === undefined
  }

  /** What declares the thing a place names: the component, or the store or model it is in. */
  declOf(at: Place): { readonly decl: DeclIR; readonly names: Names } | undefined {
    const { expr } = at
    if (expr.kind === 'identifier') {
      const decl = at.item === undefined ? this.own.get(expr.name) : undefined

      return decl && { decl, names: this.component }
    }
    const item = expr.kind === 'member' ? this.itemOf(at) : undefined
    if (expr.kind !== 'member' || item === undefined) return undefined
    const scopes = this.itemScopes.get(item) ?? pluginItemScopes(item)
    this.itemScopes.set(item, scopes)
    for (const scope of scopes) {
      // The item is read by its keys, which are the author's names.
      const decl = [...byName(scope.declarations)].find(([name]) => authorsNames(name) === expr.property)?.[1]
      if (decl !== undefined) return { decl, names: this.namesOfItem(item, scope, { ...at, expr: expr.object }) }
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

function byName(decls: readonly DeclIR[]): ReadonlyMap<string, DeclIR> {
  return new Map(decls.flatMap((d) => ('name' in d && typeof d.name === 'string' ? [[d.name, d] as const] : [])))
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
