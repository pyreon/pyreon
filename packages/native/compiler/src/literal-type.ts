/**
 * The type of an object literal that stands where nothing says it: `const t = { id: 1, name: 'a' }; return t`.
 *
 * On the web two types of one shape are one type. Natively each is a type of its own, so a literal that fits several has
 * to become one of them, and the places its variable goes to say which. While the file is looked at for that, each such
 * literal has a made-up type; the inference carries it to wherever the value goes, through variables, lists, callbacks
 * and results. Where a value of a made-up type meets a place of a declared one, the place asks for that one.
 *
 * One type asked for is the type of the literal. When two are asked for, or none and the shape is that of several types,
 * the native build stops and says to write the type. Nothing picks one of them silently. A field of an object that fits
 * no type (`const table = { first: { id: 1, name: 'a' } }`) needs none: where no place asks, it has a struct of its own.
 */

import { placeType, placeTypeName, recordPlaceType, refuseLiteral } from './argument-types'
import { typeAdmitsAbsent, unwrapOptionalType } from './infer-type'
import { nilMismatches } from './nil-kind'
import { authorsNames } from './own-names'
import { cloneIr, irSideTable } from './source-location'
import { typesClash } from './type-unify'
import type { ExprIR, StructIR, TypeIR } from './types'

type ObjectLiteral = Extract<ExprIR, { kind: 'object' }>

/** The types that stand for a shape: the app wrote the fields (`t: { id: number }`), or the first value of a signal has them. */
const shapes = irSideTable(new WeakSet<TypeIR>())

/** `type`, which the app does not name. */
export function markShape<T extends TypeIR>(type: T): T {
  shapes.add(type)

  return type
}

/** Whether nothing but the fields says `type`: another declared type can have them too. */
export const isShape = (type: TypeIR): boolean => (type.kind === 'array' ? isShape(type.element) : type.kind === 'object' || shapes.has(type))

/** The structs that the compiler declares for a shape: the author cannot write their names. */
const nameless = irSideTable(new WeakSet<StructIR>())

/** `struct`, which stands for a shape written in the place of a type (`t: { id: number }`). */
export function namelessStruct(struct: StructIR): StructIR {
  nameless.add(struct)

  return struct
}

/** `struct` as another file reads it. */
export function externalStruct(struct: StructIR): StructIR {
  const copy = { ...struct, external: true }

  return nameless.has(struct) ? namelessStruct(copy) : copy
}

/** The declaration of a variable with `type` written in it: `const t: Team = …`. */
type Spelling = (type: string) => string

/** What hears of the types while a file is looked at (`contextual-callbacks.ts`). */
export interface TypeObserver {
  /** The literal `e` stands where its values have the types `typeOf` gives. */
  literal(e: ObjectLiteral, typeOf: (e: ExprIR) => TypeIR): void
  /** A value of the type `value` goes to a place of the type `place`. */
  meet(value: TypeIR, place: TypeIR): void
  /** Values that share `group` (the elements of one list, the results of one function) are of one type natively. */
  same(group: object, type: TypeIR): void
  /** A variable or a function without a written type has `type`. */
  hold(name: string, type: TypeIR, spelling: Spelling): void
}

/** The literals that are known to be of one type. */
interface Group {
  readonly name: string
  /** Whether each literal is a field of an object that fits no declared type. */
  isInShape: boolean
  readonly literals: ObjectLiteral[]
  /** The declared types that the literals can be; of these, the ones with exactly their fields. */
  fitting: readonly StructIR[]
  readonly asked: Set<string>
  holder?: { readonly name: string; readonly written: string | undefined } | undefined
}

const MADE = 'pyreonLiteral'

const made = (name: string): TypeIR => ({ kind: 'typeRef', name, args: [] })

/** Whether a literal with the fields `names` can be a `struct`: it knows them all, and what is not written may be absent. */
const hasFields = (struct: StructIR, names: ReadonlySet<string>): boolean =>
  [...names].every((name) => struct.fields.some((f) => f.name === name)) && struct.fields.every((f) => names.has(f.name) || typeAdmitsAbsent(f.type))

const isExact = (struct: StructIR, literal: ObjectLiteral): boolean => struct.fields.length === literal.fields.length

interface OpenLiteral {
  readonly literal: ObjectLiteral
  readonly fitting: readonly StructIR[]
  readonly isInShape: boolean
}

