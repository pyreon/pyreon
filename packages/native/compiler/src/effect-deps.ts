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

import { EffectNames, memberAt, NOTHING, UNKNOWN, type Bound, type Callable, type EffectFile, type FunctionDecl, type Held, type Holder, type Names, type Place } from './effect-names'
import { forEachChildExpr } from './expr-walk'
import type { ComponentIR, DeclIR, ExprIR, ExtModuleItem, StatementIR } from './types'

type CallIR = Extract<ExprIR, { kind: 'call' }>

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

/** These put what they are given into the list. */
const STORES: ReadonlySet<string> = new Set(['push', 'unshift', 'splice', 'fill'])

/** What something that is not in the source does with the functions it is given. */
interface HandedOver {
  /** It does something with their answers. */
  readonly used: boolean
  /** It does not call them now. */
  readonly later?: boolean
  /** What it calls them with, where that is known. */
  readonly each?: readonly Bound[]
}

const AT_ONCE: HandedOver = { used: true }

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

/** What the effect whose body is the function `fn` reads and writes while it runs itself. */
export function effectUse(c: ComponentIR, fn: string, file: EffectFile): EffectUse {
  const effect = c.decls.find((d): d is FunctionDecl => d.kind === 'function' && d.name === fn)
  if (effect === undefined) return { reads: [], inside: [], writes: [], unseen: [] }
  const walk = new EffectWalk(c, new EffectNames(c, file))
  walk.walkEffect(effect)

  return walk.use
}

/**
 * Goes through one effect in the order the web runs it, and records what it finds.
 *
 * A name can come to hold another function: in the next round of a loop, or in the next call of the same function. So a loop
 * is walked until no name outside it holds anything new, and a function is walked again when one does.
 */
class EffectWalk {
  readonly use: EffectUse = { reads: [], inside: [], writes: [], unseen: [] }
  /** On while the walk is inside a computed the effect reads. */
  private inComputed = false
  /** By call: how much was `learned` when it was walked. */
  private readonly walked = new Map<string, number>()
  private readonly recorded = new Set<string>()
  /** How often a name came to hold something new. */
  private learned = 0
  /** The oldest scope with such a name, since {@link newsIn} began. */
  private news = Infinity

  constructor(
    private readonly c: ComponentIR,
    private readonly look: EffectNames,
  ) {}

  walkEffect(effect: FunctionDecl): void {
    this.walkStatements(effect.body, this.look.blockIn(this.look.component, effect), { async: effect.async === true, over: false }, false)
  }

  // ---- what was found -----------------------------------------------------------------------------------------------

  private record(list: 'reads' | 'inside' | 'writes', held: Held, read: EffectRead): void {
    const key = `${list} ${this.look.keyOf(held)}`
    if (this.recorded.has(key)) return
    this.recorded.add(key)
    this.use[list].push(read)
  }

  private read(held: Held, read: EffectRead): void {
    this.record(this.inComputed ? 'inside' : 'reads', held, read)
  }

  /** `at()`, or a prop. */
  private readPlace(at: Place, read = asRead(at)): void {
    this.read({ kind: 'place', at }, read)
    if (at.expr.kind === 'identifier') {
      const { name } = at.expr
      this.lookInto(at.item === undefined ? this.c.decls.find((d) => d.kind === 'computed' && d.name === name) : undefined, this.look.component)
    } else if (at.expr.kind === 'member') {
      const member = this.look.memberOf({ ...at, expr: at.expr.object }, at.expr.property)
      if (member !== undefined) this.lookInto(member.decl, member.names)
    }
  }

  private readState(held: Extract<Held, { kind: 'state' }>): void {
    this.read(held, held)
    this.lookInto(held.decl, this.look.namesOfFile(held.file))
  }

  /** Go into a computed the effect reads. */
  private lookInto(d: DeclIR | undefined, names: Names): void {
    if (d?.kind !== 'computed') return
    const scope = this.look.blockIn(names, d)
    if (!this.isNew(`computed ${scope.id}`)) return
    const was = this.inComputed
    this.inComputed = true
    const run: Run = { async: false, over: false }
    if (d.expr !== undefined) this.walkExpr(d.expr, scope, run, true)
    else this.walkStatements(d.body ?? [], scope, run, true)
    this.inComputed = was
  }

  private unseen(what: string): void {
    if (!this.inComputed && !this.use.unseen.includes(what)) this.use.unseen.push(what)
  }

  // ---- what is walked again -------------------------------------------------------------------------------------------

