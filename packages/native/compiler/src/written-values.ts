// What an option of a package is, as far as the source says it: `columns: COLUMNS`, `...defaults`, `column('name')`.
//
// A package that reads its options at compile time (`createTableState`) reads literals. `valueOf` gives it the literal
// behind a name, a field, a spread and a call of a function of the file. A constant or function that such options alone
// read often has no native form of its own (its objects hold functions, or its type is one of the package), so it is left
// out of the file when nothing else reads it.

import { type Binding, bindingOf, madeIdentifier } from './binding'
import { substituteIdentifier } from './expr-utils'
import { hiddenName, namedIn } from './named-callbacks'
import { authorsNames } from './own-names'
import { walkScoped } from './scope-resolve'
import { cloneIr, irSideTable, type PlaceOf } from './source-location'
import type { ComponentIR, DeclIR, ExprIR, ModuleDeclIR, StatementIR } from './types'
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

const NOTHING = madeIdentifier('undefined')
const DEEPEST = 64

const isNothing = (e: ExprIR): boolean => (e.kind === 'identifier' && e.name === 'undefined') || (e.kind === 'literal' && (e.value === null || e.value === false))

const isFunctionOfFile = (binding: Binding | undefined): boolean => binding?.kind === 'app' && binding.is === 'function'

/** Whether `e` is the same each time it is read: literals and functions, and lists and objects of them. */
function isFixed(e: ExprIR): boolean {
  if (e.kind === 'literal' || e.kind === 'arrow') return true
  if (e.kind === 'paren') return isFixed(e.inner)
  if (e.kind === 'array') return e.elements.every(isFixed)
  if (e.kind === 'identifier') return isNothing(e) || isFunctionOfFile(bindingOf(e))

  return e.kind === 'object' && e.spreads === undefined && e.fields.every((f) => isFixed(f.value))
}

/** Whether `root` changes the value called `name` in place (`COLUMNS.push(…)`, `options.pageSize = 5`). */
function changes(root: unknown, name: string): boolean {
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
  if (target !== undefined && rootName(target) === name) return true

  return Object.values(root).some((child) => changes(child, name))
}

function rootName(e: ExprIR): string | undefined {
  if (e.kind === 'identifier') return e.name
  if (e.kind === 'member' || e.kind === 'index') return rootName(e.object)

  return e.kind === 'paren' ? rootName(e.inner) : undefined
}

/** `body` with names given values: a fixed value is written into it, the others are the arguments of a call. */
function given(values: readonly (readonly [name: string, value: ExprIR])[], body: ExprIR): ExprIR {
  const passed: (readonly [string, ExprIR])[] = []
  let inner = body
  for (const [name, value] of values) {
    const written = isFixed(value) ? substituteIdentifier(inner, name, value) : null
    if (written === null) passed.push([name, value])
    else inner = written
  }
  if (passed.length === 0) return inner

  return { kind: 'call', callee: { kind: 'arrow', params: passed.map(([name]) => name), body: inner }, args: passed.map(([, value]) => value) }
}

/** What the statements of a function return, as one expression, when they are `const` declarations, `if` and `return` only. */
export function returnedValue(stmts: readonly StatementIR[]): ExprIR | undefined {
  const [first, ...rest] = stmts
  if (first === undefined) return NOTHING
  if (first.kind === 'return') return first.expr ?? NOTHING
  if (first.kind === 'if') {
    const then = returnedValue([...first.then, ...cloneIr(rest)])
    const otherwise = returnedValue([...(first.elseBody ?? []), ...rest])

    return then === undefined || otherwise === undefined ? undefined : { kind: 'ternary', cond: first.cond, then, otherwise }
  }
  const body = first.kind === 'let' && first.mutable !== true ? returnedValue(rest) : undefined

  return first.kind !== 'let' || body === undefined ? undefined : given([[first.name, first.expr]], body)
}

/** One reading of a file: what it asks, and what it has read. */
interface Reading {
  readonly file: WrittenSources
  /** The declarations read, with the list that holds each. */
  readonly read: Map<object, object[]>
  readonly valueOf: (e: ExprIR, component: ComponentIR, bound?: readonly string[]) => ExprIR
}

