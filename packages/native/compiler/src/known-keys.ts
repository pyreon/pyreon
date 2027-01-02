// `r['name']` and `r[KEY]`. On the web they are `r.name`. Natively a type has fixed fields and no subscript, so a key that is
// known when the code is compiled becomes the field, and any other key is reported. A `Record`, a list and a text keep the
// subscript: they have one.

import { constInitializer, frozenLiteral } from './const-initializer'
import { forEachExpr } from './expr-walk'
import { type InferenceCtx, inferType, unwrapOptionalType } from './infer-type'
import { placeOf } from './parsed-binding'
import { staticPropKey, unwrapTypeLayers } from './plugin-ast'
import { sameType } from './type-unify'
import type { ExprIR, JsxElementIR, TypeIR } from './types'
import { chainRoot } from './write-sites'

// oxc's ESTree output, read structurally.
// oxlint-disable-next-line typescript/no-explicit-any
type Node = any
type IndexRead = Extract<ExprIR, { kind: 'index' }>
type FieldRead = Extract<ExprIR, { kind: 'member' }>
type ArrowIR = Extract<ExprIR, { kind: 'arrow' }>

interface Variable {
  readonly declarator: Node
  readonly isConst: boolean
}

/** Each variable of a file that starts with a value (`KEY = 'name'`), by the place of its name. */
const variables = new WeakMap<object, ReadonlyMap<number, Variable>>()

function variablesOf(program: Node): ReadonlyMap<number, Variable> {
  const known = variables.get(program)
  if (known !== undefined) return known
  const found = new Map<number, Variable>()
  const visit = (node: Node): void => {
    if (node === null || typeof node !== 'object') return
    if (node.type === 'VariableDeclaration') {
      for (const one of node.declarations as Node[]) {
        if (one.id.type === 'Identifier' && one.init != null) found.set(one.id.start, { declarator: one, isConst: node.kind === 'const' })
      }
    }
    for (const part of Object.values(node)) visit(part)
  }
  visit(program)
  variables.set(program, found)

  return found
}

/** The variable that the name `node` stands for, in this file. */
function variableOf(node: Node, program: Node): Variable | undefined {
  const place = placeOf(node)
  const at = place === undefined || 'made' in place ? undefined : place.declaration?.id.start

  return at === undefined ? undefined : variablesOf(program).get(at)
}

/** What was followed so far: `const a = b; const b = a` ends. */
type Followed = ReadonlySet<Node>

/** `written` without the layers that only say a type, through the names of `const`s, and the declarations on the way. */
function valueOf(written: Node, program: Node, followed: Followed): { readonly node: Node; readonly through: readonly Node[] } {
  const through: Node[] = []
  let node = unwrapTypeLayers(written)
  while (node?.type === 'Identifier') {
    const next = variableOf(node, program)
    if (next?.isConst !== true || followed.has(next.declarator) || through.includes(next.declarator)) break
    through.push(next.declarator)
    node = unwrapTypeLayers(next.declarator.init)
  }

  return { node, through }
}

/** The text of the field `name` in a type that allows no other: `{ first: 'name' }`. */
function onlyText(type: Node, name: string): string | undefined {
  const members = type?.type === 'TSTypeLiteral' ? (type.members as Node[]) : []
  const field = members.find((m) => m.type === 'TSPropertySignature' && m.computed !== true && (m.key.name ?? m.key.value) === name)
  const text = field?.typeAnnotation?.typeAnnotation

  return text?.type === 'TSLiteralType' && typeof text.literal.value === 'string' ? (text.literal.value as string) : undefined
}

/**
 * The text that the field `name` of a constant object always has. A `const` holds the same object for ever, but its fields
 * can be written: `as const`, `Object.freeze(…)` and a type that allows one text say that they are not.
 */
