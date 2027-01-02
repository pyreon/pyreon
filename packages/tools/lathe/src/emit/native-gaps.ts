/**
 * What an operation carries that native code has no type for.
 *
 * Swift and Kotlin decode an answer into a type that is fixed when the app is built. PMTC types free-form JSON, a value
 * that is one of several types and a field that is always `null` as `Any`, which neither platform decodes; and a Swift
 * struct cannot hold a value of its own type. The file with such a type does not build, and an app is built from all of
 * its files together. So the operation is left out of the native module, with the models only it needs, and named with
 * the place. All others stay.
 *
 * This says before anything is written what the compilers will do with a type. `native-gaps.test.ts` holds it to them.
 */
import type { IrOperation, IrType, OperationReach } from '../core/ir'
import { bigintAsNumber, collectRefNames } from '../core/walk'
import { fitsNativeModule } from './native-size'
import { isNullableStruct, isStructType, nativeModelType, nativeView } from './native-types'
import { tsType } from './schema'
import { isStreamOnly } from './stream'

type Models = ReadonlyMap<string, IrType>

/** One place without a native type: `Order.meta` is `free-form JSON`. */
interface Gap {
  readonly at: string
  readonly what: string
}

/** What one type says by itself: its gaps, every model it names, and the models it holds by value (not in a list or a map). */
interface Facts {
  readonly gaps: Gap[]
  readonly names: Set<string>
  readonly holds: { readonly at: string; readonly name: string }[]
}

/** Each model is read once, however many operations carry it. */
interface Known {
  readonly facts: Map<string, Facts>
  readonly gaps: Map<string, readonly Gap[]>
}

const known = new WeakMap<Models, Known>()

/** What `op` carries that native code has no type for, or `undefined`: every place, and the sentence that says it. */
export function nativeGaps(op: IrOperation, models: Models): { readonly places: readonly string[]; readonly reason: string } | undefined {
  const found = gapsOf(op, models)
  const [first] = found
  if (first === undefined) return undefined

  return {
    places: found.flat().map((g) => g.at),
    // The first holder only, so the operations it costs are listed together under one reason.
    reason: `${sentence(first)}, and native code has no type for that. Give it another type with \`patches\`, or set \`operations.<id>.hook: false\` to keep the operation on the web.`,
  }
}

/** Is an operation of the run `web-only` because of a type? */
export function lacksNativeType(reach: ReadonlyMap<string, OperationReach>): boolean {
  return [...reach.values()].some((r) => r.noNativeType !== undefined)
}

/** The gaps of the operation's own types, and of every model they lead to: one list for each that has any. */
function gapsOf(op: IrOperation, models: Models): (readonly Gap[])[] {
  // A response or an event that has no type at all is said by `nativeDataBlocker` and `nativeStreamBlocker`. An event
  // next to a JSON answer (`accept` chooses) has no native component, so its type is not in the module.
  const own: readonly (readonly [string, IrType | undefined])[] = [
    ['response', op.response?.kind === 'unknown' ? undefined : op.response],
    ['body', op.body?.type],
    ['event', !isStreamOnly(op) || op.stream?.event.kind === 'unknown' ? undefined : op.stream?.event],
  ]
  const found: (readonly Gap[])[] = []
  const names = new Set<string>()
  for (const [part, type] of own) {
    // Too large to read: `assertNativeSize` stops the run and names the operation.
    if (type === undefined || !fitsNativeModule(type, models)) continue
    const facts = read(nativeView(type, models), `${op.method} ${op.path} ${part}`, models)
    if (facts.gaps.length > 0) found.push(facts.gaps)
    for (const name of facts.names) names.add(name)
  }
  // A Set gives what is added while it is read, so this walks every model once.
  for (const name of names) {
    const gaps = gapsOfModel(name, models)
    if (gaps.length > 0) found.push(gaps)
    for (const next of factsOf(name, models).names) names.add(next)
  }

  return found
}

function gapsOfModel(name: string, models: Models): readonly Gap[] {
  const { gaps } = knownOf(models)
  let own = gaps.get(name)
  if (own === undefined) {
    const facts = factsOf(name, models)
    const itself = facts.holds.filter((h) => leadsTo(h.name, name, models)).map((h) => ({ at: h.at, what: `a \`${name}\` inside a \`${name}\`` }))
    own = [...facts.gaps, ...itself]
    gaps.set(name, own)
  }

  return own
}