/** The literals in `code` that fit several of the declared types, or one of them inside a literal that fits none. */
function openLiterals(code: unknown, declared: readonly StructIR[]): OpenLiteral[] {
  const found: OpenLiteral[] = []
  const walk = (node: unknown, isInShape: boolean): void => {
    if (typeof node !== 'object' || node === null) return
    if (Array.isArray(node)) return node.forEach((n) => walk(n, isInShape))
    const { kind, fields = [], spreads = [] } = node as { kind?: string; fields?: ObjectLiteral['fields']; spreads?: readonly ExprIR[] }
    if (kind !== 'object' || fields.length === 0 || !fields.every((f) => 'value' in f) || spreads.length > 0) return Object.values(node).forEach((n) => walk(n, isInShape && kind === 'array'))
    const names = new Set(fields.map((f) => f.name))
    const fitting = declared.filter((s) => hasFields(s, names))
    if (fitting.length > 1 || (isInShape && fitting.length === 1)) found.push({ literal: node as ObjectLiteral, fitting, isInShape })
    for (const f of fields) walk(f.value, fitting.length === 0)
  }
  walk(code, false)

  return found
}

class Groups implements TypeObserver {
  private readonly byName = new Map<string, Group>()
  private readonly firstOf = new WeakMap<object, TypeIR>()
  private hasJoined = false

  constructor(literals: readonly OpenLiteral[]) {
    literals.forEach(({ literal, fitting, isInShape }, i) => this.byName.set(`${MADE}${i}`, { name: `${MADE}${i}`, isInShape, literals: [literal], fitting, asked: new Set() }))
  }

  private get all(): ReadonlySet<Group> {
    return new Set(this.byName.values())
  }

  /** Give each group its made-up type, declared like the first type it fits. */
  declare(structs: StructIR[]): void {
    this.hasJoined = false
    for (const g of this.all) {
      if (g.fitting[0] !== undefined) structs.push({ name: g.name, fields: g.fitting[0].fields })
      for (const literal of g.literals) recordPlaceType(literal, made(g.name))
    }
  }

  /** Take the made-up types out of `structs` again. */
  undeclare(structs: StructIR[]): void {
    structs.splice(0, structs.length, ...structs.filter((s) => !this.byName.has(s.name)))
  }

  /** Whether groups became one since `declare`: more is known about the variables they are in. */
  get isOpen(): boolean {
    return this.hasJoined
  }

  literal(e: ObjectLiteral, typeOf: (e: ExprIR) => TypeIR): void {
    const group = this.groupOf(placeTypeName(e))
    if (group === undefined) return
    group.fitting = group.fitting.filter((struct) => {
      const declared = (name: string): TypeIR | undefined => struct.fields.find((f) => f.name === name)?.type

      return e.fields.every((f) => !typesClash(typeOf(f.value), declared(f.name) ?? { kind: 'unknown' })) && nilMismatches(e.fields, declared, typeOf).length === 0
    })
  }

  same(group: object, type: TypeIR): void {
    const first = this.firstOf.get(group)
    if (first !== undefined) this.meet(type, first)
    // A nil that stands first says nothing about the others.
    if (first === undefined || this.groupIn(first) === undefined) this.firstOf.set(group, type)
  }

  meet(value: TypeIR, place: TypeIR): void {
    const [a, b] = [unwrapOptionalType(value), unwrapOptionalType(place)]
    if ((a.kind === 'array' || a.kind === 'set') && b.kind === a.kind) return this.meet(a.element, b.element)
    if (a.kind === 'map' && b.kind === 'map') return this.meet(a.value, b.value)
    if (a.kind === 'function' && b.kind === 'function') {
      // What the place calls the function with goes to its parameters.
      a.params.forEach((p, i) => b.params[i] && this.meet(b.params[i].type, p.type))

      return this.meet(a.returnType, b.returnType)
    }
    if (a.kind === 'object') return a.fields.forEach((f) => this.meetField(f.name, f.type, b))
    if (a.kind !== 'typeRef') return
    const [group, other] = [this.groupOf(a.name), b.kind === 'typeRef' ? this.groupOf(b.name) : undefined]
    if (group !== undefined && other !== undefined) this.join(group, other)
    else if (group !== undefined) this.ask(group, b)
    else if (other !== undefined) this.ask(other, a)
  }

