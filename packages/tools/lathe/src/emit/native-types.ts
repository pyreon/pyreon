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
import { pascal } from '../core/naming'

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
    case 'object': {
      const fields: IrField[] = type.fields.map((f) => ({ ...f, type: view(f.type, ctx, `${hint}${pascal(f.name)}`, false) }))
      const additional = type.additional ? view(type.additional, ctx, `${hint}Value`, true) : undefined
      const viewed: IrType = { kind: 'object', fields, additional }
      // A struct-shaped object in an array / map position has no native type unless it is NAMED.
      return container && fields.length > 0 && ctx.hoist ? hoisted(viewed, hint, ctx.hoist) : viewed
    }
    default:
      return type
  }
}

function hoisted(type: IrType, hint: string, hoist: NativeHoist): IrType {
  let name = hint
  for (let i = 2; hoist.taken.has(name); i++) name = `${hint}${i}`
  hoist.taken.add(name)
  hoist.decls.push({ name, type })

  return { kind: 'ref', name }
}
