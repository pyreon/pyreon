/**
 * The TYPES a native module is written in, as the native compiler can read them.
 *
 * PMTC turns a type into a Swift struct / Kotlin data class only when it is a
 * named OBJECT with fields. Every other alias -- `type Tags = string[]`,
 * `type Window = { … } | null`, `type Scores = Record<string, number>`, an enum
 * or scalar alias -- lowers to NOTHING, silently, so a field that names one
 * emits Swift and Kotlin referencing a type that does not exist (#4923). And an
 * inline object literal is synthesized into a struct only as a direct field; as
 * an array item or a map value it has no native type at all.
 *
 * So the native view of a type rewrites exactly those positions, once, for
 * every native type this package writes (model declarations, data-component
 * results, mutation bodies, stream events):
 *
 *  - a `$ref` to a STRUCT model stays a name;
 *  - a `$ref` to a NULLABLE struct model (`type: [object, null]`, 3.0
 *    `nullable: true`, `anyOf: [{…}, {type: null}]`) becomes `Name | null`, and
 *    the model itself is declared natively as its non-null object, so the name
 *    is a struct (`nativeModelType`);
 *  - a `$ref` to anything else is replaced by the referenced type, viewed the
 *    same way (a cycle through non-struct aliases keeps the name: it has no
 *    finite inline form);
 *  - an inline object with fields that is an array item or a map value is
 *    HOISTED into a named declaration when the caller collects them;
 *  - a union of numbers is the one number type that holds them all.
 */
import type { IrField, IrType } from '../core/ir'
import { isNullableStruct, isStructType } from '../core/walk'

export { isNullableStruct, isStructType }

/** Inline objects hoisted out of positions PMTC cannot synthesize a struct for, in declaration order. */
export interface NativeHoist {
  /** Names already in use in the module (models and earlier hoists). */
  taken: Set<string>
  decls: { name: string; type: IrType }[]
}

interface ViewCtx {
  models: ReadonlyMap<string, IrType>
  hoist: NativeHoist | undefined
  expanding: ReadonlySet<string>
}

/**
 * The native view of `type`. `hint` names a hoisted declaration (`ThingScoresValue`);
 * pass `hoist` to collect them, or leave it out where no declaration can be added.
 *
 * @example
 * ```ts
 * nativeView({ kind: 'ref', name: 'Tags' }, new Map([['Tags', { kind: 'array', items: { kind: 'string' } }]]))
 * // { kind: 'array', items: { kind: 'string' } }
 * ```
 */
export function nativeView(
  type: IrType,
  models: ReadonlyMap<string, IrType>,
  hint = 'Inline',
  hoist?: NativeHoist,
): IrType {
  return view(type, { models, hoist, expanding: new Set() }, hint, false)
}

/**
 * The type a model is DECLARED as in a native module: its view, except that a
 * nullable struct model is declared as the object (references add the `| null`).
 */
export function nativeModelType(name: string, type: IrType, models: ReadonlyMap<string, IrType>, hoist?: NativeHoist): IrType {
  const declared = isNullableStruct(type) ? type.inner : type
  const ctx: ViewCtx = { models, hoist, expanding: new Set([name]) }
  return view(declared, ctx, name, false)
}

/** Is `null` one of the values of `type` itself, through every name on the way? */
export function mayBeNull(type: IrType, models: ReadonlyMap<string, IrType>, seen: ReadonlySet<string> = new Set()): boolean {
  if (type.kind === 'union') return type.options.some((o) => mayBeNull(o, models, seen))
  if (type.kind !== 'ref') return type.kind === 'nullable' || type.kind === 'null'
  const target = seen.has(type.name) ? undefined : models.get(type.name)

  return target !== undefined && mayBeNull(target, models, new Set(seen).add(type.name))
}

function view(type: IrType, ctx: ViewCtx, hint: string, container: boolean): IrType {
  switch (type.kind) {
    case 'ref': {
      const target = ctx.models.get(type.name)
      if (target === undefined || isStructType(target)) return type
      if (isNullableStruct(target)) return { kind: 'nullable', inner: type }
      if (ctx.expanding.has(type.name)) return type
      const expanding = new Set(ctx.expanding).add(type.name)

      return view(target, { ...ctx, expanding }, type.name, container)
    }
    case 'nullable': {
      const inner = view(type.inner, ctx, hint, container)
      return inner.kind === 'nullable' ? inner : { kind: 'nullable', inner }
    }
    case 'array':
      return { ...type, items: view(type.items, ctx, `${hint}Item`, true) }
    case 'union':
      return oneNumber(type.options) ?? { ...type, options: type.options.map((o, i) => view(o, ctx, `${hint}Option${i + 1}`, container)) }
    case 'object':
      return viewObject(type, ctx, hint, container)
    default:
      return type
  }
}

