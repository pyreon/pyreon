import type { IrModel, IrOperation, IrType, IrWebhook } from '../core/ir'
import { childTypes, operationTypes } from '../core/walk'

/** Every shape that several places may hold without a name for it: where it was written, and a number that identifies it. */
export type CopiedShapes = Map<IrType, { at: string; id: number }>

/** How many types a copied shape may hold and still be written out at each place it is used. */
const LARGE = 200

/**
 * Give a name to each copied shape that cannot be written out in place, and return the new models.
 *
 * A merge copies the fields of the models it reads (`allOf: [{ $ref: Expr }, { required: [loc] }]`), and a copied field
 * can be a merge itself; a pointer to something other than a component (`#/…/$defs/X`) has no model either. As objects in memory they are shared, so the document is a graph here, not a tree. Writing it
 * out is what grows: a shape that contains itself has no end, and one used twice inside another used twice doubles at
 * every level. Both end in a reference, like any other model. Every other shape stays inline, so a spec without such
 * a shape reads as it did.
 *
 * `copied` types are changed IN PLACE: a named one becomes the reference, at every place that holds it.
 */
export function nameCopiedShapes(
  doc: { models: readonly IrModel[]; operations: readonly IrOperation[]; webhooks: readonly IrWebhook[] },
  copied: CopiedShapes,
  claimName: (base: string) => string,
  stems: ReadonlyMap<string, string>,
): IrModel[] {
  if (copied.size === 0) return []
  const out: IrModel[] = []
  const name = (type: IrType): void => {
    const model = claimName(nameOf(copied.get(type)?.at ?? ''))
    out.push({ name: model, type: { ...type }, doc: undefined, stem: stems.get(model) })
    for (const key of Object.keys(type)) Reflect.deleteProperty(type, key)
    Object.assign(type, { kind: 'ref', name: model })
  }
  const roots = [
    ...doc.models.map((m) => m.type),
    ...doc.operations.flatMap(operationTypes),
    ...doc.webhooks.flatMap((w) => (w.payload ? [w.payload] : [])),
  ]
  for (const type of inCycles(roots, copied)) name(type)

  // Without cycles, the size of every type is that of its parts, counted once per type.
  const uses = new Map<IrType, number>()
  const sizes = new Map<IrType, number>()
  const count = (type: IrType): void => {
    uses.set(type, (uses.get(type) ?? 0) + 1)
    if (uses.get(type) === 1) for (const c of childTypes(type)) count(c)
  }
  const size = (type: IrType): number => {
    const known = sizes.get(type)
    if (known !== undefined) return known
    const own = childTypes(type).reduce((n, c) => n + size(c), 1)
    const named = own > LARGE && (uses.get(type) ?? 0) > 1 && copied.has(type) && type.kind !== 'ref'
    if (named) name(type)
    sizes.set(type, named ? 1 : own)

    return named ? 1 : own
  }
  const written = [...roots, ...out.map((m) => m.type)]
  for (const type of written) count(type)
  for (const type of written) size(type)

  return out
}

/** The copied types that contain themselves, in the order they are met (Tarjan's strongly connected components). */
function inCycles(roots: readonly IrType[], copied: CopiedShapes): IrType[] {
  const index = new Map<IrType, number>()
  const low = new Map<IrType, number>()
  const stack: IrType[] = []
  const open = new Set<IrType>()
  const found = new Set<IrType>()
  const visit = (type: IrType): number => {
    const at = index.size
    index.set(type, at)
    let lowest = at
    let self = false
    stack.push(type)
    open.add(type)
    for (const c of childTypes(type)) {
      self ||= c === type
      if (!index.has(c)) lowest = Math.min(lowest, visit(c))
      else if (open.has(c)) lowest = Math.min(lowest, index.get(c) ?? at)
    }
    low.set(type, lowest)
    if (lowest === at) {
      const group = stack.splice(stack.lastIndexOf(type))
      for (const t of group) {
        open.delete(t)
        if (copied.has(t) && (group.length > 1 || self)) found.add(t)
      }
    }

    return lowest
  }
  for (const root of roots) if (!index.has(root)) visit(root)

  return [...found]
}

/** Keywords in a pointer that name a position, not a thing. */
const POSITIONS = new Set(['components', 'schemas', '$defs', 'definitions', 'properties', 'items', 'additionalProperties', 'allOf', 'oneOf', 'anyOf', 'paths', 'content', 'schema'])

/** `#/components/schemas/Not/properties/arg` -> `Not_arg`. */
function nameOf(at: string): string {
  const words = at
    .split('/')
    .slice(1)
    .map((seg) => seg.replace(/~1/g, '/').replace(/~0/g, '~'))
    .filter((seg) => !POSITIONS.has(seg) && !/^\d+$/.test(seg))

  return words.join('_') || 'Shape'
}
