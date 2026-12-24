// The re-run triggers of a lowered `effect(fn)`.
//
// One rule for both targets: a trigger is what the effect reads WHILE IT RUNS ITSELF. On the web an effect tracks what it
// read during its last run. Natively that tracking does not exist for a component's state (SwiftUI `@State` is not
// Observation-tracked; Compose snapshot reads are, but only inside composition), so the reads are found in the source.
//
// The walk below goes through the body in the order the web runs it, and INTO every function it calls: one of the effect,
// of the component, of the file, of another file, an action of a store or a method of a model, and a callback handed to a
// function that calls it at once. It does not go into a function that is only written down, kept, returned (the cleanup)
// or handed to something that calls it later (`setTimeout`, `.then`, an event listener), nor past the first `await` of an
// `async` function, nor into `untrack(…)` and `.peek()`: the web does not track those reads either.
//
// Two limits, both documented in docs/src/content/docs/multiplatform.md:
// - The triggers are a SUPERSET of the web's: a read behind a branch that did not run counts too. The body then evaluates
//   its own conditions with current values, so a guarded effect does the same thing; only work done before the guard can
//   run more often than on the web.
// - A function whose body is not in the source (one the component gets as a prop) cannot be looked into. When the effect
//   uses its answer, that is a warning.

import { forEachChildExpr } from './expr-walk'
import { pluginItemScopes } from './registry-lookup'
import type { MemberEmitScope } from './emit-context'
import type { ComponentIR, DeclIR, ExprIR, ExtModuleItem, StatementIR } from './types'

type FunctionDecl = Extract<DeclIR, { kind: 'function' }>
type CallIR = Extract<ExprIR, { kind: 'call' }>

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

/** One reactive value an effect reads or writes, as its read. */
export type EffectRead =
  /** Written as the component's own body can write it: `count()`, `app.store.n()`, `props.x`. */
  | { readonly kind: 'expr'; readonly expr: ExprIR }
  /** Rooted at an item of a file (`useApp().store.n()`), which the component need not name itself. */
  | { readonly kind: 'item'; readonly item: ExtModuleItem; readonly expr: CallIR }
  /** A module-scope signal or computed. */
  | { readonly kind: 'state'; readonly file: EffectFile; readonly decl: Extract<DeclIR, { kind: 'signal' | 'computed' }> }

/** What one effect does while it runs itself. */
export interface EffectUse {
  /** In the order the web reads them, duplicates included; the emitters dedupe. */
  readonly reads: EffectRead[]
  /** What the computeds among them are made of: a write to one of these changes a read. */
  readonly inside: EffectRead[]
  readonly writes: EffectRead[]
  /** The calls whose answer it uses and whose function is not known here. */
  readonly unseen: string[]
}

/** These run what they are given later, or track it on their own. */
const LATER_FUNCTIONS: ReadonlySet<string> = new Set([
  'setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask', 'requestAnimationFrame', 'requestIdleCallback', 'nextTick',
  'onMount', 'onUnmount', 'onCleanup', 'effect', 'watch',
])
const LATER_METHODS: ReadonlySet<string> = new Set(['then', 'catch', 'finally', 'addEventListener', 'addListener', 'subscribe'])
/** These drop what the function they call answers. */
const DROPS_ANSWER: ReadonlySet<string> = new Set(['batch', 'forEach'])

/** A function the walk can go into. */
interface Callable {
  /** The IR node it is written as. */
  readonly node: object
  readonly params: readonly { readonly name: string; readonly defaultValue?: ExprIR | undefined }[]
  readonly body: readonly StatementIR[] | ExprIR
  readonly async: boolean
  /** Where the names in its body are looked up. */
  readonly names: Names
}

/** An expression a trigger can be written with, and the item it is rooted at when it is not the component's. */
interface Place {
  readonly expr: ExprIR
  readonly item?: ExtModuleItem | undefined
}

