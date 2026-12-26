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

import { EffectNames, Names, OUTSIDE, UNKNOWN, type Bound, type Callable, type EffectFile, type FunctionDecl, type Place } from './effect-names'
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
  const effect = c.decls.find((d): d is FunctionDecl => d.kind === 'function' && d.name === fn)
  if (effect === undefined) return { reads: [], inside: [], writes: [], unseen: [] }
  const walk = new EffectWalk(c, new EffectNames(c, file))
  walk.walkStatements(effect.body, new Names(walk.look.component, OUTSIDE), { async: effect.async === true, over: false }, false)

  return walk.use
}

/** Goes through one effect in the order the web runs it, and records what it finds. */
class EffectWalk {
  readonly use: EffectUse = { reads: [], inside: [], writes: [], unseen: [] }
  /** On while the walk is inside a computed the effect reads. */
  private inComputed = false
  private readonly walked = new Set<string>()

  constructor(
    private readonly c: ComponentIR,
    readonly look: EffectNames,
  ) {}

  readonly asRead = (at: Place): EffectRead => {
    const expr: CallIR = at.expr.kind === 'call' ? at.expr : { kind: 'call', callee: at.expr, args: [] }

    return at.item === undefined ? { kind: 'expr', expr } : { kind: 'item', item: at.item, expr }
  }

  read(found: EffectRead): void {
    const list = this.inComputed ? this.use.inside : this.use.reads
    list.push(found)
  }

  lookInto(d: DeclIR | undefined, names: Names): void {
    if (d?.kind !== 'computed') return
    const key = `computed ${this.look.idOf(d)}@${names.call.id}`
    if (this.walked.has(key)) return
    this.walked.add(key)
    const was = this.inComputed
    this.inComputed = true
    const run: Run = { async: false, over: false }
    if (d.expr !== undefined) this.walkExpr(d.expr, names, run, true)
    else this.walkStatements(d.body ?? [], new Names(names, OUTSIDE), run, true)
    this.inComputed = was
  }

  readState(bound: Extract<Bound, { kind: 'state' }>): void {
    this.read({ kind: 'state', file: bound.file, decl: bound.decl })
    this.lookInto(bound.decl, this.look.namesOfFile(bound.file))
  }

  readonly unseen = (what: string): void => {
    if (!this.inComputed && !this.use.unseen.includes(what)) this.use.unseen.push(what)
  }

  /** `used`: something is done with the answer. */
  walkExpr(e: ExprIR, names: Names, run: Run, used: boolean): void {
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
        if (run.async) run.over = true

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
        const at = this.look.placeOf(e, names)
        if (at !== undefined && this.look.isProp(at)) this.read({ kind: 'expr', expr: at.expr })
        else this.walkExpr(e.object, names, run, true)

        return
      }
      // A plugin's own expression runs its callbacks at once (a reducer's arrow).
      case 'ext-expr':
        this.walkArgs(e.args, names, run, false, true)