/** The one type that holds every option of a union of numbers (`anyOf: [integer, number]`), or `undefined` for another union. */
export function oneNumber(options: readonly IrType[]): IrType | undefined {
  const present = options.flatMap((o) => (o.kind === 'null' ? [] : [o.kind === 'nullable' ? o.inner : o]))
  const whole = present.map(isWholeNumber)
  if (whole.length === 0 || whole.includes(undefined)) return undefined
  const number: IrType = { kind: 'number', integer: whole.every((w) => w === true) }

  return options.some((o) => o.kind === 'null' || o.kind === 'nullable') ? { kind: 'nullable', inner: number } : number
}

/** Does a type of numbers hold whole ones only? `undefined` for a type of something else. */
function isWholeNumber(type: IrType): boolean | undefined {
  if (type.kind === 'bigint') return true
  if (type.kind === 'number') return type.integer
  if (type.kind !== 'enum' || !type.values.every((v) => typeof v === 'number')) return undefined

  return type.values.every(Number.isInteger)
}

function viewObject(type: Extract<IrType, { kind: 'object' }>, ctx: ViewCtx, hint: string, container: boolean): IrType {
  const { hoist } = ctx
  // A struct-shaped object in an array / map position has no native type unless it is NAMED. The name is claimed
  // BEFORE the fields are viewed: it is the owner PMTC names this struct's own lifts after.
  const owner = container && type.fields.length > 0 && hoist ? claim(hint, hoist) : undefined
  const base = owner ?? hint
  // PMTC lifts an inline object that is a DIRECT field to `<owner><Field>` itself. Reserve those names first, so a
  // hoist elsewhere at this level (a map value of `a` is `<owner>AValue`) never takes the name PMTC is about to lift
  // a sibling (`a_Value`) to; PMTC refuses a lift onto a declared name and the field stays anonymous.
  //
  // A lift name too long for a class file (`liftTooLong`) is not left to PMTC, which would use it as is: the field's
  // object is hoisted here instead, under a shortened name.
  if (hoist) {
    for (const f of type.fields) {
      const lift = `${base}${liftPascal(f.name)}`
      if (liftsDirectly(f.type) && !liftTooLong(lift)) hoist.taken.add(lift)
    }
  }
  const fields: IrField[] = type.fields.map((f) => {
    const lift = `${base}${liftPascal(f.name)}`

    return { ...f, type: view(f.type, ctx, lift, hoist !== undefined && liftsDirectly(f.type) && liftTooLong(lift)) }
  })
  const additional = type.additional ? view(type.additional, ctx, `${base}Value`, true) : undefined
  const viewed: IrType = { kind: 'object', fields, additional }
  if (owner === undefined || !hoist) return viewed
  hoist.decls.push({ name: owner, type: viewed })

  return { kind: 'ref', name: owner }
}

/**
 * The longest type name a native module declares for a hoisted object. Kotlin writes every class to
 * `<Name>.class` (and `<Name>$Companion.class`, `<Name>$$serializer.class` for a `@Serializable` one), and a file
 * name over 255 bytes cannot be written: a 260-character property name made `kotlinc` fail with "error while
 * writing … .class". The name is built from property names, which the spec controls.
 */
export const MAX_NATIVE_TYPE_NAME = 96

function liftTooLong(name: string): boolean {
  return name.length > MAX_NATIVE_TYPE_NAME
}

/** FNV-1a over UTF-16 units, as 8 hex digits: a deterministic digest for a shortened name. */
function digest(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }

  return h.toString(16).padStart(8, '0')
}

/** `name`, or its first characters and a digest of the WHOLE name when it is too long to declare. */
export function capNativeTypeName(name: string): string {
  return liftTooLong(name) ? `${name.slice(0, MAX_NATIVE_TYPE_NAME - 9)}_${digest(name)}` : name
}

/**
 * The first of `hint`, `hint2`, `hint3`, … nothing in the module took, shortened first: by `fit` when given (a name
 * of the class-file limit, `fitClassFile`), else to {@link MAX_NATIVE_TYPE_NAME} (a hoist, as before).
 */
export function claim(hint: string, hoist: NativeHoist, fit?: (name: string) => string): string {
  const base = fit ? fit(hint) : capNativeTypeName(hint)
  let name = base
  // A fitted candidate is fitted whole (`hint2` may need the room `hint` did not); a hoist keeps its `<base>2`.
  for (let i = 2; hoist.taken.has(name); i++) name = fit ? fit(`${hint}${i}`) : `${base}${i}`
  hoist.taken.add(name)

  return name
}

