/**
 * Deterministic sample values, shared by every emitter that needs one.
 *
 * Mocks, JSDoc examples and preview arguments used to be free to disagree
 * about what a "sample `Pet`" is. Deriving all three here means the example a
 * reader copies out of a hover is the value the mock returns.
 */
import { MAX_SMALLEST_SIZE, modelIndex, smallestValue, smallestValues, type SmallestValues } from './graph'
import type { IrArrayType, IrDocument, IrField, IrModel, IrType } from './ir'
import { asGeneratedValue, conforms, itemKey, sampleNumber, sampleString } from './sample'

/** How many values a fixture holds before its nested lists are thinned out. */
const MAX_VALUES = 2_000

/** Lists inside how many other lists still get elements, richest first. */
const LIST_LEVELS = [Number.POSITIVE_INFINITY, 3, 2, 1] as const

/** `type` has no value here: each one would hold a model that is already open. */
const NONE = Symbol('no value')

/**
 * A deterministic sample value for a type — the value the mock fixtures, the
 * generated `@example` blocks and the Atlas previews all agree on.
 *
 * A field's spec `example` wins when it satisfies the field's type; otherwise
 * the value is derived constraints-first (enum, pattern, length, range), with
 * no randomness, so the same spec always produces the same bytes.
 *
 * It follows the schema as deep as the schema goes and ends at RECURSION, never
 * at a depth: only a `$ref` can close a cycle, so a model inside itself is the
 * one place a walk would not end. There the value leaves the optional field
 * out, empties the list, takes the `null` or the next member of the union —
 * always something the schema accepts.
 *
 * Models shared by many others can make a finite value enormous. Past
 * {@link MAX_VALUES} the innermost lists are emptied first, and at the end the
 * smallest valid value is written.
 *
 * A type without any value that can be written down (`generate` reports the
 * model as `no-finite-value`) samples as `null`.
 */
export function sampleValue(type: IrType, doc: IrDocument, index = 0): unknown {
  const models = modelIndex(doc)
  const values = smallestValues(doc)
  const least = smallestValue(type, values.models, models)
  if (!least || least.size > MAX_SMALLEST_SIZE) return null
  const base = { models, values, open: new Set<string>() }
  for (const listLevels of LIST_LEVELS) {
    const walk: Walk = { ...base, listLevels, left: MAX_VALUES, smallest: false }
    const value = sample(type, walk, 0, undefined, index)
    if (walk.left >= 0) return value
  }

  return sample(type, { ...base, listLevels: 0, left: Number.POSITIVE_INFINITY, smallest: true }, 0, undefined, index)
}

interface Walk {
  readonly models: ReadonlyMap<string, IrModel>
  readonly values: SmallestValues
  /** The models around the current position. */
  readonly open: Set<string>
  readonly listLevels: number
  /** Only what the schema requires, by the shortest way. */
  readonly smallest: boolean
  /** Values still allowed; below zero the walk is abandoned. */
  left: number
}

