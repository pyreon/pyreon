import type { IrModel, IrOperation, IrType, IrWebhook } from '../core/ir'
import { childTypes, isStructType, isWrittenInPlace, operationTypes } from '../core/walk'

/** How many types an inline object may hold and still be written out at each place it is used. */
const LARGE = 200

/** The part of a document that is written out. */
interface Written {
  models: readonly IrModel[]
  operations: readonly IrOperation[]
  webhooks: readonly IrWebhook[]
}

/**
 * Give a name to each inline object that cannot be written out in place, and return the new models.
 *
 * A model that is not an object with fields is written out wherever a native module names it, with the inline objects
 * inside it (`Filter: oneOf [{ and: Filter[] }, …]`). An object that contains itself that way has no end, and one used
 * twice inside another used twice doubles at every level. Both end in a reference, like any other model. Every other
 * object stays inline, so a spec without such a model reads as it did.
 *
 * The types are changed IN PLACE: a named one becomes the reference, at every place that holds it.
 */
export function nameCopiedShapes(
  doc: Written,
  claimName: (base: string) => string,
  stems: ReadonlyMap<string, string>,
): IrModel[] {
  const models = new Map(doc.models.map((m) => [m.name, m.type]))
  /** The parts of a type once it is written out: a reference to a model written in place is that model. */
  const parts = (type: IrType): readonly IrType[] => {
    const target = type.kind === 'ref' ? models.get(type.name) : undefined

    return isWrittenInPlace(target) ? [target] : childTypes(type)
  }
  const inPlace = inlineObjects(doc.models)
  const out: IrModel[] = []
  const name = (type: IrType): void => {
    const model = claimName(nameOf(inPlace.get(type)?.at ?? ''))
    const own = { ...type }
    out.push({ name: model, type: own, doc: undefined, stem: stems.get(model) })
    models.set(model, own)
    for (const key of Object.keys(type)) Reflect.deleteProperty(type, key)
    Object.assign(type, { kind: 'ref', name: model })
  }
  const roots = [
    ...doc.models.map((m) => m.type),
    ...doc.operations.flatMap(operationTypes),
    ...doc.webhooks.flatMap((w) => (w.payload ? [w.payload] : [])),
  ]
  for (const type of inCycles(roots, parts, (t) => inPlace.has(t))) name(type)

  const uses = new Map<IrType, number>()
  const count = (type: IrType): void => {
    uses.set(type, (uses.get(type) ?? 0) + 1)
    if (uses.get(type) === 1) for (const c of parts(type)) count(c)
  }
  const repeated = (type: IrType): boolean => {
    const model = inPlace.get(type)?.model

    // A model's own declaration is its first use.
    return model !== undefined && (uses.get(model) ?? 0) > 2
  }
  const sizes = new Map<IrType, number>()
  const size = (type: IrType): number => {
    const known = sizes.get(type)
    if (known !== undefined) return known
    // What is left of a cycle holds no object to name (a list of itself). It counts once.
    sizes.set(type, 1)
    const own = parts(type).reduce((n, c) => n + size(c), 1)
    const named = own > LARGE && type.kind !== 'ref' && repeated(type)
    if (named) name(type)
    sizes.set(type, named ? 1 : own)

    return named ? 1 : own
  }
  const written = [...roots, ...out.map((m) => m.type)]
  for (const type of written) count(type)
  for (const type of written) size(type)

  return out
}

/** The objects with fields inside models that are written in place, with the model and the pointer they stand at. */
function inlineObjects(models: readonly IrModel[]): Map<IrType, { at: string; model: IrType }> {
  const found = new Map<IrType, { at: string; model: IrType }>()
  const seen = new Set<IrType>()
  const visit = (type: IrType, at: string, model: IrType): void => {
    // A list of itself holds no object, and ends here as well.
    if (seen.has(type)) return
    seen.add(type)
    if (isStructType(type)) found.set(type, { at, model })
    if (type.kind === 'object') for (const f of type.fields) visit(f.type, `${at}/properties/${segment(f.name)}`, model)
    else if (type.kind === 'union') type.options.forEach((o, i) => visit(o, `${at}/${segment(optionLabel(o, i))}`, model))
    else for (const c of childTypes(type)) visit(c, `${at}/items`, model)
    if (type.kind === 'object' && type.additional) visit(type.additional, `${at}/additionalProperties`, model)
  }
  for (const m of models) if (isWrittenInPlace(m.type)) visit(m.type, `#/components/schemas/${segment(m.name)}`, m.type)

  return found
}

/** What tells a union's option apart: the model it names, its tag (`kind: 'add'`), its only field, or its place. */
function optionLabel(option: IrType, index: number): string {
  if (option.kind === 'ref') return option.name
  if (option.kind === 'object') {
    for (const f of option.fields) {
      const [tag, other] = f.required && f.type.kind === 'enum' ? f.type.values : []
      if (typeof tag === 'string' && tag !== '' && other === undefined) return tag
    }
    const [only, second] = option.fields
    if (only && !second) return only.name
  }

  return `option${index + 1}`
}

/** The types that can be named and contain themselves, in the order they are met (Tarjan's strongly connected components). */
function inCycles(
  roots: readonly IrType[],
  parts: (type: IrType) => readonly IrType[],
  nameable: (type: IrType) => boolean,
): IrType[] {
  const index = new Map<IrType, number>()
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
    for (const c of parts(type)) {
      self ||= c === type
      if (!index.has(c)) lowest = Math.min(lowest, visit(c))
      else if (open.has(c)) lowest = Math.min(lowest, index.get(c) ?? at)
    }
    if (lowest === at) {
      const group = stack.splice(stack.lastIndexOf(type))
      for (const t of group) {
        open.delete(t)
        if (nameable(t) && (group.length > 1 || self)) found.add(t)
      }
    }

    return lowest
  }
  for (const root of roots) if (!index.has(root)) visit(root)

  return [...found]
}

function segment(name: string): string {
  return name.replace(/~/g, '~0').replace(/\//g, '~1')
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