const everythingIn = ({ components, helperFns, moduleDecls, others }: WrittenSources): readonly unknown[] => [
  ...components.flatMap((c) => [c.returnExpr, ...c.decls]),
  ...helperFns,
  ...moduleDecls,
  ...others,
]

/** Stops the build when `value`, written outside `component`, reads a name that the component has another one of. */
function checkHidden({ placeOf }: WrittenSources, at: ExprIR & { kind: 'identifier' }, value: ExprIR | readonly StatementIR[], component: ComponentIR, own: readonly string[]): void {
  const hidden = hiddenName(value, component, own)
  if (hidden === undefined) return
  throw new Error(`[Pyreon] ${placeOf(at)}: \`${at.name}\` reads \`${hidden}\` of the file, and the component \`${component.name}\` has another \`${hidden}\`. Its value is written into the component on iOS and Android, so rename one of the two.`)
}

/** Stops the build when `value`, written in another file, reads a name that only that file has. */
function checkImported({ imported, placeOf }: WrittenSources, at: ExprIR & { kind: 'identifier' }, value: ExprIR | readonly StatementIR[], own: readonly string[]): void {
  const here = new Set([...imported.helperFns, ...imported.moduleDecls].map((d) => d.name))
  walkScoped(value, own, (e, isBound) => {
    if (e.kind !== 'identifier' || bindingOf(e)?.kind !== 'app' || isBound(e.name) || here.has(e.name)) return false
    throw new Error(`[Pyreon] ${placeOf(at)}: \`${at.name}\` is declared in another file and reads \`${e.name}\` of that file. Its value is written into this file on iOS and Android, so declare \`${at.name}\` in this file.`)
  })
}

/** The value of the constant `name`, when the source gives it. */
function constant({ file, read }: Reading, at: ExprIR & { kind: 'identifier' }, component: ComponentIR): ExprIR | undefined {
  const { name } = at
  if (component.props.some((p) => p.name === name)) return undefined
  const own = component.decls.find((d) => 'name' in d && d.name === name)
  if (own !== undefined) {
    if (own.kind !== 'value' || changes([component.decls, component.returnExpr], name)) return undefined
    read.set(own, component.decls)

    return cloneIr(own.expr)
  }
  const { moduleDecls, imported } = file
  const list = moduleDecls.some((d) => d.name === name) ? moduleDecls : imported.moduleDecls
  const decl = list.find((d) => d.name === name)
  if (decl === undefined || decl.mutable || decl.reactive !== undefined || changes(everythingIn(file), name)) return undefined
  checkHidden(file, at, decl.initial, component, [])
  if (list === moduleDecls) read.set(decl, moduleDecls)
  else checkImported(file, at, decl.initial, [])

  return cloneIr(decl.initial)
}

function withExpressionBody(fn: ArrowExpr): ArrowExpr | undefined {
  if (fn.async === true) return undefined
  if (fn.stmts === undefined) return fn
  const body = returnedValue(fn.stmts)

  return body === undefined ? undefined : { kind: 'arrow', params: fn.params, body }
}

/** The function that `callee` is, as an arrow whose body is an expression. */
function functionOf(reading: Reading, callee: ExprIR, component: ComponentIR, bound: readonly string[]): ArrowExpr | undefined {
  if (callee.kind === 'paren') return functionOf(reading, callee.inner, component, bound)
  if (callee.kind === 'arrow') return withExpressionBody(callee)
  if (callee.kind !== 'identifier' || bound.includes(callee.name)) return undefined
  const { file, read } = reading
  const own = component.decls.find((d): d is FunctionDecl => d.kind === 'function' && d.name === callee.name)
  const fn = own ?? [...file.helperFns, ...file.imported.helperFns].find((h) => h.name === callee.name)
  if (fn === undefined) {
    const value = constant(reading, callee, component)

    return value?.kind === 'arrow' ? withExpressionBody(value) : undefined
  }
  const body = fn.async === true ? undefined : returnedValue(cloneIr(fn.body))
  if (body === undefined) return undefined
  const params = fn.params.map((p) => p.name)
  if (own === undefined) checkHidden(file, callee, fn.body, component, params)
  if (own !== undefined || file.helperFns.includes(fn)) read.set(fn, own === undefined ? file.helperFns : component.decls)
  else checkImported(file, callee, fn.body, params)

  return { kind: 'arrow', params, body }
}