function constantField(object: Node, name: string, program: Node, followed: Followed): string | undefined {
  const { through } = valueOf(object, program, followed)
  const type = through.map((one) => one.id.typeAnnotation?.typeAnnotation).find((one) => one != null)
  const text = onlyText(type, name)
  if (text !== undefined) return text
  const init = through.at(-1)?.init ?? object
  const { node, literal } = constInitializer(init)
  const fields = unwrapTypeLayers(frozenLiteral(unwrapTypeLayers(init))) ?? (literal && type === undefined ? node : undefined)
  if (fields?.type !== 'ObjectExpression') return undefined
  const field = (fields.properties as Node[]).findLast((prop) => prop.type === 'SpreadElement' || staticPropKey(prop) === name)

  return field?.type === 'Property' ? knownKey(field.value, program, new Set([...followed, ...through])) : undefined
}

/** The text of a key that is known when the code is compiled: `'name'`, `KEY`, `KEYS.name`. */
export function knownKey(written: Node, program: Node, followed: Followed = new Set()): string | undefined {
  const { node: key, through } = valueOf(written, program, followed)
  if (key?.type === 'MemberExpression') {
    const inside = new Set([...followed, ...through])
    const name = key.computed === true ? knownKey(key.property, program, inside) : (key.property.name as string)

    return name === undefined ? undefined : constantField(key.object, name, program, inside)
  }
  if (key?.type !== 'TemplateLiteral' && typeof key?.value !== 'string') return undefined

  return staticPropKey({ type: 'Property', computed: true, key })
}

/**
 * The names of the fields of an object whose type nobody wrote: `const LIMITS = { min: 1, max: 9 }`, or a field of it. Its
 * native type is made from the literal, so it has these fields and no subscript. Undefined for everything else.
 */
export function literalFields(object: Node, program: Node): ReadonlySet<string> | undefined {
  const names = literalOf(object, program, new Set())?.properties.map((prop: Node) => staticPropKey(prop)) as (string | undefined)[] | undefined

  return names === undefined || names.includes(undefined) ? undefined : new Set(names as string[])
}

/** The object literal that a variable without a type of its own starts with, or a field of one. */
function literalOf(written: Node, program: Node, followed: Followed): Node | undefined {
  const { node } = constInitializer(written)
  if (node?.type === 'ObjectExpression') return node
  if (node?.type === 'MemberExpression') {
    const name = node.computed === true ? knownKey(node.property, program) : (node.property.name as string)
    const field = (literalOf(node.object, program, followed)?.properties as Node[] | undefined)?.findLast((prop) => staticPropKey(prop) === name)

    return name === undefined || field === undefined ? undefined : literalOf(field.value, program, followed)
  }
  const declarator = node?.type === 'Identifier' ? variableOf(node, program)?.declarator : undefined
  if (declarator === undefined || declarator.id.typeAnnotation != null || followed.has(declarator)) return undefined

  return literalOf(declarator.init, program, new Set([...followed, declarator]))
}

/** `r[KEY]` as the read of a field and the type of it, when `r` has a field of that name. */
export function keyedField(e: IndexRead, ctx: InferenceCtx): { read: FieldRead; type: TypeIR } | undefined {
  if (e.key === undefined || e.hasFields === false || isUntyped(e, ctx)) return undefined
  if (!hasFields(e.object, ctx) && !(e.key === 'length' && hasLength(e.object, ctx))) return undefined
  const read: FieldRead = { kind: 'member', object: e.object, property: e.key, ...(e.optional === true ? { optional: true } : {}) }
  const type = inferType(read, ctx)

  return type.kind === 'unknown' ? undefined : { read, type }
}

function hasLength(object: ExprIR, ctx: InferenceCtx): boolean {
  const { kind } = unwrapOptionalType(inferType(object, ctx))

  return kind === 'array' || kind === 'string'
}

/** Whether the type of `object` has fixed fields, or it is the props of a component. */
function hasFields(object: ExprIR, ctx: InferenceCtx): boolean {
  if (object.kind === 'identifier' && object.name === ctx.propsParamName && !ctx.locals.has(object.name)) return true
  const type = unwrapOptionalType(inferType(object, ctx))
  if (type.kind === 'unknown') return object.kind === 'identifier' && ctx.objectLocals.has(object.name)

  return isFieldsType(type, ctx)
}

