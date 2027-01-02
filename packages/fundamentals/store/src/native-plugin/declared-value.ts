// What a signal of a store holds, written as a value of its declared type: what it starts with, and what is set later. In
// TypeScript a whole number and a fraction are one type, natively they are two: a `Double` takes no whole number.
import { updatedValue } from '@pyreon/native-compiler/plugin-api'
import type { EmitContext, ExprEmitter, ExprIR, ExtPayload, TypeIR } from '@pyreon/native-compiler/plugin-api'
import type { StoreIR } from './types'

type StoreField = StoreIR['fields'][number]

/** A written number as a fractional one (`-1` → `-1.0`). Undefined for anything else. */
function writtenFraction(e: ExprIR): ExprIR | undefined {
  if (e.kind === 'literal') return typeof e.value === 'number' ? { ...e, float: true } : undefined
  const argument = e.kind === 'unary' && e.op === '-' ? writtenFraction(bare(e.argument)) : undefined

  return argument && { kind: 'unary', op: '-', argument }
}

const FRACTION: TypeIR = { kind: 'number', float: true }

const isNil = ({ kind }: TypeIR): boolean => kind === 'null' || kind === 'undefined'

/** `value` without the parentheses around it. */
const bare = (value: ExprIR): ExprIR => (value.kind === 'paren' ? bare(value.inner) : value)

const isNull = (value: ExprIR): boolean => value.kind === 'literal' && value.value === null

/** Whether a value of `type` can be `null` or `undefined`. */
const mayBeNil = (type: TypeIR): boolean => isNil(type) || (type.kind === 'union' && type.branches.some(isNil))

/** `type` without `null` and `undefined`. An `Array<T>` is a `T[]`. */
function present(type: TypeIR): TypeIR {
  const branches = type.kind === 'union' ? type.branches.filter((branch) => !isNil(branch)) : [type]
  const one = branches.length === 1 ? branches[0]! : type

  return one.kind === 'typeRef' && one.name === 'Array' && one.args.length === 1 ? { kind: 'array', element: one.args[0]! } : one
}

/** The native name of `type`. Kotlin has one fractional number here, a `Double`, which a `Float` of the app is too. */
const nameOf = (type: TypeIR, ctx: EmitContext): string => (ctx.target === 'kotlin' ? ctx.typeText(type).replace(/\bFloat\b/g, 'Double') : ctx.typeText(type))

/** The type of the numbers in `type`: a `Double`, a list, a set or a map of them. Undefined where it has none. */
function numberIn(type: TypeIR): TypeIR | undefined {
  const one = present(type)
  if (one.kind === 'array' || one.kind === 'set') return numberIn(one.element)
  if (one.kind === 'map') return numberIn(one.value)

  return one.kind === 'number' || one.kind === 'typeRef' ? one : undefined
}

/** Whether the numbers of `type` are fractional natively. */
const isFractional = (type: TypeIR, ctx: EmitContext): boolean => {
  const number = numberIn(type)

  return number !== undefined && ['Double', 'Float'].includes(nameOf(number, ctx))
}

/** What a constant of the file, or a field of one (`BOX.at`), is written as. */
function constantOf(value: ExprIR, ctx: EmitContext): ExprIR | undefined {
  if (value.kind === 'identifier') return ctx.constExpr(value.name)
  const object = value.kind === 'member' ? constantOf(value.object, ctx) : undefined
  if (value.kind !== 'member' || object?.kind !== 'object' || (object.spreads?.length ?? 0) > 0) return undefined

  return object.fields.find(({ name }) => name === value.property)?.value
}

/** The type of `value`. The compiler does not infer the one of a field of a constant. */
function typeOf(value: ExprIR, ctx: EmitContext): TypeIR {
  const type = ctx.inferType(value)
  const constant = type.kind === 'unknown' ? constantOf(value, ctx) : undefined

  return constant === undefined ? type : ctx.inferType(constant)
}

/** The values that `value` is made of: what stands in a list, a set or a map, and both sides of a condition. */
function partsOf(value: ExprIR): readonly ExprIR[] {
  const inner = ((): readonly ExprIR[] | undefined => {
    switch (value.kind) {
      case 'paren':
        return [value.inner]
      case 'spread':
        return [value.argument]
      case 'array':
        return value.elements
      case 'object':
        return value.fields.map((field) => field.value)
      case 'ternary':
        return [value.then, value.otherwise]
      case 'logical':
        return [value.left, value.right]
      case 'new-collection':
        return value.entries?.map(([, held]) => held) ?? (value.seed && [value.seed])
      default:
        return undefined
    }
  })()

  return inner === undefined ? [value] : inner.flatMap(partsOf)
}

/** `type` with fractional numbers where it says `number`. */
function asFractional(type: TypeIR): TypeIR {
  if (type.kind === 'union') return { ...type, branches: type.branches.map(asFractional) }
  const one = present(type)
  if (one.kind === 'array' || one.kind === 'set') return { ...one, element: asFractional(one.element) }
  if (one.kind === 'map') return { ...one, value: asFractional(one.value) }

  return one.kind === 'number' ? FRACTION : type
}

