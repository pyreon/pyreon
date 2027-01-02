/* oxlint-disable complexity, max-lines-per-function -- one ordered walk over a body whose reads, writes and loops share the same counters; splitting it means passing all of that state around. */
// A write through a property or an element lowers only where the written local provably OWNS what it writes.
//
// On the web an object or array is one shared value: `const p = o; o.n = 5; p.n` reads 5. Natively an object is a
// Swift struct VALUE (and an array a value too), so every binding, element, argument or closure that took it before
// the write holds its own copy and reads 0; Kotlin's data class is shared, as on the web. Rather than guessing which
// copies are harmless, a write is lowered silently only when it is PROVEN that nothing else holds what it changes:
//
// - the path's root is a local of this body (a `const` / `let`, declared once),
// - every container along the path (the local, and each object or array the path walks through, up to the object or
//   array the write changes) only ever holds FRESH literals: the local's initializer and every value stored into
//   that container (`o.inner = …`, `xs.push(…)`, `xs[i] = …`) is an object or array literal (a spread makes the parts
//   it brings in unknown), and
// - none of those containers, nor anything that holds one, was read as a value (bound, stored, passed, returned,
//   used as a method's receiver) before the write: earlier in the body, anywhere in the same loop, inside a
//   closure the local is not declared in, or anywhere at all when the write itself is inside such a closure. A
//   spread (`[...xs]`) hands on only the elements, and a `for … of` only walks the array (a write inside that loop
//   is named: natively the loop walks a copy).
//
// Every other write to a property or an element (through a parameter, a call's result, another local, an array
// element, a loop variable, or after such a read) is named. Some of them are safe, and that is accepted: the rule
// is what can be proven from the body alone, and that includes every root the body does not declare (a parameter,
// a module or component binding). The one exception is a native REFERENCE handle (`reference-handles.ts`: a binding
// holding the result of a `@pyreon/*` call, such as `ref.current = v`), which is one shared value natively too. The
// writes come from `write-sites.ts`, the list the `var` decision reads as well, so every `o.n++` in an initialiser,
// an argument, a ternary or an expression-bodied closure is judged.

import { childStatementLists } from './throw-lowering'
import { discardedCalls, ELEMENT_RESULT_METHODS, inPlaceLocals, namedCopyingCall, RECEIVER_RESULT_METHODS, walkedWriteCalls, walkedWriteLets } from './in-place-methods'
import { chainRoot, expressionWrites, MUTATING_METHODS, statementWrites } from './write-sites'
import { irSideTable } from './source-location'
import type { WriteSite } from './write-sites'
import type { ExprIR, StatementIR, TypeIR } from './types'

type LetStatement = Extract<StatementIR, { kind: 'let' }>

/**
 * Body `let`s whose `set` / `add` / `delete` / `clear` writes (straight through the local, or through a field of it,
 * `b.m.set(…)`) the check PROVED reach the only copy (#5172, #5340). Only these become a Swift `var` when the
 * initialiser is not a literal `new Map` / `new Set`: a `PyreonMap` is a value, and a `var` over a copy would take the
 * write with no sign of it. A write the check could not prove is a compile error instead (`collectionWriteError`).
 */
export const judgedCollectionLets = irSideTable(new WeakSet<LetStatement>())

/**
 * `set` / `add` / `delete` / `clear` calls through a field or element of a body local (`b.m.set(…)`) that the check
 * cannot tell is a `Map` / `Set`, so it could not prove them. The emitter, which knows the receiver's type, stops the
 * compile on one that is (#5340): its local stays a Swift `let`, and a `var` could change a copy.
 */
export const unprovenCollectionCalls = irSideTable(new WeakSet<ExprIR>())

/** Every body `let` such a call goes straight through, judged or not: the emitter names a Swift `let` it cannot change. */
export const collectionWrittenLets = irSideTable(new WeakSet<LetStatement>())
/** Where a read or write sits: its order in the body, the loops around it, and how many closures deep it is. */
type Site = { seq: number; loops: readonly number[]; depth: number }

type Write = Site & {
  root: string | undefined
  display: string
  containers: string[]
  call?: ExprIR | undefined
  /** A `Map` / `Set` write (`set` / `add` / `delete` / `clear`): the body `let` its path is rooted at, if any. */
  collection?: { decl: LetStatement | undefined; kind: 'Map' | 'Set' | 'Map or Set'; handedOnModule?: boolean } | undefined
}

/**
 * `returned`: the value leaves the body (or closure) it is read in, so no later write of that run can reach it.
 * `onlyLoop`: a `for … of` iteration of the path, which only a write inside that loop's body can disturb.
 * `at`: the statement of the body it stands in, not one of a closure.
 */
type Read = Site & { path: string; returned?: boolean; onlyLoop?: number; at?: StatementIR | undefined }

/** Methods whose result shares nothing with the receiver's elements (a primitive). */
const PRIMITIVE_RESULT_METHODS = new Set(['join', 'includes', 'indexOf', 'lastIndexOf', 'toString', 'toFixed', 'toLocaleString'])
/** What a spread or an unknown source stores: nothing below it is proven. */
const UNKNOWN = Symbol('unknown')