/** What a name stands for. */
type Bound =
  /** `open`: it may also be a function that is not known here, or no function at all. */
  | { readonly kind: 'functions'; readonly of: readonly Callable[]; readonly open: boolean }
  | { readonly kind: 'place'; readonly at: Place }
  | { readonly kind: 'state'; readonly file: EffectFile; readonly decl: Extract<DeclIR, { kind: 'signal' | 'computed' }> }

const UNKNOWN: Bound = { kind: 'functions', of: [], open: true }

/**
 * The names of one scope: a block, a function call, a component, a file. It answers two questions: which declaration a name
 * means, and which function a parameter holds in this call. The first belongs to the resolver the whole compiler shares.
 */
class Names {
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

const OUTSIDE = { id: 0, depth: 0 }

function eitherOf(a: Bound, b: Bound): Bound {
  const of = [a, b].flatMap((x) => (x.kind === 'functions' ? x.of : []))

  return { kind: 'functions', of, open: [a, b].some((x) => x.kind !== 'functions' || x.open) }
}

/** One run of a function: once an `async` one has awaited, the rest of it runs later. */
interface Run {
  readonly async: boolean
  over: boolean
}

/** Walk something the run may leave out: what comes after it still runs at once. Says whether the run ended in it. */
function maybe(run: Run, walk: () => void): boolean {
  const before = run.over
  walk()
  const after = run.over
  run.over = before

  return after
}

/** A closure made this many calls deep is not told apart from its next copy, so a function that keeps wrapping its callback ends. */
const MAX_CALL_DEPTH = 8

/** What the effect whose body is the function `fn` reads and writes while it runs itself. */
export function effectUse(c: ComponentIR, fn: string, file: EffectFile): EffectUse {
  const use: EffectUse = { reads: [], inside: [], writes: [], unseen: [] }
  const effect = c.decls.find((d): d is FunctionDecl => d.kind === 'function' && d.name === fn)
  if (effect === undefined) return use

  /** On while the walk is inside a computed the effect reads. */
  let inComputed = false
  const walked = new Set<string>()
  const ids = new Map<unknown, number>()
  const idOf = (key: unknown): number => {
    const known = ids.get(key)
    if (known !== undefined) return known
    ids.set(key, ids.size + 1)

    return ids.size
  }

  // ---- names -------------------------------------------------------------------------------------------------------

  const ownNames = new Set([...c.decls.flatMap((d) => ('name' in d && typeof d.name === 'string' ? [d.name] : [])), ...(c.propsParamName === undefined ? [] : [c.propsParamName])])
  const files = new Map<EffectFile, Names>()
  /** By item: the file that declares it. */
  const homes = new Map<unknown, EffectFile>()

  function namesOfFile(of: EffectFile): Names {
    const known = files.get(of)
    if (known !== undefined) return known
    const names = new Names(undefined, OUTSIDE)
    files.set(of, names)
    for (const item of of.items) {
      if (item.external !== true) homes.set(item.payload, of)
      names.declare(item.name, { kind: 'place', at: { expr: { kind: 'identifier', name: item.name }, item } })
    }
    for (const decl of of.state) if (decl.kind === 'signal' || decl.kind === 'computed') names.declare(decl.name, { kind: 'state', file: of, decl })
    for (const [name, home] of of.imported) {
      const bound = namesOfFile(home).find(name)
      if (bound !== undefined) names.declare(name, bound)
    }
    for (const f of of.functions) names.declare(f.name, { kind: 'functions', of: [callable(f, names)], open: false })

    return names
  }

  const component = new Names(namesOfFile(file), OUTSIDE)
  const here = (name: string): Bound => ({ kind: 'place', at: { expr: { kind: 'identifier', name } } })
  // A prop the component took apart is a plain value, and a function among them has its body somewhere else.
  if (c.propsParamName === undefined) for (const p of c.props) component.declare(p.name, UNKNOWN)
  else component.declare(c.propsParamName, here(c.propsParamName))
  for (const d of c.decls) {
    if (!('name' in d) || typeof d.name !== 'string') continue
    component.declare(d.name, d.kind === 'function' ? { kind: 'functions', of: [callable(d, component)], open: false } : here(d.name))
  }
  // `const pick = props.big ? () => a() : () => b()` holds functions; any other value stays a place of its own.
  for (const d of c.decls) {
    if (d.kind !== 'value') continue
    const bound = boundOf(d.expr, component)
    if (bound.kind === 'functions' && bound.of.length > 0) component.declare(d.name, bound)
  }

  /** The names an action or method sees: what its store or model declares, read through `at`, then its file's. */
  function namesOfItem(item: ExtModuleItem, scope: MemberEmitScope, at: Place): Names {
    const home = homes.get(item.payload)
    // Two of them (`left.total()`, `right.total()`) share their functions and not their state.
    const names = new Names(home === undefined ? undefined : namesOfFile(home), { id: idOf(`item ${JSON.stringify(at.expr)}`), depth: 0 })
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
          ? { kind: 'functions', of: [callable(d, names)], open: false }
          : { kind: 'place', at: { ...at, expr: { kind: 'member', object: at.expr, property: d.name } } },
      )
    }