  private meetField(name: string, type: TypeIR, place: TypeIR): void {
    const field = place.kind === 'object' ? place.fields.find((f) => f.name === name) : undefined
    if (field !== undefined) this.meet(type, field.type)
  }

  /** A union asks for the one type of its branches that the group can be. */
  private ask(group: Group, place: TypeIR): void {
    const names = (place.kind === 'union' ? place.branches : [place]).flatMap((t) => (t.kind === 'typeRef' && group.fitting.some((s) => s.name === t.name) ? [t.name] : []))
    if (names.length === 1) group.asked.add(names[0]!)
  }

  private join(a: Group, b: Group): void {
    if (a === b) return
    a.literals.push(...b.literals)
    a.isInShape &&= b.isInShape
    a.fitting = a.fitting.filter((s) => b.fitting.includes(s))
    for (const name of b.asked) a.asked.add(name)
    a.holder ??= b.holder
    for (const [name, group] of this.byName) if (group === b) this.byName.set(name, a)
    this.hasJoined = true
  }

  hold(name: string, type: TypeIR, spelling: Spelling): void {
    const group = this.groupIn(type)
    if (group === undefined || group.holder !== undefined) return
    const first = group.fitting.find((s) => !nameless.has(s))
    const written = first && typeText(type, first.name)
    group.holder = { name: authorsNames(name), written: written && spelling(written) }
  }

  private groupIn(type: TypeIR): Group | undefined {
    const t = unwrapOptionalType(type)
    if (t.kind === 'typeRef') return this.groupOf(t.name)
    if (t.kind === 'array' || t.kind === 'set') return this.groupIn(t.element)
    if (t.kind === 'map') return this.groupIn(t.value)
    if (t.kind !== 'object') return undefined

    return t.fields.map((f) => this.groupIn(f.type)).find((g) => g !== undefined)
  }

  private groupOf(name: string | undefined): Group | undefined {
    return name === undefined ? undefined : this.byName.get(name)
  }

  /** Give each literal the type asked for, or what the build says where the emit reaches it. */
  settle(): void {
    for (const g of this.all) {
      const asked = g.fitting.filter((s) => g.asked.has(s.name))
      // Where no place asks, the author can mean only a type that has a name.
      const possible = asked.length > 0 ? asked : g.fitting.filter((s) => isExact(s, g.literals[0]!) && !nameless.has(s))
      const type = possible.length === 1 ? made(possible[0]!.name) : undefined
      const message = possible.length > 1 && (asked.length > 0 || (g.holder !== undefined && !g.isInShape)) ? unsettled(g, possible, asked.length > 0) : undefined
      for (const literal of g.literals) {
        recordPlaceType(literal, type)
        if (message !== undefined) refuseLiteral(literal, message)
      }
    }
  }
}

/** `type` as the app writes it, with `name` for the made-up type in it. */
function typeText(type: TypeIR, name: string): string | undefined {
  if (type.kind === 'typeRef') return authorsNames(name)
  if (type.kind !== 'array') return undefined
  const element = typeText(type.element, name)

  return element && `${element}[]`
}

/** `structs` for a message: by their names, or by their fields where the source has no name for them. */
const listed = (structs: readonly StructIR[]): string => structs.map((s) => (nameless.has(s) ? shapeText(s) : `\`${authorsNames(s.name)}\``)).join(' and ')

const shapeText = ({ fields }: { readonly fields: readonly { readonly name: string }[] }): string => `\`{ ${fields.map((f) => f.name).join(', ')} }\``

/** What the build says of a group that can be each of `types`. */
function unsettled(g: Group, types: readonly StructIR[], isAsked: boolean): string {
  const shape = shapeText(g.literals[0]!)
  const advice = g.holder?.written === undefined ? 'Write its type' : `Write the type: \`${g.holder.written}\``
  if (!isAsked) {
    return `[Pyreon] The object ${shape} of \`${g.holder!.name}\` has the shape of ${listed(types)}. On iOS and Android each is a type of its own, and no place it goes to says which one it is. ${advice}.`
  }
  const what = g.holder === undefined ? `The object ${shape}` : `\`${g.holder.name}\``
  const isNamed = types.some((s) => !nameless.has(s))
  const repair = isNamed ? `${advice}, and give the places of the other type a value of their own` : 'Declare one type for these places, and write its name there'

  return `[Pyreon] ${what} goes to places of the types ${listed(types)}. On the web they are one type, on iOS and Android each is its own, and one value cannot be both. ${repair}.`
}