/**
 * The longest file name a class can have: 255 BYTES on APFS, HFS+ and ext4.
 * Kotlin writes one file per class, named after it, so a declared name is
 * limited by what Kotlin puts around it in its longest class file, not by a
 * fixed number of characters: a 220-character model compiled on main (its
 * longest file, `<Name>Kind$Companion.class`, was 240 bytes) and must keep its
 * name, and a 260-character one did not.
 */
export const MAX_CLASS_FILE_BYTES = 255

/** What Kotlin writes around a declared name in its LONGEST class file, in bytes. */
export interface ClassFileShape {
  readonly before: number
  readonly after: number
}

const bytes = (text: string): number => new TextEncoder().encode(text).length

/** A `@Serializable` class: `<Name>$$serializer.class` (the kotlinx.serialization plugin's), measured. */
export const SERIALIZABLE_CLASS: ClassFileShape = { before: 0, after: bytes('$$serializer.class') }
/** An `enum class`, or a sealed union with its own serializer object: `<Name>$Companion.class`, measured. */
export const COMPANION_CLASS: ClassFileShape = { before: 0, after: bytes('$Companion.class') }
/**
 * A struct MODEL of a native module: besides its `@Serializable` class, the
 * native compiler declares its schema binding as `PyreonZodSchema_<Name>Value`
 * with a companion, so the longest file is
 * `PyreonZodSchema_<Name>Value$Companion.class` (measured, both validators).
 */
export const SCHEMA_BOUND_CLASS: ClassFileShape = { before: bytes('PyreonZodSchema_'), after: bytes('Value$Companion.class') }
/** A plain class or `object` (a union's `KSerializer`): `<Name>.class`. */
export const PLAIN_CLASS: ClassFileShape = { before: 0, after: bytes('.class') }

/**
 * Kotlin's file class for a generated native module: the file name without
 * `.tsx`, capitalized, every character that is not a Java identifier's an `_`,
 * then `Kt` (`pet-store.native.tsx` -> `Pet_store_nativeKt`). `pyreon-native`
 * writes `<module>.kt` beside the source's name.
 */
export function kotlinFileClass(modulePath: string): string {
  const stem = (modulePath.split('/').pop() as string).replace(/\.tsx$/, '')
  const safe = stem.replace(/[^A-Za-z0-9_$]/g, '_')

  return `${safe.charAt(0).toUpperCase()}${safe.slice(1)}Kt`
}

/**
 * A generated component's longest class file: a lambda in its body, compiled
 * to `<File>Kt$<Name>$1$1$1.class` for a data component and to six levels
 * (`$1$1$1$1$1$1.class`) for a mutation with a path parameter, measured with
 * `kotlinc`. A stream component compiles to no class of its own. The real
 * Android build also runs the Compose compiler plugin, which lowers a
 * composable lambda differently; that build was not measured.
 */
export function componentClassFile(modulePath: string, kind: 'data' | 'mutation'): ClassFileShape {
  return { before: bytes(`${kotlinFileClass(modulePath)}$`), after: bytes(kind === 'data' ? '$1$1$1.class' : '$1$1$1$1$1$1.class') }
}

/**
 * `name`, unchanged when its longest class file (`shape`) fits in
 * {@link MAX_CLASS_FILE_BYTES}; otherwise its longest prefix that fits with a
 * digest of the WHOLE name (`_` + 8 hex digits), so two long names that share
 * the prefix stay distinct and the result is the same on every run. A name that
 * does not fit is one that could not be built on Android, so nothing that built
 * changes.
 */
export function fitClassFile(name: string, shape: ClassFileShape): string {
  const room = MAX_CLASS_FILE_BYTES - shape.before - shape.after
  if (bytes(name) <= room) return name
  const tail = `_${digest(name)}`
  // At least one character: a file class (a tag) too long to leave room for any name is not this function's to fix.
  let head = ''
  for (const ch of name) {
    if (bytes(head + ch) + tail.length > room && head.length > 0) break
    head += ch
  }

  return `${head}${tail}`
}

/** A field type PMTC lifts to `<owner><Field>`: an inline object with fields, alone or beside `null`. */
function liftsDirectly(type: IrType): boolean {
  if (type.kind === 'nullable') return liftsDirectly(type.inner)
  if (type.kind === 'union') return type.options.filter((o) => o.kind === 'object').length === 1 && type.options.some(liftsDirectly)
  return isStructType(type)
}

/**
 * The field segment of a name PMTC's inline-object lift builds (`inline-object-structs.ts`): split on every
 * non-alphanumeric run, each part's first letter upper-cased, the rest kept (`a_Value` → `AValue`, `URLPath` →
 * `URLPath`). Lathe's `pascal` lower-cases camel humps, so it would name the same position differently.
 */
function liftPascal(field: string): string {
  return field
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join('')
}