    return names
  }

  function callable(f: FunctionDecl, names: Names): Callable {
    return { node: f, params: f.params, body: f.body, async: f.async === true, names }
  }

  /** What `e` stands for when it is given a name: a local, a parameter. */
  function boundOf(e: ExprIR, names: Names): Bound {
    switch (e.kind) {
      case 'paren':
        return boundOf(e.inner, names)
      case 'arrow':
        return { kind: 'functions', of: [{ node: e, params: e.params.map((name) => ({ name })), body: e.stmts ?? e.body, async: e.async === true, names }], open: false }
      case 'ternary':
        return eitherOf(boundOf(e.then, names), boundOf(e.otherwise, names))
      case 'logical':
        return eitherOf(boundOf(e.left, names), boundOf(e.right, names))
      case 'identifier': {
        const bound = names.find(e.name)
        if (bound !== undefined) return bound
        break
      }
      default:
        break
    }
    const at = placeOf(e, names)

    return at === undefined ? UNKNOWN : { kind: 'place', at }
  }

  /** `e` as the component's body (or an item) can write it, or undefined when it hangs on a value only the function has. */
  function placeOf(e: ExprIR, names: Names): Place | undefined {
    if (e.kind === 'paren') return placeOf(e.inner, names)
    if (e.kind === 'identifier') {
      const bound = names.find(e.name)
      if (bound === undefined) return ownNames.has(e.name) ? undefined : { expr: e }

      return bound.kind === 'place' ? bound.at : undefined
    }
    if (e.kind === 'member') {
      const at = placeOf(e.object, names)

      return at === undefined ? undefined : { ...at, expr: at.expr === e.object ? e : { ...e, object: at.expr } }
    }
    if (e.kind !== 'call' || e.args.length > 0) return undefined
    const at = placeOf(e.callee, names)

    return at === undefined ? undefined : { ...at, expr: at.expr === e.callee ? e : { ...e, callee: at.expr } }
  }

  /** The store, model or other item a place is rooted at, also through the component's `const app = useApp()`. */
  function itemOf(at: Place): ExtModuleItem | undefined {
    if (at.item !== undefined) return at.item
    let root = at.expr
    while (root.kind !== 'identifier') {
      if (root.kind === 'member') root = root.object
      else if (root.kind === 'call') root = root.callee
      else return undefined
    }
    const { name } = root
    const decl = c.decls.find((d) => d.kind === 'value' && d.name === name)
    const held = decl?.kind === 'value' ? placeOf(decl.expr, component) : undefined

    return held === undefined || held.expr === at.expr ? undefined : itemOf(held)
  }

  const isProp = (at: Place | undefined): boolean =>
    at !== undefined && at.item === undefined && at.expr.kind === 'member' && at.expr.object.kind === 'identifier' && at.expr.object.name === c.propsParamName

  // ---- what is recorded --------------------------------------------------------------------------------------------

  const asRead = (at: Place): EffectRead | undefined => {
    const expr: CallIR = at.expr.kind === 'call' ? at.expr : { kind: 'call', callee: at.expr, args: [] }

    return at.item === undefined ? { kind: 'expr', expr } : { kind: 'item', item: at.item, expr }
  }

  function read(found: EffectRead | undefined): void {
    if (found !== undefined) (inComputed ? use.inside : use.reads).push(found)
  }

  function lookInto(d: DeclIR | undefined, names: Names): void {
    if (d?.kind !== 'computed') return
    const key = `computed ${idOf(d)}@${names.call.id}`
    if (walked.has(key)) return
    walked.add(key)
    const was = inComputed
    inComputed = true
    const run: Run = { async: false, over: false }
    if (d.expr !== undefined) walkExpr(d.expr, names, run, true)
    else walkStatements(d.body ?? [], new Names(names, OUTSIDE), run, true)
    inComputed = was
  }

  function readState(bound: Extract<Bound, { kind: 'state' }>): void {
    read({ kind: 'state', file: bound.file, decl: bound.decl })
    lookInto(bound.decl, namesOfFile(bound.file))
  }

  const unseen = (what: string): void => {
    if (!inComputed && !use.unseen.includes(what)) use.unseen.push(what)
  }

  // ---- expressions, in the order the web evaluates them ------------------------------------------------------------

  /** `used`: something is done with the answer. */
  function walkExpr(e: ExprIR, names: Names, run: Run, used: boolean): void {
    if (run.over) return
    switch (e.kind) {
      // Only written down here. It is gone into where it is called.
      case 'arrow':
        return
      case 'call':
        walkCall(e, names, run, used)

        return
      case 'paren':
        walkExpr(e.inner, names, run, used)

        return
      case 'await':
        walkExpr(e.expr, names, run, true)
        if (run.async) run.over = true

        return
      case 'logical':
        walkExpr(e.left, names, run, true)
        maybe(run, () => walkExpr(e.right, names, run, used))

        return
      case 'ternary': {
        walkExpr(e.cond, names, run, true)
        const then = maybe(run, () => walkExpr(e.then, names, run, used))
        const otherwise = maybe(run, () => walkExpr(e.otherwise, names, run, used))
        run.over ||= then && otherwise

        return
      }
      case 'member': {
        const at = placeOf(e, names)
        if (at !== undefined && isProp(at)) read({ kind: 'expr', expr: at.expr })
        else walkExpr(e.object, names, run, true)

        return
      }
      // A plugin's own expression runs its callbacks at once (a reducer's arrow).
      case 'ext-expr':
        walkArgs(e.args, names, run, false, true)

        return
      default:
        forEachChildExpr(e, (child) => walkExpr(child, names, run, true))
    }
  }

  function walkCall(e: CallIR, names: Names, run: Run, used: boolean): void {
    let callee = e.callee
    while (callee.kind === 'paren') callee = callee.inner
    if (callee.kind === 'member') {
      walkMethodCall(e, callee, names, run, used)

      return
    }
    const bound = callee.kind === 'identifier' ? names.find(callee.name) : boundOf(callee, names)
    if (bound === undefined) {
      const { name } = callee as Extract<ExprIR, { kind: 'identifier' }>
      // `untrack(() => …)` reads without tracking.
      if (name !== 'untrack') walkArgs(e.args, names, run, LATER_FUNCTIONS.has(name), !DROPS_ANSWER.has(name))

      return
    }
    // Something other than a name is called: `(cond ? f : g)()`, `make()()`.
    if (callee.kind !== 'identifier') walkExpr(callee, names, run, true)
    if (bound.kind === 'state') {
      if (e.args.length === 0) readState(bound)

      return
    }
    if (bound.kind === 'place') {
      walkArgs(e.args, names, run, false, true)
      if (isProp(bound.at) || callee.kind === 'call' || holdsUnknown(bound.at)) {
        if (used) unseen(`${textOf(bound.at.expr)}()`)
      } else if (e.args.length === 0 && !isItemItself(bound.at)) {
        read(asRead({ ...bound.at, expr: bound.at.expr === e.callee ? e : { ...e, callee: bound.at.expr } }))
        lookIntoPlace(bound.at)
      }

      return
    }
    callFunctions(bound, e.args, names, run, used)
    if (bound.open && used) unseen(`${textOf(callee)}()`)
  }

  /** `const pick = choose(…)` in the component: whatever that call gave. */
  function holdsUnknown(at: Place): boolean {
    if (at.item !== undefined || at.expr.kind !== 'identifier') return false
    const { name } = at.expr

    return itemOf(at) === undefined && c.decls.some((d) => d.kind === 'value' && d.name === name)
  }

  /** `useApp()`: the hook of a store, not one of its values. */
  const isItemItself = (at: Place): boolean => at.item !== undefined && at.expr.kind === 'identifier'

  /** Go into the computed a place names: the component's, or one of a store or model. */
  function lookIntoPlace(at: Place): void {
    if (at.expr.kind === 'identifier') {
      const { name } = at.expr
      lookInto(at.item === undefined ? c.decls.find((d) => d.kind === 'computed' && d.name === name) : undefined, component)

      return
    }
    if (at.expr.kind !== 'member') return
    const { object, property } = at.expr
    const member = memberOf({ ...at, expr: object }, property)
    if (member !== undefined) lookInto(member.decl, member.names)
  }

  /** What `at.<name>` is in the store or model `at` belongs to. */
  function memberOf(at: Place, name: string): { readonly decl: DeclIR; readonly names: Names } | undefined {
    const item = itemOf(at)
    if (item === undefined) return undefined
    for (const scope of pluginItemScopes(item)) {
      const decl = scope.declarations.find((d) => 'name' in d && d.name === name)
      if (decl !== undefined) return { decl, names: namesOfItem(item, scope, at) }
    }

    return undefined
  }

  function walkMethodCall(e: CallIR, callee: Extract<ExprIR, { kind: 'member' }>, names: Names, run: Run, used: boolean): void {
    const { object, property } = callee
    const at = placeOf(object, names)
    // `props.count.peek()`, `props.open.set(false)`: the signal itself is the prop, not its value.
    const readObject = (): void => {
      if (!isProp(at)) walkExpr(object, names, run, true)
    }
    if (property === 'peek' && e.args.length === 0) {
      readObject()

      return
    }
    if ((property === 'set' || property === 'update') && e.args.length === 1) {
      readObject()
      walkArgs(e.args, names, run, false, true)
      const bound = object.kind === 'identifier' ? names.find(object.name) : undefined
      const written = bound?.kind === 'state' ? bound : at === undefined ? undefined : asRead(at)
      if (written !== undefined && !run.over && !inComputed) use.writes.push(written)

      return
    }
    const whole = placeOf(callee, names)
    if (isProp(whole)) {
      walkArgs(e.args, names, run, false, true)
      if (used) unseen(`${textOf(whole!.expr)}()`)

      return
    }
    walkExpr(object, names, run, true)
    const member = at === undefined ? undefined : memberOf(at, property)
    if (member?.decl.kind === 'function') {
      callFunctions({ kind: 'functions', of: [callable(member.decl, member.names)], open: false }, e.args, names, run, used)

      return
    }
    walkArgs(e.args, names, run, LATER_METHODS.has(property), !DROPS_ANSWER.has(property))
    if (e.args.length > 0 || whole === undefined || run.over) return
    read(asRead({ ...whole, expr: whole.expr === callee ? e : { ...e, callee: whole.expr } }))
    lookIntoPlace(whole)
  }

  /** The arguments of something that is not in the source. A function among them is called at once, unless it is for `later`. */
  function walkArgs(args: readonly ExprIR[], names: Names, run: Run, later: boolean, used: boolean): void {
    const calledAtOnce = (e: ExprIR): void => {
      const bound = boundOf(e, names)
      if (!later && bound.kind === 'functions') callFunctions(bound, [], names, run, used)
    }
    for (const arg of args) {
      walkExpr(arg, names, run, true)
      if (run.over) return
      calledAtOnce(arg)
      // `{ onSuccess: () => … }` answers an event.
      if (arg.kind === 'object') for (const f of arg.fields) if (!/^on[A-Z]/.test(f.name)) calledAtOnce(f.value)
    }
  }

  function callFunctions(bound: Extract<Bound, { kind: 'functions' }>, args: readonly ExprIR[], names: Names, run: Run, used: boolean): void {
    const given = args.map((arg) => {
      walkExpr(arg, names, run, true)

      return boundOf(arg, names)
    })
    if (!run.over) for (const f of bound.of) go(f, given, names.call.depth + 1, used)
  }

  /** Which function a name is bound to, as a word: the same function made by two calls of its maker is two. */
  const signatureOf = (b: Bound): string => {
    if (b.kind === 'state') return `s${idOf(b.decl)}`
    if (b.kind === 'place') return `p${JSON.stringify(b.at.expr)}`

    return `f${b.of.map((f) => `${idOf(f.node)}@${f.names.call.depth > MAX_CALL_DEPTH ? '' : f.names.call.id}`).join('|')}${b.open ? '?' : ''}`
  }

  /** Go into `f`, called with `given`. A call that was walked before adds nothing, which also ends a recursion. */
  function go(f: Callable, given: readonly Bound[], depth: number, used: boolean): void {
    const key = `${inComputed} ${used} ${signatureOf({ kind: 'functions', of: [f], open: false })}(${given.map(signatureOf).join(',')})`
    if (walked.has(key)) return
    walked.add(key)
    const names = new Names(f.names, { id: idOf(key), depth })
    const run: Run = { async: f.async, over: false }
    f.params.forEach((p, i) => {
      if (i < given.length) return names.declare(p.name, given[i]!)
      if (p.defaultValue !== undefined) walkExpr(p.defaultValue, names, run, true)
      names.declare(p.name, p.defaultValue === undefined ? UNKNOWN : boundOf(p.defaultValue, names))
    })
    if (isStatements(f.body)) walkStatements(f.body, names, run, used)
    else walkExpr(f.body, names, run, used)
  }

  // ---- statements ---------------------------------------------------------------------------------------------------

  /** `used`: the answer of the function they belong to is used. */
  function walkStatements(list: readonly StatementIR[], names: Names, run: Run, used: boolean): void {
    for (const s of list) {
      if (run.over) return
      walkStatement(s, names, run, used)
    }
  }

  function walkStatement(s: StatementIR, names: Names, run: Run, used: boolean): void {
    const expr = (e: ExprIR): void => walkExpr(e, names, run, true)
    const block = (list: readonly StatementIR[], ...locals: (string | undefined)[]): boolean => {
      const inner = new Names(names, names.call)
      for (const name of locals) if (name !== undefined) inner.declare(name, UNKNOWN)

      return maybe(run, () => walkStatements(list, inner, run, used))
    }
    switch (s.kind) {
      case 'let': {
        expr(s.expr)
        const bound = boundOf(s.expr, names)
        names.declare(s.name, s.mutable === true && bound.kind !== 'functions' ? UNKNOWN : bound)
        break
      }
      case 'declare':
        names.declare(s.name, { kind: 'functions', of: [], open: false })
        break
      case 'assign':
        if (s.target.kind !== 'identifier') expr(s.target)
        expr(s.value)
        if (s.target.kind === 'identifier') names.assign(s.target.name, boundOf(s.value, names))
        break
      case 'expr':
        walkExpr(s.expr, names, run, false)
        break
      case 'return':
        if (s.expr) walkExpr(s.expr, names, run, used)
        break
      case 'throw':
        if (s.message) expr(s.message)
        break
      case 'if': {
        expr(s.cond)
        const then = block(s.then)
        const otherwise = s.elseBody ? block(s.elseBody) : false
        run.over ||= then && otherwise
        break
      }
      case 'while':
        expr(s.cond)
        block(s.body)
        break
      case 'do-while':
        run.over = block(s.body)
        expr(s.cond)
        break
      case 'for-of':
        expr(s.iterable)
        block(s.body, s.item)
        break
      case 'for-range':
        expr(s.from)
        expr(s.to)
        if (s.step) expr(s.step)
        block(s.body, s.item)
        break
      case 'switch': {
        expr(s.discriminant)
        let all = s.cases.some((one) => one.tests.length === 0)
        for (const one of s.cases) {
          for (const test of one.tests) expr(test)
          if (!block(one.body)) all = false
        }
        run.over ||= all
        break
      }
      case 'try': {
        // What throws before the first `await` is caught at once.
        const body = block(s.body)
        const caught = s.catchBody ? block(s.catchBody, s.catchParam) : true
        if (s.finallyBody) block(s.finallyBody)
        run.over ||= body && caught
        break
      }
      case 'break':
      case 'continue':
        break
      default: {
        // A new statement kind must be walked here: this fails to compile until it is.
        const unwalked: never = s
        throw new Error(`[Pyreon] effect-deps: unwalked statement kind ${(unwalked as { kind: string }).kind}`)
      }
    }
  }

  walkStatements(effect.body, new Names(component, OUTSIDE), { async: effect.async === true, over: false }, false)

  return use
}

