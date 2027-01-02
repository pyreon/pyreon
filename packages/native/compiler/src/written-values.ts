// What an option of a package is, as far as the source says it: `columns: COLUMNS`, `...defaults`, `column('name')`.
//
// A package that reads its options at compile time (`createTableState`) reads literals. `valueOf` gives it the literal
// behind a name, a field, a spread and a call of a function of the file. A constant or function that such options alone
// read often has no native form of its own (its objects hold functions, or its type is one of the package), so it is left
// out of the file when nothing else reads it.

import { type Binding, bindingOf, madeIdentifier } from './binding'
import { nextFreeName, substituteIdentifier, substituteMatching } from './expr-utils'
import { hiddenName, isSame, namedIn } from './named-callbacks'
import { authorsNames } from './own-names'
import { walkScoped } from './scope-resolve'
import { cloneIr, irSideTable, type PlaceOf } from './source-location'
import type { ComponentIR, DeclIR, ExprIR, ModuleDeclIR, StatementIR } from './types'
import { workedOut } from './worked-out'
import { MUTATING_METHODS } from './write-sites'

type FunctionDecl = Extract<DeclIR, { kind: 'function' }>
type ObjectExpr = Extract<ExprIR, { kind: 'object' }>
type ArrowExpr = Extract<ExprIR, { kind: 'arrow' }>

export interface WrittenValues {
  /**
   * The value that `e` stands for where `component` reads it: an object without spreads, a list whose spreads are not
   * lists the source gives, a ternary between two values, a call of an arrow (`((kind) => […])(props.kind)`) for a
   * function of the file. `e` itself where the source does not say more. `bound` are the names that `e` gets from an
   * arrow around it.
   */
  readonly valueOf: (e: ExprIR, component: ComponentIR, bound?: readonly string[]) => ExprIR
  /** Leaves out what was read by such options only. */
  readonly settle: () => void
}

/** What a file declares, and what else may read it. */
export interface WrittenSources {
  readonly components: readonly ComponentIR[]
  readonly helperFns: FunctionDecl[]
  readonly moduleDecls: ModuleDeclIR[]
  readonly others: readonly unknown[]
  /** The functions and constants that other files of the app export and this one imports. */
  readonly imported: { readonly helperFns: readonly FunctionDecl[]; readonly moduleDecls: readonly ModuleDeclIR[] }
  /** The names that the file exports: another file may read those. */
  readonly exported: ReadonlySet<string>
  readonly placeOf: PlaceOf
}

/** Object literals that lost an entry in the parse: a key known only at run time, a getter, a number. */
const partial = irSideTable(new WeakSet<object>())

export function recordPartial(literal: object): void {
  partial.add(literal)
}

const nothing = (): ExprIR => ({ kind: 'literal', value: null, undefined: true })
const DEEPEST = 64

const isUndefined = (e: ExprIR): boolean => (e.kind === 'identifier' && e.name === 'undefined') || (e.kind === 'literal' && e.undefined === true)
const isNothing = (e: ExprIR): boolean => isUndefined(e) || (e.kind === 'literal' && (e.value === null || e.value === false))

const isFunctionOfFile = (binding: Binding | undefined): boolean => binding?.kind === 'app' && binding.is === 'function'

/** Whether `e` is the same each time it is read: literals and functions, and lists and objects of them. */
function isFixed(e: ExprIR): boolean {
  if (e.kind === 'literal' || e.kind === 'arrow') return true
  if (e.kind === 'paren') return isFixed(e.inner)
  if (e.kind === 'array') return e.elements.every(isFixed)
  if (e.kind === 'identifier') return isNothing(e) || isFunctionOfFile(bindingOf(e))

  return e.kind === 'object' && e.spreads === undefined && e.fields.every((f) => isFixed(f.value))
}