  /** Is this the first time, or did a name come to hold something new since the last one? */
  private isNew(key: string): boolean {
    if (this.walked.get(key) === this.learned) return false
    this.walked.set(key, this.learned)

    return true
  }

  /** A name in `scope` holds something new. */
  private learn(scope: Names | undefined): void {
    if (scope === undefined) return
    this.learned++
    this.news = Math.min(this.news, scope.id)
  }

  /** The oldest scope that learned something in `walk`, `Infinity` for none. */
  private newsIn(walk: () => void): number {
    const before = this.news
    this.news = Infinity
    walk()
    const news = this.news
    this.news = Math.min(before, news)

    return news
  }

  /** Something that can happen many times: walk it until no name from before it holds anything new. `walk` says whether the run ended. */
  private repeat(walk: () => boolean): void {
    const before = this.look.newest
    let ended = false
    while (this.newsIn(() => { ended = walk() }) <= before && !ended);
  }

  // ---- expressions, in the order the web evaluates them -------------------------------------------------------------

  /** `used`: something is done with the answer. */
  private walkExpr(e: ExprIR, names: Names, run: Run, used: boolean): void {
    if (run.over) return
    switch (e.kind) {
      // Only written down here. It is gone into where it is called.
      case 'arrow':
        return
      case 'call':
        this.walkCall(e, names, run, used)

        return
      case 'paren':
        this.walkExpr(e.inner, names, run, used)

        return
      case 'await':
        this.walkExpr(e.expr, names, run, true)
        run.over ||= run.async

        return
      case 'logical':
        this.walkExpr(e.left, names, run, true)
        maybe(run, () => this.walkExpr(e.right, names, run, used))

        return
      case 'ternary': {
        this.walkExpr(e.cond, names, run, true)
        const then = maybe(run, () => this.walkExpr(e.then, names, run, used))
        const otherwise = maybe(run, () => this.walkExpr(e.otherwise, names, run, used))
        run.over ||= then && otherwise

        return
      }
      case 'member': {
        const props = this.propsIn(this.look.boundOf(e, names))
        for (const at of props) this.readPlace(at, { kind: 'expr', expr: at.expr })
        if (props.length === 0) this.walkExpr(e.object, names, run, true)

        return
      }
      // A plugin's own expression runs its callbacks at once (a reducer's arrow).
      case 'ext-expr':
        this.hand(this.walkArgs(e.args, names, run), AT_ONCE)

        return
      default:
        forEachChildExpr(e, (child) => this.walkExpr(child, names, run, true))
    }
  }

  private propsIn(bound: Bound): Place[] {
    return [...bound.values()].flatMap((held) => (held.kind === 'place' && this.look.isProp(held.at) ? [held.at] : []))
  }

  /** The arguments of a call: what each of them can stand for in the function. None when the run ended in them. */
  private walkArgs(args: readonly ExprIR[], names: Names, run: Run): Bound[] | undefined {
    for (const arg of args) this.walkExpr(arg, names, run, true)

    return run.over ? undefined : args.map((arg) => (arg.kind === 'spread' ? this.look.itemsOf(this.look.boundOf(arg.argument, names)) : this.look.boundOf(arg, names)))
  }

  private walkCall(e: CallIR, names: Names, run: Run, used: boolean): void {
    const callee = bare(e.callee)
    if (callee.kind === 'member') {
      this.walkMethodCall(e, callee, names, run, used)

      return
    }
    if (callee.kind === 'identifier' && names.find(callee.name) === undefined) {
      const { name } = callee
      // `untrack(() => …)` reads without tracking.
      if (name !== 'untrack') this.hand(this.walkArgs(e.args, names, run), { used: !DROPS_ANSWER.has(name), later: LATER_FUNCTIONS.has(name) })

      return
    }
    // Something other than a name is called: `(cond ? f : g)()`, `make()()`.
    if (callee.kind !== 'identifier') this.walkExpr(callee, names, run, true)
    const given = this.walkArgs(e.args, names, run)
    if (given !== undefined) this.call(this.look.boundOf(callee, names), callee, given, used)
  }