/** Does `from` hold `to`, itself or through what it holds? */
function leadsTo(from: string, to: string, models: Models): boolean {
  const seen = new Set([from])
  for (const name of seen) {
    if (name === to) return true
    for (const held of factsOf(name, models).holds) seen.add(held.name)
  }

  return false
}

function factsOf(name: string, models: Models): Facts {
  const { facts } = knownOf(models)
  let own = facts.get(name)
  if (own === undefined) {
    const type = models.get(name)
    own = type === undefined || !fitsNativeModule(type, models, name) ? { gaps: [], names: new Set(), holds: [] } : read(nativeModelType(name, type, models), name, models)
    facts.set(name, own)
  }

  return own
}

function knownOf(models: Models): Known {
  let own = known.get(models)
  if (own === undefined) {
    own = { facts: new Map(), gaps: new Map() }
    known.set(models, own)
  }

  return own
}

function read(view: IrType, at: string, models: Models): Facts {
  const facts: Facts = { gaps: [], names: new Set(), holds: [] }
  collectRefNames(view, facts.names)
  collect(view, at, true, models, facts)

  return facts
}

/** `at` is `Model.field`, with `[]` for an item of a list and `{}` for a value of a map. */
function collect(type: IrType, at: string, byValue: boolean, models: Models, into: Facts): void {
  switch (type.kind) {
    case 'unknown':
      into.gaps.push({ at, what: 'free-form JSON' })
      break
    case 'null':
      into.gaps.push({ at, what: 'always `null`' })
      break
    case 'enum': {
      // Written as one scalar natively, and a text does not decode into a number.
      const kinds = [...new Set(type.values.map((v) => typeof v))].sort()
      if (kinds.length > 1) into.gaps.push({ at, what: `an enum of ${kinds.length} types (${kinds.map(shortType).join(', ')})` })
      break
    }
    case 'ref': {
      const target = models.get(type.name)
      if (target === undefined) break
      if (isStructType(target) || isNullableStruct(target)) {
        if (byValue) into.holds.push({ at, name: type.name })
      }
      // The native view writes a list, a map or a union in place. Its name is only left where it leads back to itself.
      else into.gaps.push({ at, what: `a \`${type.name}\` inside a \`${type.name}\`` })
      break
    }
    case 'nullable':
      collect(type.inner, at, byValue, models, into)
      break
    case 'array':
      collect(type.items, `${at}[]`, false, models, into)
      break
    case 'union':
      collectUnion(type, at, byValue, models, into)
      break
    case 'object':
      for (const f of type.fields) collect(f.type, `${at}.${f.name}`, byValue, models, into)
      // Next to declared fields the other keys are not in the native type at all.
      if (type.fields.length > 0) break
      if (type.additional) collect(type.additional, `${at}{}`, false, models, into)
      else into.gaps.push({ at, what: 'an object without fields' })
      break
    default:
      break
  }
}

function collectUnion(type: Extract<IrType, { kind: 'union' }>, at: string, byValue: boolean, models: Models, into: Facts): void {
  const options = nativeOptions(type)
  if (options.size > 1) {
    into.gaps.push({ at, what: options.has('unknown') ? 'free-form JSON' : `one of ${options.size} types (${[...options].map(shortType).join(', ')})` })

    return
  }
  for (const o of type.options) if (o.kind !== 'null') collect(o, at, byValue, models, into)
}

/** The types PMTC tells apart in a union: it reads two options written alike as one, and `null` as an optional. */
function nativeOptions(type: Extract<IrType, { kind: 'union' }>): Set<string> {
  const out = new Set<string>()
  for (const o of type.options) {
    const option = o.kind === 'nullable' ? o.inner : o
    if (option.kind === 'union') for (const nested of nativeOptions(option)) out.add(nested)
    else if (option.kind !== 'null') out.add(tsType(bigintAsNumber(option), 0, true, true))
  }

  return out
}

const shortType = (text: string): string => (text.startsWith('{') ? 'an object' : `\`${text}\``)

function sentence(gaps: readonly Gap[]): string {
  const byWhat = new Map<string, string[]>()
  for (const g of gaps) byWhat.set(g.what, [...(byWhat.get(g.what) ?? []), `\`${g.at}\``])

  return [...byWhat].map(([what, places]) => `${places.join(', ')} ${places.length === 1 ? 'is' : 'are'} ${what}`).join('; ')
}