function sample(type: IrType, walk: Walk, lists: number, field: IrField | undefined, index: number): unknown {
  if (--walk.left < 0) return NONE
  // A spec `example` is used only when it satisfies the schema it sits in —
  // real specs carry examples that contradict their own types (audit C7).
  if (field?.example !== undefined) {
    const resolve = (name: string): IrType | undefined => walk.models.get(name)?.type
    // An int64 example is a JSON number in the spec; the generated type is a
    // bigint, and the fixture has to be one too.
    if (conforms(field.example, type, resolve)) return asGeneratedValue(field.example, type, resolve)
  }
  switch (type.kind) {
    case 'enum':
      return type.values[0]
    case 'nullable': {
      // The non-null shape: a fixture of `null` renders nothing, so it tests
      // nothing. A nullable OPTIONAL field is omitted below instead.
      if (walk.smallest && !isScalar(type.inner)) return null
      const value = sample(type.inner, walk, lists, field, index)
      return value === NONE ? null : value
    }
    case 'string':
      return sampleString(type, field, index)
    case 'number':
      return sampleNumber(type, index)
    case 'bigint':
      return BigInt(sampleNumber({ ...type, kind: 'number', integer: true }, index))
    case 'boolean':
      return true
    case 'null':
      return null
    case 'unknown':
      return null
    case 'array':
      return sampleArray(type, walk, lists)
    case 'ref': {
      const model = walk.models.get(type.name)
      if (!model) return null
      if (walk.open.has(type.name) || !walk.values.models.has(type.name)) return NONE
      walk.open.add(type.name)
      const value = sample(model.type, walk, lists, undefined, index)
      walk.open.delete(type.name)

      return value
    }
    case 'union': {
      if (type.options.length === 0) return null
      for (const option of walk.smallest ? [shortest(type.options, walk)] : type.options) {
        const value = sample(option, walk, lists, undefined, 0)
        if (value !== NONE) return value
      }

      return NONE
    }
    case 'object': {
      const out: Record<string, unknown> = {}
      for (const f of type.fields) {
        // Optional fields are included when they carry an example, and when
        // they are an ENUM — an enum drives a visible variant (a status badge,
        // a filter), so a fixture that omits it renders the one state a UI
        // never has to handle. Other optionals stay out to keep fixtures small.
        const base = f.type.kind === 'nullable' ? f.type.inner : f.type
        if (!f.required && (walk.smallest || (f.example === undefined && base.kind !== 'enum'))) continue
        const value = sample(f.type, walk, lists, f, index)
        if (value !== NONE) out[f.name] = value
        else if (f.required) return NONE
      }

      return out
    }
  }
}

function sampleArray(type: IrArrayType, walk: Walk, lists: number): unknown {
  // Two elements: one is indistinguishable from a scalar in a UI, three is
  // noise. Two proves the list renders. The INDEX is threaded so the
  // elements differ — identical elements share an id, which collapses a
  // keyed `<For>` to one row and trips the duplicate-key warning, so a
  // fixture that ships them tests the opposite of what it looks like.
  //
  // `minItems` / `maxItems` win over the two: a fixture the generated
  // schema rejects fails every test that uses it, with a validation error
  // about data the test never wrote.
  const min = type.minItems ?? 0
  const n = Math.min(Math.max(lists < walk.listLevels ? 2 : 0, min), type.maxItems ?? Number.POSITIVE_INFINITY)
  const out: unknown[] = []
  for (let i = 1; i <= n; i++) {
    const value = sample(type.items, walk, lists + 1, undefined, i)
    if (value === NONE) return min > 0 ? NONE : []
    out.push(value)
  }

  return type.uniqueItems ? distinct(out, resolved(type.items, walk)) : out
}

/** `values` without repeats, topped up from the item's own value set where it has one. */
function distinct(values: readonly unknown[], items: IrType): unknown[] {
  const more =
    items.kind === 'enum'
      ? items.values
      : items.kind === 'boolean'
        ? [true, false]
        : items.kind === 'string' && !items.format
          ? values.map((v, i) => `${String(v)} ${i + 1}`)
          : []
  const resolve = (): undefined => undefined
  const out = new Map<string, unknown>()
  for (const v of [...values, ...more.filter((m) => conforms(m, items, resolve))]) {
    if (out.size === values.length) break
    const key = itemKey(v)
    if (!out.has(key)) out.set(key, v)
  }

  return [...out.values()]
}

/** The type behind references and `null`, for a type that has a value. */
function resolved(type: IrType, walk: Walk): IrType {
  if (type.kind === 'nullable') return resolved(type.inner, walk)
  const target = type.kind === 'ref' ? walk.models.get(type.name)?.type : undefined
  return target && walk.values.models.has((type as { name: string }).name) ? resolved(target, walk) : type
}

/** The member whose smallest value nests the fewest models; following it always ends. */
function shortest(options: readonly IrType[], walk: Walk): IrType {
  let best = options[0] as IrType
  let height = Number.POSITIVE_INFINITY
  for (const option of options) {
    const h = smallestValue(option, walk.values.models, walk.models)?.height ?? Number.POSITIVE_INFINITY
    if (h < height) {
      best = option
      height = h
    }
  }

  return best
}

function isScalar(type: IrType): boolean {
  return type.kind !== 'ref' && type.kind !== 'object' && type.kind !== 'array' && type.kind !== 'union'
}