  private walkMethodCall(e: CallIR, callee: Extract<ExprIR, { kind: 'member' }>, names: Names, run: Run, used: boolean): void {
    const { object, property } = callee
    const objects = [...this.look.boundOf(object, names).values()]
    const write = (property === 'set' || property === 'update') && e.args.length === 1
    if (write || (property === 'peek' && e.args.length === 0)) {
      // `props.count.peek()`, `props.open.set(false)`: the signal itself is the prop, not its value.
      if (!objects.some((held) => held.kind === 'place' && this.look.isProp(held.at))) this.walkExpr(object, names, run, true)
      if (write) this.walkWrite(e, objects, names, run)

      return
    }
    const own = objects.flatMap((held) => this.methodOf(held, property))
    if (!own.some((bound) => this.propsIn(bound).length > 0)) this.walkExpr(object, names, run, true)
    const given = this.walkArgs(e.args, names, run)
    if (given === undefined) return
    const how = { used: !DROPS_ANSWER.has(property), later: LATER_METHODS.has(property) }
    for (const bound of own) this.call(bound, callee, given, used, this.propsIn(bound).length > 0 ? AT_ONCE : how)
    if (own.length === objects.length && own.length > 0) return
    // A method of a value: `list().map((x) => …)`, `[a, b].forEach((s) => …)`.
    const lists = objects.filter((held): held is Holder => held.kind === 'holder')
    if (STORES.has(property)) for (const list of lists) for (const bound of given) this.learn(this.look.store(list, bound))
    const items = lists.length > 0 ? this.look.itemsOf(this.look.boundOf(object, names)) : undefined
    this.hand(given, { ...how, each: items === undefined ? [] : property.startsWith('reduce') ? [UNKNOWN, items] : [items] })
  }

  /** What `<held>.<property>` is where the source says it, in an object or behind a place. None for a method of a value. */
  private methodOf(held: Held, property: string): Bound[] {
    if (held.kind === 'holder' && held.node.kind === 'object') return [this.look.partsOf(held, property)]
    if (held.kind !== 'place') return []
    const at = memberAt(held.at, property)

    return [new Map([[this.look.keyOf({ kind: 'place', at }), { kind: 'place', at }]])]
  }

  /** `count.set(…)`, after the signal itself. */
  private walkWrite(e: CallIR, objects: readonly Held[], names: Names, run: Run): void {
    const given = this.walkArgs(e.args, names, run)
    this.hand(given, AT_ONCE)
    if (given === undefined || this.inComputed) return
    for (const held of objects) {
      if (held.kind === 'state') this.record('writes', held, held)
      else if (held.kind === 'place') this.record('writes', held, asRead(held.at))
    }
  }

  // ---- functions that are called --------------------------------------------------------------------------------------

  /** Call what `bound` can be, `callee` in the source. `how`: what a function that is not known does with `given`. */
  private call(bound: Bound, callee: ExprIR, given: readonly Bound[], used: boolean, how = AT_ONCE): void {
    let elsewhere = false
    for (const held of bound.values()) {
      if (held.kind === 'function') this.go(held, given, used)
      else if (held.kind === 'state' && given.length === 0) this.readState(held)
      else if (held.kind === 'place') elsewhere = this.callPlace(held.at, given, used) || elsewhere
      else if (held.kind === 'unknown') {
        elsewhere = true
        if (used) this.unseen(`${textOf(callee)}()`)
      }
    }
    // One that is not known can call what it is given at once.
    if (elsewhere) this.hand(given, how)
  }

  /** Says whether the function there is not in the source. */
  private callPlace(at: Place, given: readonly Bound[], used: boolean): boolean {
    const method = this.look.functionAt(at)
    if (method !== undefined) {
      this.go(method, given, used)

      return false
    }
    if (this.look.isProp(at) || at.expr.kind === 'call' || this.look.holdsUnknown(at)) {
      if (used) this.unseen(`${textOf(at.expr)}()`)

      return true
    }
    // `useApp()` is the hook of a store, not one of its values.
    if (given.length === 0 && (at.item === undefined || at.expr.kind !== 'identifier')) this.readPlace(at)

    return true
  }

  /** `given` is handed to something that is not in the source. */
  private hand(given: readonly Bound[] | undefined, how: HandedOver): void {
    if (given === undefined || how.later === true) return
    this.repeat(() => {
      const met = new Set<Held>()
      for (const bound of given) for (const held of bound.values()) this.callGiven(held, how.each ?? [], how.used, met)

      return false
    })
  }

  private callGiven(held: Held, each: readonly Bound[], used: boolean, met: Set<Held>): void {
    if (met.has(held)) return
    met.add(held)
    if (held.kind === 'function') this.go(held, each, used)
    else if (held.kind === 'state') this.readState(held)
    else if (held.kind === 'place') {
      const method = this.look.functionAt(held.at)
      if (method !== undefined) this.go(method, each, used)
      else if (this.look.isSignal(held.at)) this.readPlace(held.at)
    } else if (held.kind === 'holder') {
      // `{ onSuccess: () => … }` answers an event.
      for (const part of this.look.partsOf(held, undefined, (field) => /^on[A-Z]/.test(field)).values()) this.callGiven(part, each, used, met)
    }
  }