function isFieldsType(type: TypeIR, ctx: InferenceCtx): boolean {
  return type.kind === 'object' || (type.kind === 'typeRef' && ctx.structs.has(type.name))
}

/** Whether something in a node is read by a key or an index. Asked once for each node. */
const holding = new WeakMap<object, boolean>()

function holdsRead(node: object): boolean {
  const known = holding.get(node)
  if (known !== undefined) return known
  holding.set(node, false)
  let holds = isIndexRead(node)
  for (const part of Object.values(node)) if (part !== null && typeof part === 'object') holds = holdsRead(part as object) || holds
  holding.set(node, holds)

  return holds
}

const isIndexRead = (node: object): node is IndexRead => (node as Partial<IndexRead>).kind === 'index'

/** What the blocks and callbacks around a read declare. */
interface Declared {
  /** Names that have no type yet. The parameter of a callback has the type that an outer value of its name has in `ctx`. */
  readonly waiting: ReadonlyMap<string, TypeIR | 'none' | undefined>
  /** The names that `ctx` has the type of here alone: the emitter does not know them, or has an outer one of the name. */
  readonly typed: readonly string[]
}

/** Where a read stands: the types of the names there, and who declares them. */
interface Place {
  readonly ctx: InferenceCtx
  readonly around: Declared
}

const NOTHING: Declared = { waiting: new Map(), typed: [] }

/**
 * Makes each `r[KEY]` in `node` the read of the field, where `r` has a field of that name. In place, before anything asks
 * what the code reads or tests: `if (r['nick'] === undefined) return` narrows as `r.nick` does.
 *
 * The emitter knows the variables of a function, and not the ones of a block inside it, so the types of those are found
 * here, and the ones of the rows that a list gives to a callback. What is read from another parameter waits until the
 * emitter comes to the callback.
 */
export function nameFields(node: object, ctx: InferenceCtx): void {
  // The statements of a function, whose variables `ctx` has.
  if (Array.isArray(node)) for (const part of node as readonly object[]) nameIn(part, { ctx, around: NOTHING })
  else if (isArrow(node)) nameInCallback(node, { ctx, around: NOTHING }, false)
  else nameIn(node, { ctx, around: NOTHING })
}

const isArrow = (node: object): node is ArrowIR => (node as Partial<ArrowIR>).kind === 'arrow'

function nameIn(node: object, place: Place): void {
  if (!holdsRead(node)) return
  if (Array.isArray(node)) return nameInOrder(node as readonly unknown[], place)
  if (isArrow(node)) return nameInCallback(node, place, true)
  const { kind, item, iterable, body, pairsFrom, params, stmt } = node as NamingNode
  if (kind === 'for-of' && iterable !== undefined) return nameInEach(iterable, item ?? '', [body], place)
  if (pairsFrom !== undefined) return nameInEach(pairsFrom.source, pairsFrom.param, [pairsFrom.key, pairsFrom.value], place)
  if (place.around.waiting.size === 0) noteRows(node, place.ctx)
  let inside = place
  if (kind === 'function') for (const { name, type } of params ?? []) inside = declare(name ?? '', type, inside)
  // The rest of a view block. The emitter finds the type when it comes to it.
  if (kind === 'let' && stmt?.name !== undefined) inside = wait(stmt.name, inside)
  for (const part of Object.values(node) as unknown[]) if (part !== null && typeof part === 'object') nameIn(part, inside)
  if (isIndexRead(node)) nameRead(node, inside)
}

/** What the nodes that declare a name have, each its own part of it. */
interface NamingNode {
  readonly kind?: unknown
  readonly item?: string
  readonly iterable?: ExprIR
  readonly body?: object
  readonly pairsFrom?: { readonly source: ExprIR; readonly param: string; readonly key: ExprIR; readonly value: ExprIR }
  readonly params?: readonly { readonly name?: string; readonly type: TypeIR }[]
  readonly stmt?: { readonly name?: string }
}