/** Whether `root` changes the value that `binding` stands for in place (`COLUMNS.push(…)`, `options.pageSize = 5`). */
function changes(root: unknown, binding: Binding): boolean {
  if (root === null || typeof root !== 'object') return false
  const node = root as { kind?: string; target?: ExprIR; argument?: ExprIR; callee?: ExprIR }
  const target =
    node.kind === 'assign'
      ? node.target
      : node.kind === 'update'
        ? node.argument
        : node.kind === 'call' && node.callee?.kind === 'member' && MUTATING_METHODS.has(node.callee.property)
          ? node.callee.object
          : undefined
  const changed = target && rootOf(target)
  if (changed !== undefined && isSame(binding, bindingOf(changed))) return true

  return Object.values(root).some((child) => changes(child, binding))
}

/** The name that `e` starts with. */
function rootOf(e: ExprIR): ExprIR | undefined {
  if (e.kind === 'identifier') return e
  if (e.kind === 'member' || e.kind === 'index') return rootOf(e.object)

  return e.kind === 'paren' ? rootOf(e.inner) : undefined
}

/** The names that `e` reads and does not bind itself. */
function readsOf(e: ExprIR): ReadonlySet<string> {
  const reads = new Set<string>()
  walkScoped(e, [], (x, isBound) => {
    if (x.kind === 'identifier' && !isBound(x.name)) reads.add(x.name)

    return false
  })

  return reads
}

/** Whether `e` reads `name` where something in `e` binds one of `others`. */
function isReadUnder(e: ExprIR, name: string, others: ReadonlySet<string>): boolean {
  let isUnder = false
  walkScoped(e, [], (x, isBound) => {
    if (x.kind === 'identifier' && x.name === name && !isBound(name)) isUnder ||= [...others].some(isBound)

    return isUnder
  })

  return isUnder
}

/** `body` where `name` has no value, in statements too. `undefined` when the body gives it one. */
function without(name: string, body: ExprIR): ExprIR | undefined {
  const reads = new Set<unknown>()
  let isChanged = false
  walkScoped(body, [], (x, isBound) => {
    if (isBound(name)) return false
    if (x.kind === 'identifier' && x.name === name) reads.add(x)

    return false
  })
  const replaced = (node: unknown): unknown => {
    if (reads.has(node)) return nothing()
    if (node === null || typeof node !== 'object') return node
    const { kind, target, argument } = node as { kind?: string; target?: unknown; argument?: unknown }
    isChanged ||= (kind === 'assign' && reads.has(target)) || (kind === 'update' && reads.has(argument))
    for (const [key, part] of Object.entries(node)) {
      const next = replaced(part)
      if (next !== part) (node as Record<string, unknown>)[key] = next
    }

    return node
  }
  const result = replaced(body) as ExprIR

  return isChanged ? undefined : result
}

/** `body` with each `name(row)` as what `fn` gives for it: an arrow that is called where it stands has no type for `row` on iOS and Android. */
function applied(name: string, fn: ArrowExpr, body: ExprIR): ExprIR {
  if (fn.stmts !== undefined || fn.async === true) return body
  const isPlain = (arg: ExprIR): boolean => arg.kind === 'literal' || arg.kind === 'identifier'
  const resultFor = (call: ExprIR): ExprIR => {
    const args = call.kind === 'call' ? call.args : []
    const own = apart({ params: fn.params.map((param) => ({ name: param })), body: cloneIr(fn.body) }, new Set(args.flatMap((arg) => [...readsOf(arg)])))
    const result = own?.params.reduce<ExprIR | null>((to, param, i) => to && (isReadUnder(to, param.name, readsOf(args[i]!)) ? null : substituteIdentifier(to, param.name, args[i]!)), own.body)

    return result ? grouped(result) : call
  }

  return (
    substituteMatching(body, {
      matches: (e) => e.kind === 'call' && e.callee.kind === 'identifier' && e.callee.name === name && e.args.length === fn.params.length && e.args.every(isPlain),
      replacement: resultFor,
      shadow: name,
    }) ?? body
  )
}