  /** Go into `f`, called with `given`. A call that was walked before adds nothing, unless a name holds something new since. */
  private go(f: Callable, given: readonly Bound[], used: boolean): void {
    const scope = this.look.callScope(f, given)
    f.params.forEach((p, i) => { if (i < given.length) this.learn(scope.hold(p.name, given[i]!)) })
    const key = `${this.inComputed} ${used} ${scope.id} ${given.length}`
    if (!this.isNew(key)) return
    const news = this.newsIn(() => {
      const run: Run = { async: f.async, over: false }
      for (const p of f.params.slice(given.length)) {
        if (p.defaultValue !== undefined) this.walkExpr(p.defaultValue, scope, run, true)
        this.learn(scope.hold(p.name, p.defaultValue === undefined ? UNKNOWN : this.look.boundOf(p.defaultValue, scope)))
      }
      if (isStatements(f.body)) this.walkStatements(f.body, scope, run, used)
      else this.walkExpr(f.body, scope, run, used)
    })
    // What only its own names learned is nothing new for another call.
    if (news >= scope.id) this.walked.set(key, this.learned)
  }

  // ---- statements ---------------------------------------------------------------------------------------------------

  /** `used`: the answer of the function they belong to is used. */
  private walkStatements(list: readonly StatementIR[], names: Names, run: Run, used: boolean): void {
    for (const s of list) {
      if (run.over) return
      this.walkStatement(s, names, run, used)
    }
  }

  private walkStatement(s: StatementIR, names: Names, run: Run, used: boolean): void {
    const expr = (e: ExprIR): void => this.walkExpr(e, names, run, true)
    const block = (list: readonly StatementIR[], local?: string, holds = UNKNOWN): boolean => {
      const inner = this.look.blockIn(names, list)
      if (local !== undefined) this.learn(inner.hold(local, holds))

      return maybe(run, () => this.walkStatements(list, inner, run, used))
    }
    switch (s.kind) {
      case 'let':
        expr(s.expr)
        this.learn(names.hold(s.name, this.look.boundOf(s.expr, names)))
        break
      case 'declare':
        this.learn(names.hold(s.name, NOTHING))
        break
      case 'assign':
        this.walkAssignment(s, names, run)
        break
      case 'expr':
        this.walkExpr(s.expr, names, run, false)
        break
      case 'return':
        if (s.expr) this.walkExpr(s.expr, names, run, used)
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
        this.repeat(() => {
          expr(s.cond)

          return block(s.body)
        })
        break
      case 'do-while':
        this.repeat(() => {
          run.over = block(s.body)
          expr(s.cond)

          return run.over
        })
        break
      case 'for-of': {
        expr(s.iterable)
        const items = this.look.itemsOf(this.look.boundOf(s.iterable, names))
        this.repeat(() => block(s.body, s.item, items))
        break
      }
      case 'for-range':
        expr(s.from)
        this.repeat(() => {
          expr(s.to)

          return block(s.body, s.item, NOTHING)
        })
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

  /** `f = () => …`, `actions.save = () => …`. */
  private walkAssignment(s: Extract<StatementIR, { kind: 'assign' }>, names: Names, run: Run): void {
    const { target } = s
    if (target.kind !== 'identifier') this.walkExpr(target, names, run, true)
    this.walkExpr(s.value, names, run, true)
    const value = this.look.boundOf(s.value, names)
    if (target.kind === 'identifier') this.learn(names.assign(target.name, value))
    if (target.kind !== 'member' && target.kind !== 'index') return
    for (const held of this.look.boundOf(target.object, names).values()) if (held.kind === 'holder') this.learn(this.look.store(held, value))
  }
}

/** The read of `at`: `at()`. */
function asRead(at: Place): EffectRead {
  const expr: CallIR = at.expr.kind === 'call' ? at.expr : { kind: 'call', callee: at.expr, args: [] }

  return at.item === undefined ? { kind: 'expr', expr } : { kind: 'item', item: at.item, expr }
}

/** Without what TypeScript adds: `(f)()`, `f!()`. */
function bare(e: ExprIR): ExprIR {
  if (e.kind === 'paren') return bare(e.inner)

  return e.kind === 'unary' && e.op === 'non-null' ? bare(e.argument) : e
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