/** The parts that are there for each row of a list, which has a name in them. */
function nameInEach(rows: ExprIR, name: string, parts: readonly (object | undefined)[], place: Place): void {
  nameIn(rows, place)
  const list = inferType(rows, place.ctx)
  const inside = declare(name, list.kind === 'array' || list.kind === 'set' ? list.element : UNKNOWN, place)
  for (const part of parts) if (part !== undefined) nameIn(part, inside)
}

/** The parts of a list. In a block a variable is there for the statements after it. */
function nameInOrder(parts: readonly unknown[], place: Place): void {
  let here = place
  for (const part of parts) {
    if (part === null || typeof part !== 'object') continue
    nameIn(part, here)
    const s = part as { kind?: unknown; name?: unknown; expr?: ExprIR; declaredType?: TypeIR }
    if ((s.kind !== 'let' && s.kind !== 'declare') || typeof s.name !== 'string') continue
    here = declare(s.name, s.declaredType ?? (s.expr === undefined ? UNKNOWN : inferType(s.expr, here.ctx)), here)
  }
}

const UNKNOWN: TypeIR = { kind: 'unknown' }

/** The list methods by what they give to their callback. */
const ROW_FIRST: ReadonlySet<string> = new Set(['map', 'filter', 'forEach', 'find', 'findLast', 'findIndex', 'findLastIndex', 'some', 'every', 'flatMap'])
const TWO_ROWS: ReadonlySet<string> = new Set(['sort', 'toSorted'])
const ROW_SECOND: ReadonlySet<string> = new Set(['reduce', 'reduceRight'])

/** The types of the parameters of a callback that gets the rows of a list. */
const rowTypes = new WeakMap<ArrowIR, readonly TypeIR[]>()

/** Notes what the callback of a list method gets, and the one of a `<For>`. */
function noteRows(node: object, ctx: InferenceCtx): void {
  const { kind, callee, args, tag, attrs, children } = node as Partial<Extract<ExprIR, { kind: 'call' }>> & Partial<Omit<JsxElementIR, 'kind'>>
  if (kind === 'call' && callee?.kind === 'member') return noteRow(callee.object, args?.[0], callee.property, args?.[1], ctx)
  if (tag !== 'For') return
  const each = attrs?.find((attr) => attr.kind === 'attr' && attr.name === 'each')
  const row = children?.find((child) => child.kind === 'expr' && child.expr.kind === 'arrow')
  if (each?.kind === 'attr' && row?.kind === 'expr') noteRow(each.value.kind === 'arrow' ? each.value.body : each.value, row.expr, 'map', undefined, ctx)
}

function noteRow(rows: ExprIR, callback: ExprIR | undefined, method: string, start: ExprIR | undefined, ctx: InferenceCtx): void {
  if (callback?.kind !== 'arrow' || !(ROW_FIRST.has(method) || TWO_ROWS.has(method) || ROW_SECOND.has(method)) || !holdsRead(callback)) return
  const list = unwrapOptionalType(inferType(rows, ctx))
  if (list.kind !== 'array') return
  const row = list.element
  const index: TypeIR = { kind: 'number' }
  const reduced = (): TypeIR[] => [start === undefined ? row : inferType(start, ctx), row, index]
  rowTypes.set(callback, ROW_SECOND.has(method) ? reduced() : [row, TWO_ROWS.has(method) ? row : index])
}

/** `outside`: `ctx` has the types around the callback. Else the emitter is at the callback and can have set the ones of its parameters. */
function nameInCallback(callback: ArrowIR, place: Place, outside: boolean): void {
  if (!holdsRead(callback)) return
  const rows = rowTypes.get(callback)
  let inside = place
  callback.params.forEach((name, i) => {
    const type = [callback.paramTypes?.[i], rows?.[i]].find((one) => one !== undefined && one.kind !== 'unknown')
    inside = type !== undefined && inside.around.waiting.size === 0 ? declare(name, type, inside) : wait(name, inside, outside ? (place.ctx.locals.get(name) ?? 'none') : undefined)
  })
  nameIn(callback.body, inside)
  if (callback.stmts !== undefined) nameInOrder(callback.stmts, inside)
}