/** `{ ...a, id: 'x' }` as one object, or as a ternary between two of them where a spread depends on a condition. */
function merged(reading: Reading, e: ObjectExpr, component: ComponentIR, bound: readonly string[]): ExprIR {
  const spreads = e.spreads ?? []
  const fields = new Map<string, ExprIR>()
  const add = (from: number): void => {
    for (const f of e.fields) if ((f.afterSpreads ?? spreads.length) === from) fields.set(f.name, f.value)
  }
  for (const [i, spread] of spreads.entries()) {
    add(i)
    const value = reading.valueOf(spread, component, bound)
    const choice = value.kind === 'logical' && value.op === '&&' ? { cond: value.left, then: value.right, otherwise: NOTHING } : value
    if ('cond' in choice && 'otherwise' in choice) {
      const branch = (x: ExprIR): ExprIR => merged(reading, { ...cloneIr(e), spreads: spreads.map((s, at) => (at === i ? x : cloneIr(s))) }, component, bound)

      return { kind: 'ternary', cond: choice.cond, then: branch(choice.then), otherwise: branch(choice.otherwise) }
    }
    if (isNothing(value)) continue
    if (value.kind !== 'object' || value.spreads !== undefined) return e
    for (const f of value.fields) fields.set(f.name, f.value)
  }
  add(spreads.length)

  return { kind: 'object', fields: [...fields].map(([name, value]) => ({ name, value })) }
}

function valueAt(reading: Reading, e: ExprIR, component: ComponentIR, bound: readonly string[]): ExprIR {
  const { valueOf } = reading
  if (e.kind === 'paren') return valueOf(e.inner, component, bound)
  if (e.kind === 'identifier') {
    const value = bound.includes(e.name) ? undefined : constant(reading, e, component)

    return value === undefined ? e : valueOf(value, component)
  }
  if (e.kind === 'member') {
    const object = valueOf(e.object, component, bound)
    const field = object.kind === 'object' && object.spreads === undefined ? object.fields.findLast((f) => f.name === e.property) : undefined

    return field === undefined ? e : valueOf(field.value, component, bound)
  }
  if (e.kind === 'object') {
    if (partial.has(e)) throw new Error(`[Pyreon] ${reading.file.placeOf(e)}: This object is read when the app is built for iOS and Android, and one of its keys is only known when the app runs, or is a getter or a number. Write a plain key.`)

    return e.spreads === undefined ? e : merged(reading, e, component, bound)
  }
  if (e.kind === 'array') return { ...e, elements: e.elements.flatMap((x) => (x.kind === 'spread' ? spreadOf(valueOf(x.argument, component, bound)) : [x])) }
  if (e.kind !== 'call') return e
  const fn = functionOf(reading, e.callee, component, bound)
  if (fn === undefined || e.args.some((a) => a.kind === 'spread')) return e
  const value = given(
    fn.params.map((name, i) => [name, valueOf(e.args[i] ?? NOTHING, component, bound)]),
    fn.body,
  )

  return value.kind === 'call' && value.callee.kind === 'arrow' ? value : valueOf(value, component, bound)
}

/** `...value` in a list: the elements, where the source gives them. */
const spreadOf = (value: ExprIR): ExprIR[] => (value.kind === 'array' ? value.elements : [{ kind: 'spread', argument: value }])

function settle({ file, read }: Reading): void {
  // One declaration can be read by another only, so a round that leaves one out is followed by another round.
  for (let isDone = false; !isDone; ) {
    isDone = true
    for (const [decl, list] of read) {
      const { name } = decl as { name: string }
      const isOfFile = list === file.moduleDecls || list === file.helperFns
      if ((isOfFile && file.exported.has(authorsNames(name))) || everythingIn(file).some((part) => part !== decl && namedIn(part, name) !== undefined)) continue
      list.splice(list.indexOf(decl), 1)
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
    valueOf: (e, component, bound = []) => {
      if (depth > DEEPEST) return e
      depth++
      try {
        return valueAt(reading, e, component, bound)
      } finally {
        depth--
      }
    },
  }

  return { valueOf: reading.valueOf, settle: () => settle(reading) }
}
