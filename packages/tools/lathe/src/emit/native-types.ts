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
 *    HOISTED into a named declaration when the caller collects them.
 */
import type { IrField, IrType } from '../core/ir'

/** A model PMTC declares as a struct: an object with at least one field. */
export function isStructType(type: IrType | undefined): boolean {
  return type?.kind === 'object' && type.fields.length > 0
}

/** A model whose native declaration is its non-null object, named by every reference as `Name | null`. */
export function isNullableStruct(type: IrType | undefined): type is { kind: 'nullable'; inner: IrType } {
  return type?.kind === 'nullable' && isStructType(type.inner)
}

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
      return { ...type, options: type.options.map((o, i) => view(o, ctx, `${hint}Option${i + 1}`, container)) }
    case 'object':
      return viewObject(type, ctx, hint, container)
    default:
      return type
  }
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

/** The first of `hint`, `hint2`, `hint3`, … nothing in the module took, shortened first (`capNativeTypeName`). */
export function claim(hint: string, hoist: NativeHoist): string {
  const base = capNativeTypeName(hint)
  let name = base
  for (let i = 2; hoist.taken.has(name); i++) name = `${base}${i}`
  hoist.taken.add(name)

  return name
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

/** A position in a native view PMTC has no `Codable` / serializable type for. */
export interface NativeGap {
  /** `Model.field`, with `[]` for an array item and `{}` for a map value. */
  path: string
  /**
   * `free-form`: JSON with no schema (`unknown`). `union`: a `oneOf` / `anyOf` of
   * different shapes. PMTC lowers both to Swift `Any` (not `Codable`) and Kotlin
   * `Any` (no kotlinx.serialization serializer), silently.
   */
  kind: 'free-form' | 'union'
}

/**
 * Where a native view holds a type no native module can declare (#4974). A `ref`
 * names another struct model, which is checked on its own. A union of string
 * enums is a string on both targets, and `X | null` an optional `X`, so neither
 * is a gap.
 */
export function nativeGaps(type: IrType, at: string, into: NativeGap[] = []): NativeGap[] {
  switch (type.kind) {
    case 'unknown':
      into.push({ path: at, kind: 'free-form' })
      break
    case 'nullable':
      nativeGaps(type.inner, at, into)
      break
    case 'array':
      nativeGaps(type.items, `${at}[]`, into)
      break
    case 'union': {
      // `X | null` is an optional `X` on both targets.
      const members = type.options.filter((o) => o.kind !== 'null')
      if (members.length === 1) nativeGaps(members[0] as IrType, at, into)
      else if (!members.every((o) => o.kind === 'enum' && o.values.every((v) => typeof v === 'string'))) {
        into.push({ path: at, kind: 'union' })
      }
      break
    }
    case 'object':
      for (const f of type.fields) nativeGaps(f.type, `${at}.${f.name}`, into)
      if (type.additional) nativeGaps(type.additional, `${at}{}`, into)
      break
    default:
      break
  }

  return into
}