const wait = (name: string, { ctx, around }: Place, outer?: TypeIR | 'none'): Place => ({ ctx, around: { ...around, waiting: new Map([...around.waiting, [name, outer]]) } })

/** `name` for what is inside its block. In a callback it waits with the parameters, which its value can come from. */
function declare(name: string, type: TypeIR, place: Place): Place {
  const { ctx, around } = place
  if (around.waiting.size > 0) return wait(name, place)

  return { ctx: { ...ctx, locals: new Map([...ctx.locals, [name, type]]) }, around: { ...around, typed: [...around.typed, name] } }
}

function nameRead(read: IndexRead, { ctx, around }: Place): void {
  const root = chainRoot(read.object)
  const name = root.kind === 'identifier' ? root.name : ''
  if (around.waiting.has(name)) {
    const outer = around.waiting.get(name)
    if (outer !== undefined) outerTypes.set(root, outer)

    return
  }
  const typed = around.typed.includes(name)
  if (typed) outerTypes.delete(root)
  const field = keyedField(read, ctx)
  if (field !== undefined) turnInto(read, field.read)
  else if (typed) read.hasFields ??= hasFields(read.object, ctx)
}

/** For the parameter of a callback, where it is read by a key: the type that an outer value of its name has around the callback. */
const outerTypes = new WeakMap<ExprIR, TypeIR | 'none'>()

/** Whether `r` is the parameter of a callback that nobody knows the type of: `ctx` still has the one of the outer value. */
function isUntyped(read: IndexRead, ctx: InferenceCtx): boolean {
  const root = chainRoot(read.object)
  const outer = outerTypes.get(root)

  // Not the same object each time: the emitter types the rest of a block again after an `if` that leaves it.
  return outer !== undefined && root.kind === 'identifier' && sameType(ctx.locals.get(root.name) ?? 'none', outer)
}

/** `node` becomes `next` and stays the same object: what the parser noted about it still holds. */
function turnInto(node: IndexRead, next: FieldRead): void {
  for (const name of Object.keys(node)) Reflect.deleteProperty(node, name)
  Object.assign(node, next)
}

/** `r` or `props.row` as the source names it. */
function shownName(object: ExprIR): string {
  if (object.kind === 'paren') return shownName(object.inner)
  if (object.kind === 'member') return `${shownName(object.object)}.${object.property}`

  return object.kind === 'identifier' ? object.name : object.kind === 'call' ? `${shownName(object.callee)}()` : 'r'
}

/** Reports a read or a write of `r[key]` that is no field: the key is not known here (a constant of another file is not), or no field has that name. */
export function reportUnknownKey(e: IndexRead, ctx: InferenceCtx, warnings: string[]): void {
  if (!(e.hasFields ?? (!isUntyped(e, ctx) && hasFields(e.object, ctx)))) return
  const key = e.key === undefined ? 'with a key that is not known when this file is compiled' : `with '${e.key}', a key its type does not have`
  const message = `\`${shownName(e.object)}[key]\` reads or writes a value with fixed fields ${key}. A type of Swift or Kotlin has no form of that, so it does not build. Name the field (\`key === 'name' ? r.name : r.label\`), or give the value the type \`Record<string, T>\` and read it with a fallback (\`r[key] ?? other\`).`
  if (!warnings.includes(message)) warnings.push(message)
}

/** `nameFields` for a function that gets rows of a list and is read apart from it: `by={(row) => row['id']}`. */
export function nameRowFields(rows: ExprIR, callback: ArrowIR, ctx: InferenceCtx, warnings: string[]): void {
  if (!holdsRead(callback)) return
  const list = unwrapOptionalType(inferType(rows, ctx))
  if (list.kind !== 'array') return
  rowTypes.set(callback, [list.element])
  nameInCallback(callback, { ctx, around: NOTHING }, true)
  forEachExpr(callback.body, (part) => {
    if (part.kind === 'index') reportUnknownKey(part, ctx, warnings)
  })
}