/** The type that `field` has natively. A `number` is fractional if one in the first value is: `signal<number | null>(0.5)`. */
export function fieldType(field: StoreField, ctx: EmitContext): TypeIR {
  return partsOf(field.initial).some((part) => isFractional(typeOf(part, ctx), ctx)) ? asFractional(field.type) : field.type
}

/** Whether the parser could not read `value`, a `type` that is no text: it leaves an empty text then, and warns. */
const isUnread = (value: ExprIR, type: TypeIR): boolean =>
  value.kind === 'literal' && typeof value.value === 'string' && ['array', 'map', 'set', 'number', 'boolean'].includes(present(type).kind)

/**
 * `text`, which is a value of the type `from`, as a value of the type `to`. Where `to` has a fractional number, every
 * number is converted that is not known to be one: neither language does that itself.
 */
function converted(text: string, from: TypeIR, to: TypeIR, ctx: EmitContext): string {
  const [source, wanted] = [present(from), present(to)]
  const isUnknown = source.kind === 'unknown'
  // Swift has one way for a value that can be missing and another for one that cannot, so it has to be known which.
  if (isNil(source) || (ctx.target === 'swift' && isUnknown && mayBeNil(to))) return text
  const dot = mayBeNil(from) || (isUnknown && mayBeNil(to)) ? '?.' : '.'
  if (wanted.kind === 'array' || wanted.kind === 'set') return convertedItems(text, source, wanted, dot, ctx)
  if (wanted.kind === 'map') return convertedValues(text, source, wanted, dot, ctx)
  const name = nameOf(wanted, ctx)
  if (name === nameOf(source, ctx)) return text
  if (ctx.target === 'kotlin') return `${text === 'it' || text === 'it.value' ? text : `(${text})`}${dot}toDouble()`

  return dot === '?.' ? `(${text}).map { ${name}($0) }` : `${name}(${text})`
}

type Dot = '.' | '?.'

const UNKNOWN: TypeIR = { kind: 'unknown' }

/** `converted` for each value of a list or a set. */
function convertedItems(text: string, source: TypeIR, wanted: Extract<TypeIR, { kind: 'array' | 'set' }>, dot: Dot, ctx: EmitContext): string {
  const isSwift = ctx.target === 'swift'
  const item = isSwift ? '$0' : 'it'
  const each = converted(item, source.kind === 'array' || source.kind === 'set' ? source.element : UNKNOWN, wanted.element, ctx)
  if (each === item) return text
  const list = `(${text})${dot}map { ${each} }`
  if (wanted.kind === 'array') return list

  return isSwift ? `PyreonSet(${list})` : `${list}${dot}toMutableSet()`
}

/** `converted` for each value of a map. Only Kotlin: a map of the Swift runtime has no way to do that. */
function convertedValues(text: string, source: TypeIR, wanted: Extract<TypeIR, { kind: 'map' }>, dot: Dot, ctx: EmitContext): string {
  if (ctx.target === 'swift') return text
  const each = converted('it.value', source.kind === 'map' ? source.value : UNKNOWN, wanted.value, ctx)

  return each === 'it.value' ? text : `(${text})${dot}mapValues { ${each} }${dot}toMutableMap()`
}

/** `value` written as a value of `declared`: `'a'` of `signal<Mode>('a')` is a `Mode`, `60 * 5` of `signal<Double>(60 * 5)` a `Double`. */
export function valueText(value: ExprIR, declared: TypeIR, ctx: EmitContext): string {
  const held = bare(value)
  if (!isFractional(declared, ctx) || isUnread(held, declared) || isNull(held)) return ctx.argument(value, declared, 4)
  const type = present(declared)
  if (held.kind === 'array' && type.kind === 'array') return listText(held.elements, type, ctx)
  const entries = type.kind === 'map' ? entriesOf(held) : undefined
  if (entries !== undefined && type.kind === 'map') return mapText(entries, type, ctx)
  if (type.kind === 'set' && held.kind === 'new-collection' && held.seed?.kind === 'array') {
    const list = listText(held.seed.elements, { kind: 'array', element: type.element }, ctx)

    return ctx.target === 'swift' ? `PyreonSet(${list})` : `(${list}).toMutableSet()`
  }
  const fraction = writtenFraction(held)
  if (fraction !== undefined) return ctx.expr(fraction, 4)

  return converted(ctx.argument(value, type.kind === 'map' || type.kind === 'set' ? declared : undefined, 4), typeOf(held, ctx), declared, ctx)
}

/** The pairs of a written map or record. Undefined where it has none, or a spread. */
function entriesOf(value: ExprIR): readonly (readonly [key: ExprIR, held: ExprIR])[] | undefined {
  if (value.kind === 'new-collection') return value.entries
  if (value.kind !== 'object' || value.fields.length === 0 || (value.spreads?.length ?? 0) > 0) return undefined

  return value.fields.map((field) => [{ kind: 'literal', value: field.name }, field.value])
}