/** The warnings for `stmts` (a function or handler body): one per local, or root, written without proof of owning it. */
/** The roots a body does not declare that it may write: its parameters (judged), and native reference handles (not). */
export interface OuterRoots {
  readonly params: ReadonlySet<string>
  readonly handles: ReadonlySet<string>
  /** Roots the body does not declare that are a `Map` or a `Set` (a module or component binding, a typed parameter). */
  readonly collections: ReadonlySet<string>
  /** Roots the body does not declare that are an array (a module or component binding, a typed parameter). */
  readonly arrays: ReadonlySet<string>
  /** Fields of such roots declared as a `Map` / `Set`, as written (`b.m`, `b.inner.s`). */
  readonly collectionFields?: ReadonlySet<string> | undefined
  /** File functions that return a new `Map` / `Set` on every path: a call of one is its only copy. */
  readonly freshCollectionCalls?: ReadonlySet<string> | undefined
  /** File `Map` / `Set` bindings the file reads as a value somewhere: a write to one may miss a holder's copy. */
  readonly handedOnCollections?: ReadonlySet<string> | undefined
  /** Values the component keeps (kept-values.ts): their writes are judged once for the whole component, not here. */
  readonly kept?: ReadonlySet<string> | undefined
  /** Gets each write that is not proven to reach the only copy. */
  readonly onShared?: ((write: SharedWrite) => void) | undefined
}

/** A write to a local that something else holds too, as far as the check can tell. */
export interface SharedWrite {
  readonly root: LetStatement
  readonly display: string
  /** Which one, when the write is to a `Map` or a `Set`. */
  readonly collection: 'Map' | 'Set' | 'Map or Set' | undefined
  /** The statement of the body that hands the value on, or the name it was taken from. Nothing: it is no new value here. */
  readonly by: StatementIR | string | undefined
}

/** The check's verdict on one body: warnings for writes it names, errors for `Map` / `Set` writes it cannot prove. */
export interface OwnershipVerdict {
  readonly warnings: string[]
  readonly errors: string[]
}

/**
 * Built-in methods that call their callback during the call and do not keep it: its writes happen at that point, once
 * per element, like the body of a loop there. Only on a receiver known to be an array (or a `Map` / `Set` for
 * `forEach`): a user object's own `forEach` may keep the callback.
 */
const ARRAY_CALLBACK_METHODS = new Set([
  'forEach', 'map', 'filter', 'reduce', 'reduceRight', 'some', 'every', 'find', 'findIndex', 'findLast', 'findLastIndex',
  'flatMap', 'sort', 'toSorted',
])

/** Records what a path holds, and each field / element path inside an object or array literal it holds. */
function storeInto(stored: Map<string, (ExprIR | typeof UNKNOWN)[]>): (path: string, value: ExprIR | typeof UNKNOWN) => void {
  const store = (path: string, value: ExprIR | typeof UNKNOWN): void => {
    const branch = value === UNKNOWN ? undefined : unwrap(value)
    // `c ? a : b` holds what one of its branches holds.
    if (branch?.kind === 'ternary') {
      store(path, branch.then)
      store(path, branch.otherwise)

      return
    }
    stored.set(path, [...(stored.get(path) ?? []), value])
    if (value === UNKNOWN) return
    const v = unwrap(value)
    if (v.kind === 'object') {
      for (const f of v.fields) store(`${path}.${f.name}`, f.value)
      if ((v.spreads?.length ?? 0) > 0) store(`${path}.*`, UNKNOWN)
    } else if (v.kind === 'array') {
      for (const el of v.elements) store(`${path}[]`, el.kind === 'spread' ? UNKNOWN : el)
    } else if (freshArrayCall(v)) {
      store(`${path}[]`, UNKNOWN)
    }
  }

  return store
}