function isStatements(body: readonly StatementIR[] | ExprIR): body is readonly StatementIR[] {
  return Array.isArray(body)
}

/** `props.get` as the source writes it, for a warning. */
function textOf(e: ExprIR): string {
  if (e.kind === 'identifier') return e.name
  if (e.kind === 'member') return `${textOf(e.object)}.${e.property}`
  if (e.kind === 'call') return `${textOf(e.callee)}()`

  return '…'
}

/** What `unseen` says, for both targets. */
export function unseenCallWarning(component: string, call: string, target: 'swift' | 'kotlin'): string {
  return (
    `Component ${component}: effect() uses the answer of \`${call}\`, a function whose body is not known here. On the web the effect also ` +
    `runs again when something that function reads changes; on ${target === 'swift' ? 'iOS' : 'Android'} it does not. Read the value itself in the effect ` +
    `instead of asking a function for it: pass it as a prop (\`value={count()}\`) and read \`props.value\`.`
  )
}

/**
 * The final trigger list from lowered candidates: plain property paths only, deduplicated, and without a path that
 * is a prefix of another (`useApp().store.n()` lowers its `useApp()` to the store object, which is the container of
 * the read, not a read).
 */
export function effectTriggerPaths(lowered: readonly string[]): string[] {
  const paths = [...new Set(lowered.filter(isPlainPropertyPath))]
  return paths.filter((p) => !paths.some((q) => q !== p && (q.startsWith(`${p}.`) || q.startsWith(`${p}?.`))))
}

/**
 * A lowered expression that is a plain property path: a read, not a call. A zero-argument call that is still a CALL
 * after lowering (`go()`, `UUID()`, `Date().timeIntervalSince1970`) is not a reactive read. A name that is a word of the
 * target language stands in backticks (`open`, `in`).
 */
export function isPlainPropertyPath(code: string): boolean {
  return /^(?:[A-Za-z_$][\w$]*|`[^`]+`)(?:\??\.(?:[A-Za-z_$][\w$]*|`[^`]+`))*$/.test(code)
}