function mapText(entries: readonly (readonly [ExprIR, ExprIR])[], type: Extract<TypeIR, { kind: 'map' }>, ctx: EmitContext): string {
  const pairs = entries.map(([key, held]) => [valueText(key, type.key, ctx), valueText(held, type.value, ctx)])
  if (ctx.target === 'swift') return `${ctx.typeText(type)}([${pairs.map(([key, held]) => `(${key}, ${held})`).join(', ')}])`

  return `mutableMapOf(${pairs.map(([key, held]) => `${key} to ${held}`).join(', ')})`
}

/** A written list: each of its values against the type of an element, and a list that is spread into it against its own. */
function listText(elements: readonly ExprIR[], type: Extract<TypeIR, { kind: 'array' }>, ctx: EmitContext): string {
  const parts: string[] = []
  let run: string[] = []
  const close = (): void => {
    if (run.length > 0 || elements.length === 0) parts.push(ctx.target === 'swift' ? `[${run.join(', ')}]` : `listOf(${run.join(', ')})`)
    run = []
  }
  for (const element of elements) {
    if (element.kind === 'spread') {
      close()
      const text = valueText(element.argument, type, ctx)
      parts.push(['ternary', 'logical'].includes(element.argument.kind) ? `(${text})` : text)
    } else run.push(valueText(element, type.element, ctx))
  }
  close()

  return parts.join(' + ')
}

/** The type and the first value of a Swift field. */
export function swiftState(field: StoreField, ctx: EmitContext): string {
  const type = fieldType(field, ctx)

  return `${ctx.typeText(type)} = ${valueText(field.initial, type, ctx)}`
}

/** The state of a Kotlin field. Its type is written where the first value alone would give another one (`null`, a `String` of a `String?`). */
export function kotlinState(field: StoreField, ctx: EmitContext): string {
  const type = fieldType(field, ctx)
  const declared = nameOf(type, ctx)
  const { initial } = field
  if (isNull(bare(initial))) return `mutableStateOf<${declared.endsWith('?') ? declared : `${declared}?`}>(null)`
  const isEmptyList = initial.kind === 'array' && initial.elements.length === 0
  const isItsOwnType = type.kind === 'unknown' || isUnread(initial, type) || (!isEmptyList && nameOf(typeOf(initial, ctx), ctx) === declared)

  return `mutableStateOf${isItsOwnType ? '' : `<${declared}>`}(${valueText(initial, type, ctx)})`
}

/** The `ext-expr` type of what an action sets a signal to. */
export const STORE_VALUE = 'store-value'

const storeValue = (value: ExprIR, type: TypeIR): ExprIR => ({ kind: 'ext-expr', plugin: '@pyreon/store', type: STORE_VALUE, payload: { type } as unknown as ExtPayload, args: [value] })

const typeOfValue = (payload: ExtPayload): TypeIR => (payload as unknown as { type: TypeIR }).type

const emitStoreValue = (e: Parameters<ExprEmitter['swift']>[0], ctx: EmitContext): string => valueText(e.args[0]!, typeOfValue(e.payload), ctx)

export const storeValueExpr: ExprEmitter = { swift: emitStoreValue, kotlin: emitStoreValue, typing: { type: (e) => typeOfValue(e.payload) } }

/** The value of `signal.set(value)` or `signal.update(fn)`, where that signal has the type `type`. Undefined where the compiler writes it itself. */
function writtenValue({ object, property }: Extract<ExprIR, { kind: 'member' }>, argument: ExprIR, type: TypeIR, ctx: EmitContext): ExprIR | undefined {
  if (property === 'update') return updatedValue(argument, object, type)

  // The compiler knows the type of every signal, but leaves a whole number that it is set to as it is.
  return property === 'set' && isFractional(type, ctx) ? argument : undefined
}

/**
 * What `emit` gives while the actions of `store` set a signal to a value of its declared type: `balance.set(0)` to `0.0`, and
 * `mode.update((m) => (m === 'dark' ? 'light' : 'dark'))` to one of that union. The calls are changed in place, and back
 * again: the compiler knows what a name stands for by its node, so a copy of an action would lose that.
 */
export function withDeclaredWrites<T>(store: StoreIR, ctx: EmitContext, emit: () => T): T {
  const types = new Map(store.fields.map((field) => [field.name, fieldType(field, ctx)] as const).filter(([, type]) => type.kind !== 'unknown'))
  const changed: { readonly node: object; readonly callee: ExprIR; readonly args: readonly ExprIR[] }[] = []
  const visit = (node: unknown): void => {
    if (typeof node !== 'object' || node === null) return
    for (const inner of Object.values(node)) visit(inner)
    const { kind, callee, args } = node as Partial<Extract<ExprIR, { kind: 'call' }>>
    if (kind !== 'call' || args?.length !== 1 || callee?.kind !== 'member' || callee.object.kind !== 'identifier') return
    const type = types.get(callee.object.name)
    const value = type && writtenValue(callee, args[0]!, type, ctx)
    if (type === undefined || value === undefined) return
    changed.push({ node, callee, args })
    Object.assign(node, { callee: { ...callee, property: 'set' }, args: [storeValue(value, type)] })
  }
  try {
    visit(store.methods)

    return emit()
  } finally {
    for (const { node, callee, args } of changed.reverse()) Object.assign(node, { callee, args })
  }
}