export function aliasedValueLocalWarnings(stmts: readonly StatementIR[], outer: OuterRoots): OwnershipVerdict {
  const scope = resolveScopes(stmts)
  const stored = new Map<string, (ExprIR | typeof UNKNOWN)[]>()
  const store = storeInto(stored)
  for (const [decl, id] of scope.decls) store(id, decl.expr)
  const { isCollection, callsNow } = receiverKinds(scope, stored, outer)
  // The loops each local is declared in: a loop around the declaration makes a NEW binding per iteration, so a read
  // and a write sharing only that loop do not share a value.
  const declLoops = new Map<string, readonly number[]>()
  // How many closures deep each local is declared: a closure reads or writes a local of its own like the body does.
  const declDepth = new Map<string, number>()

  const writes: Write[] = []
  const reads: Read[] = []
  // Warnings that are not about a write (a callback that takes the collection as an argument).
  const extra: string[] = []
  let seq = 0
  let loopSeq = 0
  // A callback run during the call is a loop of its own (negative ids, so the next statement loop's id stays known).
  let callbackSeq = 0
  // How many such callbacks the walk is inside: a `return` there hands a value to the call, not out of the body.
  let inCallback = 0
  /** The statement of `stmts` the walk is in. */
  let top: StatementIR | undefined
  const loops: number[] = []
  const site = (depth: number): Site => ({ seq, loops: [...loops], depth })
  const walk = (list: readonly StatementIR[], depth: number): void => {
    for (const s of list) {
      seq++
      if (list === stmts) top = s
      const declared = s.kind === 'let' ? scope.decls.get(s) : undefined
      if (declared !== undefined) {
        declLoops.set(declared, [...loops])
        declDepth.set(declared, depth)
      }
      recordWrites(statementWrites(s), site(depth), { scope, outer, isCollection, own: s.kind === 'expr' ? unwrap(s.expr) : undefined }, writes, store)
      const returned = s.kind === 'return'
      readValues(
        s,
        {
          use: (path, closure) =>
            reads.push({ ...site(closure ? depth + 1 : depth), at: top, path, returned: returned && !closure && inCallback === 0 }),
          iterate: (path) => reads.push({ ...site(depth), path, onlyLoop: loopSeq + 1 }),
          closureBody: (body) => walk(body, depth + 1),
          closureExpr: (body) => recordWrites(expressionWrites(body), site(depth + 1), { scope, outer, isCollection }, writes, store),
          callsNow,
          callback: ({ fn, receiver, method, display: shown, inClosure, visitBody }) => {
            const d = inClosure ? depth + 1 : depth
            // The collection itself as the callback's last argument (`xs.forEach((v, i, all) => …)`): the native
            // callbacks take one argument fewer, so it does not lower. Named, never a build failure with no message.
            const slot = method === 'reduce' || method === 'reduceRight' ? 3 : 2
            if (fn.params.length > slot) {
              const w = collectionArgumentWarning(shown, method, fn.params[slot]!)
              if (!extra.includes(w)) extra.push(w)
            }
            const id = -++callbackSeq
            loops.push(id)
            inCallback++
            // The call walks its receiver: a write to it from the callback is seen by the web's walk, not by a copy's.
            if (receiver !== undefined) reads.push({ ...site(d), path: receiver, onlyLoop: id })
            if (fn.stmts !== undefined && fn.stmts.length > 0) walk(fn.stmts, d)
            recordWrites(expressionWrites(fn.body), site(d), { scope, outer, isCollection }, writes, store)
            visitBody()
            inCallback--
            loops.pop()
          },
        },
        scope.ids,
      )
      const isLoop = s.kind === 'for-of' || s.kind === 'for-range' || s.kind === 'while' || s.kind === 'do-while'
      if (isLoop) loops.push(++loopSeq)
      for (const child of childStatementLists(s)) walk(child, depth)
      if (isLoop) loops.pop()
    }
  }
  walk(stmts, 0)

  const fresh = (path: string): boolean => {
    const values = stored.get(path)
    if (values === undefined || values.length === 0) return false
    const parentWildcard = /^(.*)\.[^.[\]]+$/.exec(path)
    if (parentWildcard !== null && stored.has(`${parentWildcard[1]}.*`)) return false

    return values.every((v) => v !== UNKNOWN && (['object', 'array', 'new-collection'].includes(unwrap(v).kind) || freshArrayCall(unwrap(v)) || freshCollectionCall(unwrap(v))))
  }
  // `mk()` where `mk` returns a new `Map` / `Set` on every path (and the body does not bind the name itself).
  const freshCollectionCall = (v: ExprIR): boolean => {
    if (v.kind !== 'call' || v.args.some((a) => a.kind === 'spread')) return false
    const callee = unwrap(v.callee)

    return callee.kind === 'identifier' && scope.free.has(callee) && (outer.freshCollectionCalls?.has(callee.name) ?? false)
  }
  const holds = (read: string, container: string): boolean =>
    container === read || container.startsWith(`${read}.`) || container.startsWith(`${read}[`)
  const before = (r: Read, w: Write): boolean => {
    const own = w.root === undefined ? [] : (declLoops.get(w.root) ?? [])
    const dd = w.root === undefined ? 0 : (declDepth.get(w.root) ?? 0)
    // Iterating it: only a write inside that loop changes what the iteration walks (natively it walks a copy).
    if (r.onlyLoop !== undefined) return w.loops.includes(r.onlyLoop)
    // Returned from the body or closure that owns the local: nothing of that run writes it afterwards.
    if (r.returned === true && r.depth <= dd && w.depth <= dd) return false

    return r.depth > dd || w.depth > dd || r.seq < w.seq || r.loops.some((l) => w.loops.includes(l) && !own.includes(l))
  }

  /** Who else holds what `w` changes: the statement that hands it on, or the name it came from. */
  const otherHolder = (w: Write): StatementIR | string | undefined => {
    const read = reads.find((r) => before(r, w) && w.containers.some((c) => holds(r.path, c)))
    if (read !== undefined) return read.at
    const from = w.containers.filter((c) => !fresh(c)).flatMap((c) => stored.get(c) ?? []).find((v) => v !== UNKNOWN && unwrap(v).kind === 'identifier')

    return from === undefined || from === UNKNOWN ? undefined : display(from)
  }

  const out = new Map<string, string>()
  const errors = new Map<string, string>()
  for (const w of writes) {
    const proven =
      w.root !== undefined &&
      w.containers.every(fresh) &&
      !reads.some((r) => before(r, w) && w.containers.some((c) => holds(r.path, c)))
    const root = proven || outer.onShared === undefined ? undefined : rootDecl(w.root, scope)
    if (root !== undefined) outer.onShared?.({ root, display: w.display, collection: w.collection?.kind, by: otherHolder(w) })
    const key = w.root ?? w.display
    // A `Map` / `Set` write: only a PROVEN one makes its local a Swift `var`; any other is a compile error, never a
    // write that builds and changes a copy (#5340).
    // Written while a loop or a callback run during the call walks it: its own failure, named on its own.
    const walked = reads.find((r) => r.onlyLoop !== undefined && w.loops.includes(r.onlyLoop) && w.containers.some((c) => holds(r.path, c)))
    if (w.collection !== undefined) {
      const walkedPath = walked?.path.replace(/#\d+/g, '').replace(/\[\]/g, '[…]')
      if (proven && w.collection.decl !== undefined) judgedCollectionLets.add(w.collection.decl)
      else if (!proven && !errors.has(key)) {
        const why = w.collection.handedOnModule === true ? handedOnModuleError(w.display, w.collection.kind) : collectionWriteError(w.display, w.collection.kind)
        errors.set(key, walkedPath === undefined ? why : iteratedWriteWarning(w.display, walkedPath))
      }
      continue
    }
    if (!proven && walked !== undefined) keepCopyingForm(w.call)
    if (!proven && walked !== undefined) out.set(key, iteratedWriteWarning(w.display, walked.path.replace(/#\d+/g, '').replace(/\[\]/g, '[…]')))
    else if (!proven && !out.has(key)) out.set(key, aliasedValueLocalWarning(w.display))
  }

  return { warnings: [...out.values(), ...extra], errors: [...errors.values()] }
}

/** A `Map` / `Set` write the check cannot prove reaches the only copy: what it says, why, and what builds instead. */
export function collectionWriteError(write: string, kind: 'Map' | 'Set' | 'Map or Set'): string {
  return (
    `The write to \`${write}\` changes a \`${kind}\` that is not proven to be its only copy: it comes from a parameter, a ` +
    `module binding, a call, another binding, a field or an element, or was handed on before the write. On the web ` +
    `every holder sees the change; on iOS a \`${kind}\` is a value, so the write would change a copy and the other ` +
    `holders would keep the old contents. Create it in this function (\`new ${kind === 'Set' ? 'Set' : 'Map'}(…)\`, or a ` +
    `helper that returns a new one on every path) and write it before handing it on, or write the module binding ` +
    `itself (\`M.set(…)\`) rather than a local that holds it. Reference semantics for shared ` +
    `collections are #5305.`
  )
}

/** A write to a module `Map` / `Set` that the file also hands on as a value somewhere. */
export function handedOnModuleError(write: string, kind: 'Map' | 'Set' | 'Map or Set'): string {
  return (
    `The write to \`${write}\` changes a module \`${kind}\` that this file also hands on as a value (binds it to another ` +
    `name, passes, stores or returns it). On the web every holder is the same \`${kind}\`; on iOS each one is a copy, ` +
    `so a holder would keep the old contents. Use \`${write}\` only through its methods and properties ` +
    `(\`${write}.get(…)\`, \`${write}.size\`) and do not hand it on. Reference semantics for shared collections are #5305.`
  )
}

export function collectionArgumentWarning(receiver: string, method: string, param: string): string {
  return (
    `The callback of \`${receiver}.${method}(…)\` takes the collection itself as its argument \`${param}\`. The native ` +
    `callbacks are not handed the collection, so this does not build on iOS or Android. Read \`${receiver}\` there ` +
    `instead of \`${param}\`, and drop the parameter.`
  )
}

export function iteratedWriteWarning(write: string, walked: string): string {
  return (
    `The write to \`${write}\` changes \`${walked}\` while a loop or a callback (\`forEach\`, \`map\`, …) walks it. The web's walk ` +
    `sees each change as it goes. Natively the change is not made in place there (Swift walks a copy taken before ` +
    `the walk, and Kotlin's list would throw ConcurrentModificationException), so it keeps its copying form. Walk a copy on purpose ` +
    `(\`[...${walked}]\`), or collect the changes and apply them after the walk.`
  )
}

export function aliasedValueLocalWarning(write: string): string {
  return (
    `The write to \`${write}\` is not proven to reach the only copy of what it changes: what it writes through comes ` +
    `from a parameter, a call, another binding or an element, or was bound, stored, passed or captured before the ` +
    `write. On the web all of those are one object, so every holder sees the write; natively an object is a struct ` +
    `VALUE on iOS, so a copy taken earlier keeps the old value (Kotlin's data class is shared, as on the web). Build ` +
    `the value in a fresh literal local and write it before handing it on, or build the final value in one literal.`
  )
}

/** A write to an array while it is walked keeps the copying form on both targets (and its `let` a Kotlin `listOf`). */
function keepCopyingForm(call: ExprIR | undefined): void {
  if (call === undefined) return
  walkedWriteCalls.add(call)
  for (const l of inPlaceLocals.get(call) ?? []) walkedWriteLets.add(l)
}

/** Array methods and constructors whose result is a NEW array (its elements are not proven fresh). */
export const FRESH_ARRAY_METHODS = new Set(['map', 'filter', 'slice', 'concat', 'flat', 'flatMap', 'toSorted', 'toReversed', 'toSpliced', 'with'])

/** `xs.map(f)`, `xs.slice()`, `Array.from(…)`, `str.split(sep)`, `new Array(n).fill(0)`: a new array no one else holds. */
export function freshArrayCall(e: ExprIR): boolean {
  if (e.kind !== 'call' || e.callee.kind !== 'member' || typeof e.callee.property !== 'string') return false
  const { object, property } = e.callee
  if (FRESH_ARRAY_METHODS.has(property)) return true
  const owner = unwrap(object)
  if (property === 'from' && owner.kind === 'identifier' && owner.name === 'Array') return true
  // `str.split(sep)`: a new array of new strings (no array method is named `split`).
  if (property === 'split') return true
  // `.fill`, `.sort`, `.reverse` and `.copyWithin` return their receiver.
  if (property === 'fill' || property === 'sort' || property === 'reverse' || property === 'copyWithin') {
    const r = unwrap(object)

    return r.kind === 'array' || freshArrayCall(r)
  }

  return false
}

type Stored = ReadonlyMap<string, readonly (ExprIR | typeof UNKNOWN)[]>

/**
 * What the body knows a receiver to be. A `Map` / `Set`: only there are `set` / `add` / `delete` / `clear` writes. An
 * array (or a `Map` / `Set` for `forEach`): only there does a built-in run its callback during the call. Followed
 * through what each local was given (`const r = src`, `arr[0]`, `mk()`), a literal or a new array, a declared type, a
 * typed parameter, a module binding, or a function declared to return one.
 */
function receiverKinds(scope: Scopes, stored: Stored, outer: OuterRoots) {
  const declared = (is: (t: TypeIR | undefined) => boolean): ReadonlySet<string> =>
    new Set([...scope.decls].filter(([decl]) => is(decl.declaredType)).map(([, id]) => id))
  const known = (
    direct: (t: ExprIR) => boolean,
    declaredIds: ReadonlySet<string>,
    names: ReadonlySet<string>,
    fields: ReadonlySet<string> = new Set(),
  ) => {
    const is = (target: ExprIR, seen: ReadonlySet<string>): boolean => {
      const t = unwrap(target)
      if (direct(t)) return true
      const alias = t.kind === 'identifier' ? scope.aliases.get(t) : undefined
      if (alias !== undefined) return is(alias, seen)
      const free = (e: ExprIR): boolean => e.kind === 'identifier' && scope.free.has(e) && names.has(e.name)
      if (t.kind === 'call') return free(unwrap(t.callee))
      const path = accessPath(t, scope.ids)
      // A field of a typed parameter or module binding (`b.m` where `b: Box` declares `m: Map<…>`).
      if (path === undefined) return free(t) || (freeRooted(t, scope) && fields.has(display(t)))
      if (declaredIds.has(path)) return true
      if (seen.has(path)) return false
      const values = stored.get(path) ?? []
      const next = new Set([...seen, path])
      // A field of a local nothing stored into directly (`const { m } = b`): the same field of what the local holds.
      if (values.length === 0 && t.kind === 'member') return fieldOfStored(t, next)

      return values.length > 0 && values.every((v) => v !== UNKNOWN && is(v, next))
    }
    const fieldOfStored = (t: Extract<ExprIR, { kind: 'member' }>, seen: ReadonlySet<string>): boolean => {
      const owner = accessPath(t.object, scope.ids)
      const values = owner === undefined ? [] : (stored.get(owner) ?? [])

      return values.length > 0 && values.every((v) => v !== UNKNOWN && is({ ...t, object: v }, seen))
    }

    return (target: ExprIR): boolean => is(target, new Set())
  }
  const isCollection = known((t) => t.kind === 'new-collection', declared(isCollectionType), outer.collections, outer.collectionFields)
  const isArray = known((t) => t.kind === 'array' || freshArrayCall(t), declared((t) => t?.kind === 'array'), outer.arrays)
  const callsNow = (receiver: ExprIR, method: string): boolean =>
    (ARRAY_CALLBACK_METHODS.has(method) && isArray(receiver)) || (method === 'forEach' && isCollection(receiver))

  return { isCollection, callsNow }
}

/** A `Map` / `Set` type as written (`Map<K, V>` parses to a type reference before it is normalised). */
export function isCollectionType(t: TypeIR | undefined): boolean {
  if (t === undefined) return false
  if (t.kind === 'map' || t.kind === 'set') return true

  return t.kind === 'typeRef' && (t.name === 'Map' || t.name === 'Set')
}

/** Without what TypeScript adds: `(f)()`, `f!()`. */
export function unwrap(e: ExprIR): ExprIR {
  let x = e
  while (x.kind === 'paren' || (x.kind === 'unary' && x.op === 'non-null')) x = x.kind === 'paren' ? x.inner : x.argument

  return x
}

/** Which `let` each identifier of the body reads (by its declaration's id), and each declaration's id. */
interface Scopes {
  readonly ids: WeakMap<ExprIR, string>
  readonly decls: Map<LetStatement, string>
  /** Identifiers bound by nothing in the body: a parameter, or a binding captured from the component or module. */
  readonly free: WeakSet<ExprIR>
  /**
   * A built-in callback's collection parameter (`m.forEach((v, k, mm) => …)`, `xs.map((x, i, all) => …)`): each of
   * its identifiers is the receiver itself.
   */
  readonly aliases: WeakMap<ExprIR, ExprIR>
}

/** The body `let` a `set` / `add` / `delete` / `clear` call goes straight through (`m.set(…)`, the callback's `mm.set(…)`). */
function markCollectionWrite(target: ExprIR, scope: Scopes): void {
  const id = target.kind === 'identifier' ? scope.ids.get(target) : undefined
  if (id === undefined) return
  for (const [decl, did] of scope.decls) if (did === id) collectionWrittenLets.add(decl)
}

/** The body `let` an access path is rooted at (`m#3`, `b#1.m`). */
function rootDecl(path: string | undefined, scope: Scopes): LetStatement | undefined {
  const id = path?.split(/[.[]/)[0]
  if (id === undefined) return undefined
  for (const [decl, did] of scope.decls) if (did === id) return decl

  return undefined
}

/** Which collection a write method names: `add` is a `Set`'s, `set` a `Map`'s, `delete` / `clear` either's. */
function collectionKindOf(method: string): 'Map' | 'Set' | 'Map or Set' {
  if (method === 'add') return 'Set'
  if (method === 'set') return 'Map'

  return 'Map or Set'
}

/** Whether the access chain is rooted at an identifier the body does not bind. */
function freeRooted(e: ExprIR, scope: Scopes): boolean {
  const root = chainRoot(e)

  return root.kind === 'identifier' && scope.free.has(root)
}

/**
 * Resolves every identifier of the body to the `let` it names, by block scope: a block's `let`s are visible in the
 * whole block and the blocks inside it, a loop variable or a closure parameter shadows them (and is not judged), and
 * two `let`s of one name in two blocks are two locals.
 */
export function resolveScopes(stmts: readonly StatementIR[]): Scopes {
  const ids = new WeakMap<ExprIR, string>()
  const decls = new Map<LetStatement, string>()
  const free = new WeakSet<ExprIR>()
  const aliases = new WeakMap<ExprIR, ExprIR>()
  let next = 0
  // A name bound to a local (its id), to a parameter that is not judged (`null`), or to a callback's collection
  // parameter (the receiver it is).
  const stack: Map<string, string | null | { receiver: ExprIR }>[] = []
  const lookup = (name: string): string | null | { receiver: ExprIR } | undefined => {
    for (let i = stack.length - 1; i >= 0; i--) if (stack[i]!.has(name)) return stack[i]!.get(name)

    return undefined
  }
  const identifier = (node: Extract<ExprIR, { kind: 'identifier' }>): void => {
    const id = lookup(node.name)
    if (typeof id === 'string') ids.set(node, id)
    else if (id === undefined) free.add(node)
    else if (id !== null) {
      aliases.set(node, id.receiver)
      const r = unwrap(id.receiver)
      const rid = r.kind === 'identifier' ? ids.get(r) : undefined
      if (rid !== undefined) ids.set(node, rid)
      else free.add(node)
    }
  }
  const expr = (n: unknown): void => {
    if (Array.isArray(n)) {
      for (const x of n) expr(x)
      return
    }
    if (n === null || typeof n !== 'object') return
    const node = n as ExprIR
    if (node.kind === 'identifier') {
      identifier(node)

      return
    }
    if (node.kind === 'arrow') {
      arrow(node, undefined)

      return
    }
    if (node.kind === 'call' && node.callee.kind === 'member' && ARRAY_CALLBACK_METHODS.has(String(node.callee.property))) {
      // `receiver.forEach((v, k, all) => …)`: `all` is the receiver.
      expr(node.callee)
      const receiver = node.callee.object
      const slot = node.callee.property === 'reduce' || node.callee.property === 'reduceRight' ? 3 : 2
      for (const a of node.args) {
        if (a.kind === 'arrow') arrow(a, { slot, receiver })
        else expr(a)
      }

      return
    }
    for (const [k, v] of Object.entries(node)) if (k !== 'kind') expr(v)
  }
  const arrow = (node: Extract<ExprIR, { kind: 'arrow' }>, collection: { slot: number; receiver: ExprIR } | undefined): void => {
    stack.push(
      new Map(
        node.params.map((p, i) => [p, collection !== undefined && i === collection.slot ? { receiver: collection.receiver } : null] as const),
      ),
    )
    if (node.stmts !== undefined) block(node.stmts)
    expr(node.body)
    stack.pop()
  }
  const block = (list: readonly StatementIR[]): void => {
    const own = new Map<string, string | null | { receiver: ExprIR }>()
    for (const s of list) {
      if (s.kind !== 'let') continue
      const id = `${s.name}#${next++}`
      own.set(s.name, id)
      decls.set(s, id)
    }
    stack.push(own)
    for (const s of list) {
      const children = childStatementLists(s)
      for (const [k, v] of Object.entries(s)) {
        if (k === 'kind' || (s.kind === 'let' && k === 'name') || NESTED_STATEMENT_KEYS.has(k)) continue
        expr(v)
      }
      // A case test (`case o.n++:`) is the switch's own expression; its bodies are the nested lists.
      if (s.kind === 'switch') for (const c of s.cases) expr(c.tests)
      const item = s.kind === 'for-of' || s.kind === 'for-range' ? s.item : undefined
      if (item !== undefined) stack.push(new Map([[item, null]]))
      for (const child of children) block(child)
      if (item !== undefined) stack.pop()
    }
    stack.pop()
  }
  block(stmts)

  return { ids, decls, free, aliases }
}

/** The path of an access chain rooted at a body local (`o.inner.n`, `xs[]`, `o.items[].n`), or undefined. */
function accessPath(e: ExprIR, ids: WeakMap<ExprIR, string>): string | undefined {
  const x = unwrap(e)
  if (x.kind === 'identifier') return ids.get(x)
  if (x.kind === 'member' && typeof x.property === 'string') {
    const base = accessPath(x.object, ids)

    return base === undefined ? undefined : `${base}.${x.property}`
  }
  if (x.kind === 'index') {
    const base = accessPath(x.object, ids)

    return base === undefined ? undefined : `${base}[]`
  }

  return undefined
}

/** How a written target reads in the warning: `o.inner.n`, `todos()[…].done`. */
export function describeAccess(e: ExprIR): string {
  return display(e)
}

function display(e: ExprIR): string {
  const x = unwrap(e)
  if (x.kind === 'identifier') return x.name
  if (x.kind === 'member') return `${display(x.object)}.${String(x.property)}`
  if (x.kind === 'index') return `${display(x.object)}[…]`
  if (x.kind === 'call') return `${display(x.callee)}(…)`

  return '…'
}

/** The containers a write changes or walks through: every prefix of `target` (and `target` itself when `inclusive`). */
function containersOf(path: string, inclusive: boolean): string[] {
  const out: string[] = []
  const re = /[.[]/g
  for (let m = re.exec(path); m !== null; m = re.exec(path)) out.push(path.slice(0, m.index))
  if (inclusive) out.push(path)

  return out
}

/** Records each write through a property or element (from `write-sites.ts`), and the values it stores. */
function recordWrites(
  ws: readonly WriteSite[],
  at: Site,
  { scope, outer, isCollection, own }: {
    readonly scope: Scopes
    readonly outer: OuterRoots
    readonly isCollection: (target: ExprIR) => boolean
    /** The statement's own expression: a call there discards its result. */
    readonly own?: ExprIR | undefined
  },
  writes: Write[],
  store: (path: string, value: ExprIR | typeof UNKNOWN) => void,
): void {
  const { ids } = scope
  const record = (
    target: ExprIR,
    inclusive: boolean,
    call?: ExprIR,
    collection?: Write['collection'],
  ): string | undefined => {
    // A new array no one else holds (`xs.filter(f).sort(cmp)`, `[a, b].reverse()`) is its own only copy.
    const direct = unwrap(target)
    if (direct.kind === 'array' || direct.kind === 'new-collection' || freshArrayCall(direct)) return undefined
    const path = accessPath(target, ids)
    // A native REFERENCE handle the body captures (a hook's handle, `ref.current`, a signal or store) is one shared
    // value natively too, so its writes are not judged. Every other root the body does not declare (a parameter, a
    // module or component binding) is: the body cannot see who else holds it.
    const root = chainRoot(target)
    if (root.kind === 'identifier' && scope.free.has(root) && !outer.params.has(root.name) && (outer.handles.has(root.name) || outer.kept?.has(root.name) === true)) return undefined
    // A `Map` / `Set` module binding written itself (`M.set(…)`, not a local holding it) that the file never hands on
    // as a value: the write reaches its only copy.
    const moduleRoot = collection !== undefined && direct === root && root.kind === 'identifier' && scope.free.has(root) && !outer.params.has(root.name) && outer.collections.has(root.name)
    if (moduleRoot && outer.handedOnCollections?.has(root.name) !== true) return undefined
    writes.push({
      ...at,
      root: path === undefined ? undefined : path.split(/[.[]/)[0],
      display: display(target),
      containers: path === undefined ? [] : containersOf(path, inclusive),
      call,
      collection: collection === undefined ? undefined : { ...collection, decl: rootDecl(path, scope), handedOnModule: moduleRoot },
    })

    return path
  }
  for (const w of ws) {
    const t = unwrap(w.target)
    if (w.kind === 'assign' && t.kind === 'identifier') {
      const id = ids.get(t)
      if (id !== undefined) store(id, w.op === '=' ? w.value : UNKNOWN)
      continue
    }
    if (w.kind === 'mutator') {
      if (w.collection === true) markCollectionWrite(t, scope)
      if (w.collection === true && !isCollection(t)) {
        if (t.kind !== 'identifier' && accessPath(t, ids) !== undefined) unprovenCollectionCalls.add(w.call)
        continue
      }
      // A copying `reverse` / `sort` / `fill` on a receiver no local roots is named by the emitter, with its reason.
      const named = w.collection !== true && namedCopyingCall(w.call, w.method, w.call === own || discardedCalls.has(w.call))
      const kind = w.collection === true ? collectionKindOf(w.method) : undefined
      const path = named ? accessPath(t, ids) : record(t, true, w.call, kind === undefined ? undefined : { decl: undefined, kind })
      if (path === undefined) continue
      for (const a of storedByMutator(w)) store(`${path}[]`, a.kind === 'spread' ? UNKNOWN : a)
      continue
    }
    if (t.kind !== 'member' && t.kind !== 'index') continue
    const path = record(t, false)
    if (path !== undefined && w.kind === 'assign') store(path, w.op === '=' ? w.value : UNKNOWN)
  }
}

/** The values a mutating call stores in its receiver (`xs.push(a, b)`, `xs.splice(i, n, a)`, `m.set(k, v)`, `s.add(v)`). */
function storedByMutator({ method, args, collection }: Extract<WriteSite, { kind: 'mutator' }>): readonly ExprIR[] {
  if (method === 'splice') return args.slice(2)
  if (method === 'fill') return args.slice(0, 1)
  if (method === 'push' || method === 'unshift' || method === 'add') return args
  if (method === 'set' && collection === true) return args.slice(1, 2)

  return []
}

const NESTED_STATEMENT_KEYS = new Set(['then', 'elseBody', 'body', 'cases', 'catchBody', 'finallyBody'])

/**
 * Calls `use` with the path of each VALUE read of a body local or a part of one in the statement's own expressions:
 * the longest access chain that is not itself accessed further, assigned or mutated. A method call reads its
 * receiver's elements (`xs.map(f)` hands them on) unless its result is a primitive. `closureBody` gets each
 * block-bodied closure's statements.
 */
interface ReadSinks {
  readonly use: (path: string, inClosure: boolean) => void
  /** A `for … of` over the path. */
  readonly iterate: (path: string) => void
  /** A block-bodied closure's statements. */
  readonly closureBody: (body: readonly StatementIR[]) => void
  /** Every closure's expression body (its own writes are recorded one closure deeper). */
  readonly closureExpr: (body: ExprIR) => void
  /** Whether `receiver.method(cb)` runs `cb` during the call, and the walk of such a callback in place. */
  readonly callsNow: (receiver: ExprIR, method: string) => boolean
  readonly callback: (c: {
    readonly fn: Extract<ExprIR, { kind: 'arrow' }>
    readonly receiver: string | undefined
    readonly method: string
    readonly display: string
    readonly inClosure: boolean
    readonly visitBody: () => void
  }) => void
}

function readValues(s: StatementIR, sinks: ReadSinks, ids: WeakMap<ExprIR, string>): void {
  const { use, iterate, closureBody, closureExpr, callsNow, callback } = sinks
  // A statement's own call discards its result.
  const discarded = s.kind === 'expr' ? unwrap(s.expr) : undefined
  // `receiver.method(…)`: whether it was handled here (a built-in's callback walked in place, or a method on a local).
  const methodCall = (node: Extract<ExprIR, { kind: 'call' }>, object: ExprIR, method: string, inClosure: boolean): boolean => {
    const receiver = accessPath(object, ids)
    if (callsNow(object, method)) {
      if (receiver !== undefined) use(`${receiver}[]`, inClosure)
      visit(receiver === undefined ? object : indexesOf(object), inClosure)
      for (const a of node.args) {
        if (a.kind === 'arrow' && a.async !== true) {
          callback({ fn: a, receiver, method, display: display(object), inClosure, visitBody: () => visit(a.body, inClosure) })
        }
        else visit(a, inClosure)
      }

      return true
    }
    if (receiver === undefined) return false
    if (!MUTATING_METHODS.has(method) && !PRIMITIVE_RESULT_METHODS.has(method)) use(`${receiver}[]`, inClosure)
    // An in-place method's USED result: `reverse` / `sort` / `fill` give the receiver itself (`const ys =
    // xs.reverse()` holds `xs`), `pop` / `shift` / `splice` its elements. A statement discards it.
    else if (node !== discarded && !discardedCalls.has(node) && RECEIVER_RESULT_METHODS.has(method)) use(receiver, inClosure)
    else if (node !== discarded && !discardedCalls.has(node) && ELEMENT_RESULT_METHODS.has(method)) use(`${receiver}[]`, inClosure)
    visitIndexes(object, (i) => visit(i, inClosure))
    visit(node.args, inClosure)

    return true
  }
  const visit = (n: unknown, inClosure: boolean): void => {
    if (Array.isArray(n)) {
      for (const x of n) visit(x, inClosure)
      return
    }
    if (n === null || typeof n !== 'object') return
    const node = n as ExprIR
    // `[...xs]` / `f(...xs)` hands on the elements, not the array: a later write to `xs[i]` changes no copy.
    const spread = node.kind === 'spread' ? accessPath(node.argument, ids) : undefined
    if (spread !== undefined && node.kind === 'spread') {
      use(`${spread}[]`, inClosure)
      visitIndexes(node.argument, (i) => visit(i, inClosure))

      return
    }
    const text = textArguments(node)
    if (text !== undefined) {
      // `String(xs)` and `JSON.stringify(xs)` write a text: nothing holds `xs` afterwards.
      for (const a of text) visit(accessPath(a, ids) === undefined ? a : indexesOf(a), inClosure)

      return
    }
    const path = accessPath(node, ids)
    if (path !== undefined) {
      use(path, inClosure)
      visitIndexes(node, (i) => visit(i, inClosure))

      return
    }
    if (node.kind === 'call' && node.callee.kind === 'member' && typeof node.callee.property === 'string' && methodCall(node, node.callee.object, node.callee.property, inClosure)) return
    if (node.kind === 'arrow') {
      if (node.stmts !== undefined && node.stmts.length > 0) closureBody(node.stmts)
      closureExpr(node.body)
      visit(node.body, true)

      return
    }
    for (const [k, v] of Object.entries(node)) if (k !== 'kind') visit(v, inClosure)
  }
  const own: unknown[] = []
  if (s.kind === 'assign') {
    // The target is written, not read; its index expressions and the value are read.
    visitIndexes(s.target, (i) => own.push(i))
    own.push(s.value)
  } else if (s.kind === 'for-of' && accessPath(s.iterable, ids) !== undefined) {
    // Each element is handed to the loop variable; the array itself is only walked.
    const path = accessPath(s.iterable, ids)!
    use(`${path}[]`, false)
    iterate(path)
    visitIndexes(s.iterable, (i) => own.push(i))
  } else if (s.kind === 'expr' && s.expr.kind === 'update') {
    visitIndexes(s.expr.argument, (i) => own.push(i))
  } else {
    for (const [k, v] of Object.entries(s)) {
      if (s.kind === 'let' && k === 'name') continue
      if (!NESTED_STATEMENT_KEYS.has(k) && k !== 'kind') own.push(v)
    }
    if (s.kind === 'switch') for (const c of s.cases) own.push(c.tests)
  }
  visit(own, false)
}

/** What a call that only writes a text gets: `JSON.stringify(x)`, `String(x)`, `console.log(x)`. */
function textArguments(e: ExprIR): readonly ExprIR[] | undefined {
  if (e.kind === 'json-stringify') return [e.arg]
  if (e.kind !== 'call') return undefined
  const callee = unwrap(e.callee)
  const owner = callee.kind === 'member' ? unwrap(callee.object) : callee

  return owner.kind === 'identifier' && owner.name === (callee.kind === 'member' ? 'console' : 'String') ? e.args : undefined
}

function indexesOf(e: ExprIR): ExprIR[] {
  const out: ExprIR[] = []
  visitIndexes(e, (i) => out.push(i))

  return out
}

/** The index expressions along an access chain (`xs[i].n` → `i`). */
function visitIndexes(e: ExprIR, visit: (i: ExprIR) => void): void {
  let x = unwrap(e)
  while (x.kind === 'member' || x.kind === 'index') {
    if (x.kind === 'index') visit(x.index)
    x = unwrap(x.object)
  }
}

export function unjudgedCollectionWarning(name: string, kind: 'Map' | 'Set'): string {
  return (
    `[Pyreon] \`${name}\` holds a \`${kind}\` that is changed in place, but the compiler cannot tell where it comes from ` +
    `(a call, a field or an element it cannot follow), so it cannot prove the write reaches the only copy. On iOS a ` +
    `\`${kind}\` is a value: the write would change a copy while every other holder keeps the old contents. Create it ` +
    `in this function (\`new ${kind}(…)\`, or a helper that returns a new one on every path) and write it before ` +
    `handing it on. A type annotation does not help: it says what the value is, not who else holds it. Reference ` +
    `semantics for shared collections are #5305.`
  )
}