/**
 * `body` with the value of one name: a fixed value is written into it, any other one is the argument of a call.
 * `undefined` when the value reads a name that is something else where `body` reads this one.
 */
function given(name: string, value: ExprIR, body: ExprIR): ExprIR | undefined {
  if (isUndefined(value)) return without(name, body)
  if (isFixed(value)) {
    if (isReadUnder(body, name, readsOf(value))) return undefined
    const written = substituteIdentifier(value.kind === 'arrow' ? applied(name, value, body) : body, name, value)
    if (written !== null) return written
  }
  // One call for the names of one function: `((first, last) => …)(a, b)`.
  if (body.kind === 'call' && body.callee.kind === 'arrow' && !body.callee.params.includes(name) && !body.args.some((a) => readsOf(a).has(name))) {
    return { ...body, callee: { ...body.callee, params: [name, ...body.callee.params] }, args: [value, ...body.args] }
  }

  return { kind: 'call', callee: { kind: 'arrow', params: [name], body }, args: [value] }
}

/** A function whose body is an expression. */
interface Callable {
  readonly params: readonly { readonly name: string; readonly defaultValue?: ExprIR | undefined }[]
  readonly body: ExprIR
}

/** `fn` whose parameters have none of the names `taken`, which its arguments read where it is called. */
function apart({ params, body }: Callable, taken: ReadonlySet<string>): Callable | undefined {
  const used = new Set([...taken, ...readsOf({ kind: 'arrow', params: [], body }), ...params.map((p) => p.name)])
  const renamed = new Map<string, string>()
  for (const { name } of params) {
    if (!taken.has(name)) continue
    const own = nextFreeName(name, (free) => used.has(free) || isReadUnder(body, name, new Set([free])))
    used.add(own)
    renamed.set(name, own)
  }
  const inOwnNames = (e: ExprIR): ExprIR | null => [...renamed].reduce<ExprIR | null>((to, [name, own]) => to && substituteIdentifier(to, name, madeIdentifier(own)), e)
  const own = params.map((p) => ({ name: renamed.get(p.name) ?? p.name, defaultValue: p.defaultValue && inOwnNames(p.defaultValue) }))
  const written = inOwnNames(body)

  return written === null || own.some((p) => p.defaultValue === null) ? undefined : { params: own as Callable['params'], body: written }
}

const grouped = (e: ExprIR): ExprIR => (e.kind === 'ternary' || e.kind === 'logical' || e.kind === 'binary' ? { kind: 'paren', inner: e } : e)

/** What `fn` gives for `args`. A parameter without an argument has its default, which sees the parameters before it. */
function called(fn: Callable, args: readonly ExprIR[]): ExprIR | undefined {
  const own = apart(fn, new Set(args.flatMap((a) => [...readsOf(a)])))
  if (own === undefined) return undefined
  const valueOf = (i: number, byDefault: ExprIR | undefined): ExprIR => {
    const arg = args[i] ?? nothing()
    if (byDefault === undefined || (byDefault.kind === 'literal' && byDefault.value === null)) return arg
    if (isUndefined(arg)) return cloneIr(byDefault)

    return isFixed(arg) ? arg : { kind: 'logical', op: '??', left: grouped(arg), right: grouped(cloneIr(byDefault)) }
  }

  const values: ExprIR[] = []
  for (const [i, { defaultValue }] of own.params.entries()) {
    const seen = values.reduce((value, before, at) => (isFixed(before) ? (given(own.params[at]!.name, before, value) ?? value) : value), valueOf(i, defaultValue))
    values.push(workedOut(seen))
  }
  const result = own.params.reduceRight<ExprIR | undefined>((body, p, i) => body && given(p.name, values[i]!, body), own.body)

  return result && workedOut(result)
}

