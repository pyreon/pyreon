/**
 * How much of a document a native module writes in place.
 *
 * A native module repeats what PMTC cannot refer to by name: every model that is not a struct, and with zod every
 * model a schema refers to (`inlineRefsOnNative`). Models that refer to each other multiply there, so the size is
 * counted before anything is written.
 */
import type { IrDocument, IrType } from '../core/ir'
import { childTypes, isWrittenInPlace, operationTypes } from '../core/walk'

/** The most types one model or operation of a native module may hold. It is some megabytes of source. */
export const MAX_NATIVE_TYPES = 100_000

/** The most types a zod schema may hold with its references nested in it. The largest in GitHub's API has about 5,000. */
export const MAX_NESTED_SCHEMA_TYPES = 10_000

type Models = ReadonlyMap<string, IrType>

/**
 * The types written for `type`, where `nested` says which models are written in place. Stops above `limit`: the full
 * number can be too large to count to.
 */
function writtenSize(type: IrType, models: Models, nested: (target: IrType) => boolean, limit: number, own?: string): number {
  const open = new Set(own === undefined ? [] : [own])
  let size = 0
  const visit = (t: IrType): void => {
    size++
    if (size > limit) return
    if (t.kind !== 'ref') {
      for (const c of childTypes(t)) visit(c)

      return
    }
    const target = models.get(t.name)
    if (target === undefined || open.has(t.name) || !nested(target)) return
    open.add(t.name)
    visit(target)
    open.delete(t.name)
  }
  visit(type)

  return size
}

/** Is a zod schema of `type` small enough to nest what it refers to? `own` is the model it is the schema of. */
export function nestsReferences(type: IrType, models: Models, own?: string): boolean {
  return writtenSize(type, models, () => true, MAX_NESTED_SCHEMA_TYPES, own) <= MAX_NESTED_SCHEMA_TYPES
}

/** Refuse a document whose native modules would not fit in memory, naming the model or operation. */
export function assertNativeSize(doc: IrDocument): void {
  const models: Models = new Map(doc.models.map((m) => [m.name, m.type]))
  const check = (type: IrType, what: string, own?: string): void => {
    if (writtenSize(type, models, isWrittenInPlace, MAX_NATIVE_TYPES, own) <= MAX_NATIVE_TYPES) return
    throw new Error(
      `[Pyreon] lathe: ${what} is too large for a native module: written out, it holds more than ${MAX_NATIVE_TYPES.toLocaleString('en-US')} types. ` +
        'Native code has no name for a union, a list or a map, so such a model is written out wherever another one uses it, and here they multiply. ' +
        "Make the models it is built from objects with fields (`patches` can change the spec), leave its operations out with `filters`, or generate for the web alone (`target: 'web'`).",
    )
  }
  for (const m of doc.models) check(m.type, `the model \`${m.name}\``, m.name)
  for (const op of doc.operations) {
    for (const t of operationTypes(op)) check(t, `the operation \`${op.id}\``)
  }
}