        return
      default:
        forEachChildExpr(e, (child) => this.walkExpr(child, names, run, true))
    }
  }

  walkCall(e: CallIR, names: Names, run: Run, used: boolean): void {
    let callee = e.callee
    while (callee.kind === 'paren') callee = callee.inner
    if (callee.kind === 'member') {
      this.walkMethodCall(e, callee, names, run, used)

      return
    }
    const bound = callee.kind === 'identifier' ? names.find(callee.name) : this.look.boundOf(callee, names)
    if (bound === undefined) {
      const { name } = callee as Extract<ExprIR, { kind: 'identifier' }>
      // `untrack(() => …)` reads without tracking.
      if (name !== 'untrack') this.walkArgs(e.args, names, run, LATER_FUNCTIONS.has(name), !DROPS_ANSWER.has(name))

      return
    }
    // Something other than a name is called: `(cond ? f : g)()`, `make()()`.
    if (callee.kind !== 'identifier') this.walkExpr(callee, names, run, true)
    if (bound.kind === 'state') {
      if (e.args.length === 0) this.readState(bound)

      return
    }
    if (bound.kind === 'place') {
      this.walkArgs(e.args, names, run, false, true)
      if (this.look.isProp(bound.at) || callee.kind === 'call' || this.look.holdsUnknown(bound.at)) {
        if (used) this.unseen(`${textOf(bound.at.expr)}()`)
      } else if (e.args.length === 0 && !this.look.isItemItself(bound.at)) {
        this.read(this.asRead({ ...bound.at, expr: bound.at.expr === e.callee ? e : { ...e, callee: bound.at.expr } }))
        this.lookIntoPlace(bound.at)
      }

      return
    }
    this.callFunctions(bound, e.args, names, run, used)
    if (bound.open && used) this.unseen(`${textOf(callee)}()`)
  }

  /** Go into the computed a place names: the component's, or one of a store or model. */
  lookIntoPlace(at: Place): void {
    if (at.expr.kind === 'identifier') {
      const { name } = at.expr
      this.lookInto(at.item === undefined ? this.c.decls.find((d) => d.kind === 'computed' && d.name === name) : undefined, this.look.component)

      return
    }
    if (at.expr.kind !== 'member') return
    const { object, property } = at.expr
    const member = this.look.memberOf({ ...at, expr: object }, property)
    if (member !== undefined) this.lookInto(member.decl, member.names)
  }

  walkMethodCall(e: CallIR, callee: Extract<ExprIR, { kind: 'member' }>, names: Names, run: Run, used: boolean): void {
    const { object, property } = callee
    const at = this.look.placeOf(object, names)
    // `props.count.peek()`, `props.open.set(false)`: the signal itself is the prop, not its value.
    const readObject = (): void => {
      if (!this.look.isProp(at)) this.walkExpr(object, names, run, true)
    }
    if (property === 'peek' && e.args.length === 0) {
      readObject()

      return
    }
    if ((property === 'set' || property === 'update') && e.args.length === 1) {
      readObject()
      this.walkWrite(e, object, at, names, run)

      return
    }
    const whole = this.look.placeOf(callee, names)
    if (this.look.isProp(whole)) {
      this.walkArgs(e.args, names, run, false, true)
      if (used) this.unseen(`${textOf(whole!.expr)}()`)

      return
    }
    this.walkExpr(object, names, run, true)
    const member = at === undefined ? undefined : this.look.memberOf(at, property)
    if (member?.decl.kind === 'function') {
      this.callFunctions({ kind: 'functions', of: [this.look.callable(member.decl, member.names)], open: false }, e.args, names, run, used)

      return
    }
    this.walkArgs(e.args, names, run, LATER_METHODS.has(property), !DROPS_ANSWER.has(property))
    if (e.args.length > 0 || whole === undefined || run.over) return
    this.read(this.asRead({ ...whole, expr: whole.expr === callee ? e : { ...e, callee: whole.expr } }))
    this.lookIntoPlace(whole)
  }

  /** `count.set(…)`, after the signal itself. */
  walkWrite(e: CallIR, object: ExprIR, at: Place | undefined, names: Names, run: Run): void {
    this.walkArgs(e.args, names, run, false, true)
    const bound = object.kind === 'identifier' ? names.find(object.name) : undefined
    const written = bound?.kind === 'state' ? bound : at === undefined ? undefined : this.asRead(at)
    if (written !== undefined && !run.over && !this.inComputed) this.use.writes.push(written)
  }

  /** The arguments of something that is not in the source. A function among them is called at once, unless it is for `later`. */
  walkArgs(args: readonly ExprIR[], names: Names, run: Run, later: boolean, used: boolean): void {
    const calledAtOnce = (e: ExprIR): void => {
      const bound = this.look.boundOf(e, names)
      if (!later && bound.kind === 'functions') this.callFunctions(bound, [], names, run, used)
    }
    for (const arg of args) {
      this.walkExpr(arg, names, run, true)
      if (run.over) return
      calledAtOnce(arg)
      // `{ onSuccess: () => … }` answers an event.
      if (arg.kind === 'object') for (const f of arg.fields) if (!/^on[A-Z]/.test(f.name)) calledAtOnce(f.value)
    }
  }

  callFunctions(bound: Extract<Bound, { kind: 'functions' }>, args: readonly ExprIR[], names: Names, run: Run, used: boolean): void {
    const given = args.map((arg) => {
      this.walkExpr(arg, names, run, true)

      return this.look.boundOf(arg, names)
    })
    if (!run.over) for (const f of bound.of) this.go(f, given, names.call.depth + 1, used)
  }

  /** Which function a name is bound to, as a word: the same function made by two calls of its maker is two. */
  readonly signatureOf = (b: Bound): string => {
    if (b.kind === 'state') return `s${this.look.idOf(b.decl)}`
    if (b.kind === 'place') return `p${JSON.stringify(b.at.expr)}`

    return `f${b.of.map((f) => `${this.look.idOf(f.node)}@${f.names.call.depth > MAX_CALL_DEPTH ? '' : f.names.call.id}`).join('|')}${b.open ? '?' : ''}`
  }

  /** Go into `f`, called with `given`. A call that was this.walked before adds nothing, which also ends a recursion. */
  go(f: Callable, given: readonly Bound[], depth: number, used: boolean): void {
    const key = `${this.inComputed} ${used} ${this.signatureOf({ kind: 'functions', of: [f], open: false })}(${given.map(this.signatureOf).join(',')})`
    if (this.walked.has(key)) return
    this.walked.add(key)
    const names = new Names(f.names, { id: this.look.idOf(key), depth })
    const run: Run = { async: f.async, over: false }
    f.params.forEach((p, i) => {
      if (i < given.length) return names.declare(p.name, given[i]!)
      if (p.defaultValue !== undefined) this.walkExpr(p.defaultValue, names, run, true)
      names.declare(p.name, p.defaultValue === undefined ? UNKNOWN : this.look.boundOf(p.defaultValue, names))
    })
    if (isStatements(f.body)) this.walkStatements(f.body, names, run, used)
    else this.walkExpr(f.body, names, run, used)
  }

  // ---- statements ---------------------------------------------------------------------------------------------------

  /** `used`: the answer of the function they belong to is used. */
  walkStatements(list: readonly StatementIR[], names: Names, run: Run, used: boolean): void {
    for (const s of list) {
      if (run.over) return
      this.walkStatement(s, names, run, used)
    }
  }

  walkStatement(s: StatementIR, names: Names, run: Run, used: boolean): void {
    const expr = (e: ExprIR): void => this.walkExpr(e, names, run, true)
    const block = (list: readonly StatementIR[], ...locals: (string | undefined)[]): boolean => {
      const inner = new Names(names, names.call)
      for (const name of locals) if (name !== undefined) inner.declare(name, UNKNOWN)

      return maybe(run, () => this.walkStatements(list, inner, run, used))
    }
    switch (s.kind) {
      case 'let': {
        expr(s.expr)
        const bound = this.look.boundOf(s.expr, names)
        names.declare(s.name, s.mutable === true && bound.kind !== 'functions' ? UNKNOWN : bound)
        break
      }
      case 'declare':
        names.declare(s.name, { kind: 'functions', of: [], open: false })
        break
      case 'assign':
        if (s.target.kind !== 'identifier') expr(s.target)
        expr(s.value)
        if (s.target.kind === 'identifier') names.assign(s.target.name, this.look.boundOf(s.value, names))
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
        // A new statement kind must be this.walked here: this fails to compile until it is.
        const unwalked: never = s
        throw new Error(`[Pyreon] effect-deps: unwalked statement kind ${(unwalked as { kind: string }).kind}`)
      }
    }
  }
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