/** What the statements of a function return, as one expression, when they are `const` declarations, `if` and `return` only. */
export function returnedValue(stmts: readonly StatementIR[]): ExprIR | undefined {
  const [first, ...rest] = stmts
  if (first === undefined) return nothing()
  if (first.kind === 'return') return first.expr ?? nothing()
  if (first.kind === 'if') {
    const then = returnedValue([...first.then, ...cloneIr(rest)])
    const otherwise = returnedValue([...(first.elseBody ?? []), ...rest])

    return then === undefined || otherwise === undefined ? undefined : { kind: 'ternary', cond: first.cond, then, otherwise }
  }
  const body = first.kind === 'let' && first.mutable !== true ? returnedValue(rest) : undefined

  return first.kind !== 'let' || body === undefined ? undefined : given(first.name, first.expr, body)
}

/** The place a value is written into. */
interface Site {
  readonly component: ComponentIR
  /** The names that `e` gets from the arrows around it. */
  readonly bound: readonly string[]
  /** The names that the arrows around the place bind: a value from elsewhere must not read one of them. */
  readonly around: readonly string[]
}

/** A declaration that was read: the list that holds it, and what a name that stands for it is bound to. */
interface Read {
  readonly list: object[]
  readonly binding: Binding
}

/** One reading of a file: what it asks, and what it has read. */
interface Reading {
  readonly file: WrittenSources
  readonly read: Map<object, Read>
  readonly valueOf: (e: ExprIR, site: Site) => ExprIR
}

type Name = Extract<ExprIR, { kind: 'identifier' }>

const everythingIn = ({ components, helperFns, moduleDecls, others }: WrittenSources): readonly unknown[] => [
  ...components.flatMap((c) => [c.returnExpr, ...c.decls]),
  ...helperFns,
  ...moduleDecls,
  ...others,
]

/** Everything in a declaration that runs when it is read: a function with the defaults of its parameters. */
const codeOf = (value: ExprIR | FunctionDecl): readonly (ExprIR | FunctionDecl)[] =>
  value.kind === 'function' ? [value, ...value.params.flatMap((p): ExprIR[] => (p.defaultValue === undefined ? [] : [{ kind: 'arrow', params: value.params.map((q) => q.name), body: p.defaultValue }]))] : [value]

/** Stops the build when `value` reads a name that is something else at `site`. `isOwn`: the component declares it, not the file. */
function checkHidden({ placeOf }: WrittenSources, at: Name, value: ExprIR | FunctionDecl, { component, around }: Site, isOwn: boolean): void {
  const ofComponent = new Set(isOwn ? [] : [...component.props, ...component.decls].flatMap((d) => ('name' in d ? [d.name as string] : [])))
  const hidden = codeOf(value).map((code) => hiddenName(code, (name) => around.includes(name) || ofComponent.has(name))).find((name) => name !== undefined)
  if (hidden === undefined) return
  const owner = isOwn ? 'component' : 'file'
  const other = around.includes(hidden) ? 'a function around this place' : `the component \`${component.name}\``
  throw new Error(`[Pyreon] ${placeOf(at)}: \`${at.name}\` reads \`${hidden}\` of the ${owner}, and ${other} has another \`${hidden}\`. Its value is written into this place on iOS and Android, so rename one of the two.`)
}

/** Stops the build when `value`, written in another file, reads a name that only that file has. */
function checkImported({ imported, placeOf }: WrittenSources, at: Name, value: ExprIR | FunctionDecl): void {
  const here = new Set([...imported.helperFns, ...imported.moduleDecls].map((d) => d.name))
  for (const code of codeOf(value)) {
    walkScoped(code.kind === 'function' ? code.body : code, [], (e) => {
      if (e.kind !== 'identifier' || bindingOf(e)?.kind !== 'app' || here.has(e.name)) return false
      throw new Error(`[Pyreon] ${placeOf(at)}: \`${at.name}\` is declared in another file and reads \`${e.name}\` of that file. Its value is written into this file on iOS and Android, so declare \`${at.name}\` in this file.`)
    })
  }
}