/** `type`, which was read off `value`, with the types that the literals in it have now. */
function settledType(type: TypeIR, value: ExprIR): TypeIR {
  if (value.kind === 'object') {
    const place = placeType(value)
    if (place !== undefined || type.kind !== 'object') return place ?? type

    return { ...type, fields: type.fields.map((f) => ({ ...f, type: settledType(f.type, value.fields.find((x) => x.name === f.name)?.value ?? value) })) }
  }
  const first = value.kind === 'array' ? value.elements[0] : undefined
  if (first === undefined || (type.kind !== 'array' && type.kind !== 'unknown')) return type
  const known: TypeIR = type.kind === 'array' ? type.element : type
  const element = settledType(known, first)

  return element === known ? type : { kind: 'array', element }
}

/** A field of the shape that the first value of a signal has, and what that value has there. */
interface ShapeField {
  readonly field: { readonly name: string; type: TypeIR }
  readonly type: TypeIR
  readonly value: ExprIR
}

/** The fields in `type` that the app gave no type: `lead` of `signal({ lead: { id: 1, name: 'a' }, count: 2 })`. */
function shapeFields(type: TypeIR, value: ExprIR, structs: readonly StructIR[]): ShapeField[] {
  if (type.kind === 'array') return value.kind === 'array' ? value.elements.flatMap((el) => shapeFields(type.element, el, structs)) : []
  if (value.kind !== 'object') return []
  const shape = type.kind === 'typeRef' ? structs.find((s) => s.name === type.name && nameless.has(s)) : type.kind === 'object' ? type : undefined

  return (shape?.fields ?? []).flatMap((field) => {
    const own = value.fields.find((f) => f.name === field.name)?.value
    if (own === undefined || !isShape(field.type)) return []
    const inside = shapeFields(field.type, own, structs)

    return inside.length > 0 ? inside : [{ field, type: field.type, value: own }]
  })
}

/** The type of a variable with the written `type` and the first value `value`: where only a shape is written, the value says more. */
export const typeByValue = (type: TypeIR, value: ExprIR): TypeIR => (type.kind === 'unknown' || isShape(type) ? settledType(type, value) : type)

/** `type` as one that nothing but a value says, like the shape it stands for. */
const asShape = (type: TypeIR): TypeIR => (type.kind === 'array' ? { ...type, element: asShape(type.element) } : markShape({ ...type }))

/** A signal of a component, of the file or of a store, with the type of its first value until a place says more. */
interface State {
  type: TypeIR
  readonly initial: ExprIR
}

/**
 * Settle the type of every literal of `code` that fits several declared types. `look` looks at a copy of the code and
 * reports what it sees; `infer` infers again what the literals gave a type to. `states` are the signals of `code`: the
 * shapes of their first values are known already, and what reads them (a computed, a function) has their type.
 */
export function settleLiteralTypes<T extends object>(
  code: T,
  states: readonly State[],
  structs: StructIR[],
  look: (copy: T, types: TypeObserver) => void,
  infer: () => void,
): void {
  const literals = openLiterals(code, structs)
  if (literals.length === 0) return
  const groups = new Groups(literals)
  const fields = states.flatMap((s) => shapeFields(s.type, s.initial, structs))
  const settleFields = (): void => fields.forEach(({ field, type, value }) => (field.type = settledType(type, value)))
  const written = states.map((state) => ({ state, type: state.type }))
  const settleStates = (change: (settled: TypeIR) => TypeIR): void => {
    for (const { state, type } of written) {
      const settled = typeByValue(type, state.initial)
      state.type = settled === type ? type : change(settled)
    }
  }
  do {
    groups.undeclare(structs)
    groups.declare(structs)
    settleFields()
    settleStates(asShape)
    for (const { field, type, value } of fields) groups.same(field, settledType(type, value))
    infer()
    look(cloneIr(code), groups)
  } while (groups.isOpen)
  groups.undeclare(structs)
  groups.settle()
  settleFields()
  settleStates((settled) => settled)
  infer()
}