/** A constant or a function that a name stands for. */
interface Declared {
  readonly decl: object
  readonly value: ExprIR | FunctionDecl
  readonly binding: Binding
  /** What holds it: the component, this file, or another file. */
  readonly list: object[] | undefined
  readonly isOwn: boolean
}

/** What `at` stands for, when the source gives its value: a parameter, a prop and a value that changes have none. */
function declared({ component, bound }: Site, { moduleDecls, helperFns, imported, ...file }: WrittenSources, at: Name): Declared | undefined {
  const binding = bindingOf(at)
  const isNamed = (d: object): boolean => 'name' in d && d.name === at.name
  if (binding?.kind === 'local') {
    const decl = bound.includes(at.name) ? undefined : component.decls.find(isNamed)
    if (decl?.kind === 'function') return { decl, value: decl, binding, list: component.decls, isOwn: true }

    return decl?.kind !== 'value' || changes([component.decls, component.returnExpr], binding) ? undefined : { decl, value: decl.expr, binding, list: component.decls, isOwn: true }
  }
  if (binding?.kind !== 'app') return undefined
  const fn = helperFns.find(isNamed) ?? imported.helperFns.find(isNamed)
  if (fn !== undefined) return { decl: fn, value: fn, binding, list: helperFns.includes(fn) ? helperFns : undefined, isOwn: false }
  const decl = moduleDecls.find(isNamed) ?? imported.moduleDecls.find(isNamed)
  if (decl === undefined || decl.mutable || decl.reactive !== undefined || changes(everythingIn({ moduleDecls, helperFns, imported, ...file }), binding)) return undefined

  return { decl, value: decl.initial, binding, list: moduleDecls.includes(decl) ? moduleDecls : undefined, isOwn: false }
}

/** The value that `at` stands for, to be written into the place. */
function take({ file, read }: Reading, at: Name, { decl, value, binding, list, isOwn }: Declared, site: Site): ExprIR | FunctionDecl {
  checkHidden(file, at, value, site, isOwn)
  if (list === undefined) checkImported(file, at, value)
  else read.set(decl, { list, binding })

  return value
}

/** The function that `callee` is. */
function functionOf(reading: Reading, callee: ExprIR, site: Site): Callable | undefined {
  if (callee.kind === 'paren') return functionOf(reading, callee.inner, site)
  const named = callee.kind === 'identifier' ? declared(site, reading.file, callee) : undefined
  const fn = callee.kind === 'identifier' ? named && take(reading, callee, named, site) : callee
  if ((fn?.kind !== 'function' && fn?.kind !== 'arrow') || fn.async === true) return undefined
  const stmts = fn.kind === 'function' ? fn.body : fn.stmts
  const body = stmts === undefined ? cloneIr((fn as ArrowExpr).body) : returnedValue(cloneIr(stmts))

  if (body === undefined) return undefined
  if (fn.kind === 'arrow') return { params: fn.params.map((name) => ({ name })), body }
  const names = { ...site, bound: [...site.bound, ...fn.params.map((p) => p.name)] }

  return { params: fn.params.map((p) => ({ name: p.name, defaultValue: p.defaultValue && reading.valueOf(cloneIr(p.defaultValue), names) })), body }
}

/** `{ ...a, id: 'x' }` as one object, or as a ternary between two of them where a spread depends on a condition. */
function merged(reading: Reading, e: ObjectExpr, site: Site): ExprIR {
  const spreads = e.spreads ?? []
  const fields = new Map<string, ExprIR>()
  const add = (from: number): void => {
    for (const f of e.fields) if ((f.afterSpreads ?? spreads.length) === from) fields.set(f.name, f.value)
  }
  for (const [i, spread] of spreads.entries()) {
    add(i)
    const value = reading.valueOf(spread, site)
    const choice = value.kind === 'logical' && value.op === '&&' ? { cond: value.left, then: value.right, otherwise: nothing() } : value
    if ('cond' in choice && 'otherwise' in choice) {
      const branch = (x: ExprIR): ExprIR => merged(reading, { ...cloneIr(e), spreads: spreads.map((s, at) => (at === i ? x : cloneIr(s))) }, site)

      return { kind: 'ternary', cond: choice.cond, then: branch(choice.then), otherwise: branch(choice.otherwise) }
    }
    if (isNothing(value)) continue
    if (value.kind !== 'object' || value.spreads !== undefined) return e
    for (const f of value.fields) fields.set(f.name, f.value)
  }
  add(spreads.length)

  return { kind: 'object', fields: [...fields].map(([name, value]) => ({ name, value })) }
}

function valueAt(reading: Reading, e: ExprIR, site: Site): ExprIR {
  const valueOf = (x: ExprIR): ExprIR => reading.valueOf(x, site)
  if (e.kind === 'paren') return valueOf(e.inner)
  if (e.kind === 'identifier') {
    const named = declared(site, reading.file, e)
    // A function stays a name.
    if (named === undefined || named.value.kind === 'function') return e

    return reading.valueOf(cloneIr(take(reading, e, named, site) as ExprIR), { ...site, bound: [] })
  }
  if (e.kind === 'member') {
    const object = valueOf(e.object)
    const field = object.kind === 'object' && object.spreads === undefined ? object.fields.findLast((f) => f.name === e.property) : undefined

    return field === undefined ? e : valueOf(field.value)
  }
  if (e.kind === 'object') {
    if (partial.has(e)) throw new Error(`[Pyreon] ${reading.file.placeOf(e)}: This object is read when the app is built for iOS and Android, and one of its keys is only known when the app runs, or is a getter or a number. Write a plain key.`)

    return e.spreads === undefined ? e : merged(reading, e, site)
  }
  if (e.kind === 'array') return { ...e, elements: e.elements.flatMap((x) => (x.kind === 'spread' ? spreadOf(valueOf(x.argument)) : [x])) }
  if (e.kind !== 'call') return e
  const fn = functionOf(reading, e.callee, site)
  if (fn === undefined || e.args.some((a) => a.kind === 'spread')) return e
  const value = called(fn, e.args.map(valueOf))
  if (value === undefined) throw new Error(`[Pyreon] ${reading.file.placeOf(e)}: This call is read when the app is built for iOS and Android, and a function that is given to it reads a name that the called function has another one of. Rename one of the two.`)

  return value.kind === 'call' && value.callee.kind === 'arrow' ? value : valueOf(value)
}

/** `...value` in a list: the elements, where the source gives them. */
const spreadOf = (value: ExprIR): ExprIR[] => (value.kind === 'array' ? value.elements : [{ kind: 'spread', argument: value }])

function settle({ file, read }: Reading): void {
  // One declaration can be read by another only, so a round that leaves one out is followed by another round.
  for (let isDone = false; !isDone; ) {
    isDone = true
    for (const [decl, { list, binding }] of read) {
      const isOfFile = list === file.moduleDecls || list === file.helperFns
      if ((isOfFile && file.exported.has(authorsNames((decl as { name: string }).name))) || everythingIn(file).some((part) => part !== decl && namedIn(part, binding) !== undefined)) continue
      if (list.includes(decl)) list.splice(list.indexOf(decl), 1)
      read.delete(decl)
      isDone = false
    }
  }
}

export function writtenValues(file: WrittenSources): WrittenValues {
  /** How many values deep the current one is read: a function that calls itself has no end. */
  let depth = 0
  const reading: Reading = {
    file,
    read: new Map(),
    valueOf: (e, site) => {
      if (depth > DEEPEST) return e
      depth++
      try {
        return valueAt(reading, e, site)
      } finally {
        depth--
      }
    },
  }

  return { valueOf: (e, component, bound = []) => reading.valueOf(e, { component, bound, around: bound }), settle: () => settle(reading) }
}
