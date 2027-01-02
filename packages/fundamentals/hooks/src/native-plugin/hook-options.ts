// The options object of a hook (`useMap({ camera, markers })`) on iOS and Android.
//
// `HOOK_OPTIONS` names every option of the web hook: the type of the table takes its keys from the hook's own options type, so
// an option added on the web does not type-check until it is here. The runtimes take the options in the constructor, which
// runs once, as the web hook reads them once. What the app writes there decides where the constructor runs on SwiftUI:
//
//   a literal or a constant of the file   → the `@State` initializer
//   a prop, or a `const` made from props  → the generated `init` (a stored property's initializer cannot read another member)
//   a signal, a computed, a function      → no place reads it before the screen exists: the build stops and says so
//
// Compose reads all of them in `remember { }`, and has the same rule: an app builds for both platforms or for none. Whatever
// cannot be passed on stops the build with the hook and the option.

import {
  type CallRecognizer,
  type CompilerModule,
  type DeclEmitter,
  type EmitContext,
  type ExprIR,
  type ExtDecl,
  type ExtDeclSpec,
  type ExtPayload,
  inSourceOrder,
  type OrderedValues,
  substituteIdentifier,
  type SwiftEmitContext,
  type TypeIR,
} from '@pyreon/native-compiler/plugin-api'
import type { useClipboard } from '../useClipboard'
import type { UseDatabaseOptions } from '../useDatabase'
import type { UseGeolocationOptions } from '../useGeolocation'
import type { UseMapOptions } from '../useMap'
import type { UseWebSocketOptions } from '../useWebSocket'
import { passedValue, writtenOut, writtenProperties } from './written-object'

type RecognizerCtx = Parameters<CallRecognizer>[1]
type AstNode = Parameters<RecognizerCtx['expr']>[0]

/**
 * How a value is written natively. `recognizer`: no argument of the constructor, the hook's own recognizer reads it. It puts
 * an expression into the payload under the option's name, so that {@link optionArguments} checks it like the others.
 */
type OptionKind = 'number' | 'boolean' | 'camera' | 'markers' | 'recognizer'
type Options<T> = Readonly<Record<keyof T, OptionKind>>

/** In the order of the native parameters: Swift takes labelled arguments only in that order. */
export const HOOK_OPTIONS = {
  useClipboard: { timeoutMs: 'number' } satisfies Options<NonNullable<Parameters<typeof useClipboard>[0]>>,
  useDatabase: { perUser: 'recognizer' } satisfies Options<UseDatabaseOptions>,
  useGeolocation: { enableHighAccuracy: 'boolean', timeout: 'number', maximumAge: 'number' } satisfies Options<UseGeolocationOptions>,
  useMap: { camera: 'camera', markers: 'markers' } satisfies Options<UseMapOptions>,
  useWebSocket: { autoConnect: 'recognizer', maxMessages: 'number' } satisfies Options<UseWebSocketOptions>,
} as const

export type HookWithOptions = keyof typeof HOOK_OPTIONS

/** The options that go into the native constructor, by name. */
type Passed = Record<string, ExprIR>

const kindsOf = (hook: HookWithOptions): Readonly<Record<string, OptionKind>> => HOOK_OPTIONS[hook]
/** The hook and the binding a message is about. */
export const call = (hook: string, name: string): string => `${hook}() \`${name}\``

/** Every option written at the call, `undefined` values left out as on the web; anything unreadable stops the build. */
export function readOptions(hook: HookWithOptions, arg: AstNode | undefined, ctx: RecognizerCtx): Record<string, AstNode> {
  const written = passedValue(arg, ctx)
  const options: Record<string, AstNode> = {}
  if (written === undefined) return options
  const where = call(hook, ctx.declName)
  if (written.type !== 'ObjectExpression') {
    return ctx.fail(`${where}: write its options as an object, in the call or as a constant of this file. iOS and Android must know at build time which options are set.`)
  }
  const kinds = kindsOf(hook)
  for (const prop of writtenProperties(written, where, 'option', ctx)) {
    const key = ctx.propKey(prop)
    if (key === undefined) return ctx.fail(`${where}: write each option by name. A computed name hides from iOS and Android which options are set.`)
    if (!Object.hasOwn(kinds, key)) {
      return ctx.fail(`${where}: there is no option \`${key}\`. It takes ${Object.keys(kinds).map((k) => `\`${k}\``).join(', ')}.`)
    }
    const value = ctx.unwrap(prop.value as AstNode)
    const held = passedValue(value, ctx)
    // A constant that holds `null` is no number to convert, and one that holds `undefined` passes nothing.
    if (value !== undefined && held !== undefined) options[key] = held.type === 'Literal' && held.value === null ? held : value
  }

  return options
}

/** The options that go into the native constructor, as the declaration carries them. */
export function constructorOptions(hook: HookWithOptions, options: Readonly<Record<string, AstNode>>, ctx: RecognizerCtx): Passed {
  const kinds = kindsOf(hook)
  const passed: Passed = {}
  for (const [name, node] of Object.entries(options)) {
    const kind = kinds[name]
    if (kind === 'recognizer') continue
    // A camera or a marker list is built field by field, so a constant holding one is read here.
    passed[name] = ctx.expr(kind === 'camera' || kind === 'markers' ? writtenOut(node, `${call(hook, ctx.declName)}: the option \`${name}\``, 'field', ctx) : node)
  }

  return passed
}

/** `{ type, payload }` for a container built with the options of `hook`; without options the payload is as before. */
export function optionsSpec(type: string, hook: HookWithOptions, passed: Passed, payload: ExtPayload = {}): ExtDeclSpec {
  return { type, payload: Object.keys(passed).length === 0 ? payload : ({ ...payload, hook, options: passed } as unknown as ExtPayload) }
}

/** A recognizer for a hook whose only argument is its options. */
export const recognizeOptions = (type: string, hook: HookWithOptions): CallRecognizer => (_call, ctx) =>
  optionsSpec(type, hook, constructorOptions(hook, readOptions(hook, ctx.args[0], ctx), ctx))

const optionsOf = (d: ExtDecl): Passed => (d.payload as unknown as { options?: Passed } | undefined)?.options ?? {}

// ---------------------------------------------------------------------------------------------------------------------
// values
// ---------------------------------------------------------------------------------------------------------------------

const DOUBLE: TypeIR = { kind: 'number', float: true }
const BOOLEAN: TypeIR = { kind: 'boolean' }

const bare = (e: ExprIR): ExprIR => (e.kind === 'paren' ? bare(e.inner) : e)

/** The whole number a literal holds (`14`, `-122`), or `undefined`. */
function wholeNumber(e: ExprIR): number | undefined {
  const value = bare(e)
  if (value.kind === 'literal') return typeof value.value === 'number' && Number.isInteger(value.value) ? value.value : undefined
  if (value.kind !== 'unary' || value.op !== '-') return undefined
  const inner = wholeNumber(value.argument)

  return inner === undefined ? undefined : -inner
}

/** `number | undefined`, as an optional prop has it. */
const isOptionalNumber = (t: TypeIR): boolean =>
  t.kind === 'union' && t.branches.some((b) => b.kind === 'number') && t.branches.every((b) => b.kind === 'number' || b.kind === 'undefined' || b.kind === 'null')

/**
 * A number as a `Double` on both targets: a whole-number literal gets its `.0`, any other whole number is converted, and so
 * is one whose type the compiler does not know (`counter.count()`), since converting a `Double` changes nothing.
 */
export function asDouble(e: ExprIR, ctx: EmitContext): string {
  const whole = wholeNumber(e)
  if (whole !== undefined) return `${whole}.0`
  const value = bare(e)
  if (value.kind === 'literal' && value.value === null) return ctx.expr(e)
  const type = ctx.inferType(e)
  if (type.kind === 'unknown') return ctx.target === 'swift' ? `Double(${ctx.expr(e)})` : `(${ctx.expr(e)}).toDouble()`
  if (!isOptionalNumber(type)) return ctx.argument(e, DOUBLE)

  return ctx.target === 'swift' ? `(${ctx.expr(e)}).map { Double($0) }` : `(${ctx.expr(e)})?.toDouble()`
}

const MAP_SHAPES = {
  camera: { type: 'PyreonMapCamera', fields: { latitude: 'double', longitude: 'double', zoom: 'double' } },
  marker: { type: 'PyreonMapMarker', fields: { id: 'string', latitude: 'double', longitude: 'double', title: 'optional-string' } },
} as const

const argument = (name: string, value: string, ctx: EmitContext): string => (ctx.target === 'swift' ? `${name}: ${value}` : `${name} = ${value}`)

/** One field of a camera or marker, marked as a value of the source: the runtime has its own order of the fields. */
function fieldValue(values: OrderedValues, kind: string | undefined, field: { readonly name: string; readonly value: ExprIR }, ctx: EmitContext): string {
  return kind === 'double' ? values.of(field.name, asDouble(field.value, ctx), 'Double') : values.of(field.name, ctx.expr(field.value))
}

/**
 * A camera or marker literal as the runtime's own type, field by field; `undefined` when it is not a literal of that shape
 * (`unknown` hears the fields the type does not have).
 */
export function mapValue(shape: 'camera' | 'marker', lit: ExprIR, ctx: EmitContext, unknown: (type: string, names: string) => void): string | undefined {
  if (lit.kind !== 'object' || (lit.spreads !== undefined && lit.spreads.length > 0)) return undefined
  const { type } = MAP_SHAPES[shape]
  const fields: Readonly<Record<string, string>> = MAP_SHAPES[shape].fields
  const extra = lit.fields.filter((f) => !Object.hasOwn(fields, f.name))
  if (extra.length > 0) {
    unknown(type, extra.map((f) => `\`${f.name}\``).join(', '))

    return undefined
  }
  const values = inSourceOrder(ctx.target, lit.fields.map((f) => ({ key: f.name, value: f.value })))
  const args = Object.entries(fields).flatMap(([name, kind]) => {
    const f = lit.fields.find((x) => x.name === name)
    if (f === undefined) return kind === 'optional-string' ? [] : [argument(name, kind === 'double' ? '0.0' : '""', ctx)]

    return [argument(name, fieldValue(values, kind, f, ctx), ctx)]
  })

  return values.call(`${type}(${args.join(', ')})`)
}

/**
 * A copy of a camera or marker of the runtime with other values, `{ ...map.camera(), zoom: 3 }`; `undefined` when it is
 * anything else. The fields of the Swift types are constants, so the copy is built like a new one.
 */
export function mapCopy(shape: 'camera' | 'marker', copy: ExprIR, ctx: EmitContext): string | undefined {
  if (copy.kind !== 'object' || copy.spreads?.length !== 1) return undefined
  const { type } = MAP_SHAPES[shape]
  const fields: Readonly<Record<string, string>> = MAP_SHAPES[shape].fields
  // A field written before the spread is overwritten by it.
  const changed = copy.fields.filter((f) => (f.afterSpreads ?? 1) > 0)
  if (changed.some((f) => !Object.hasOwn(fields, f.name))) return undefined
  const values = inSourceOrder(ctx.target, changed.map((f) => ({ key: f.name, value: f.value })))
  const valueOf = (name: string): string | undefined => {
    const field = changed.findLast((f) => f.name === name)

    return field === undefined ? undefined : fieldValue(values, fields[name], field, ctx)
  }
  const source = ctx.expr(copy.spreads[0]!)
  const written = Object.keys(fields).map((name) => [name, valueOf(name)] as const)
  if (ctx.target === 'kotlin') {
    const args = written.flatMap(([name, value]) => (value === undefined ? [] : [argument(name, value, ctx)])).join(', ')
    const inPlace = `${source}.copy(`
    const copied = values.call(`${inPlace}${args})`)

    // Values that are bound run before the call, and the copied one is read before them.
    return copied.startsWith(inPlace) ? copied : `run { val pyreonCopied = ${source}; ${values.call(`pyreonCopied.copy(${args})`)} }`
  }

  return `{ let pyreonCopied = ${source}; return ${values.call(`${type}(${written.map(([name, value]) => argument(name, value ?? `pyreonCopied.${name}`, ctx)).join(', ')})`, type)} }()`
}

/** The text of one option's value; a value that cannot be written as the runtime's type stops the build. */
function optionValue(kind: OptionKind, value: ExprIR, where: string, ctx: EmitContext): string {
  if (kind === 'number') return asDouble(value, ctx)
  if (kind === 'boolean') return ctx.exprAs(BOOLEAN, value)
  const unknown = (type: string, names: string): never => {
    throw new Error(`[Pyreon] ${where}: ${type} has no field ${names}.`)
  }
  if (kind === 'camera') {
    const camera = mapValue('camera', bare(value), ctx, unknown)
    if (camera === undefined) throw new Error(`[Pyreon] ${where} must be written out, \`{ latitude: …, longitude: …, zoom: … }\`, in the call or as a constant of this file.`)

    return camera
  }
  const list = bare(value)
  const items = list.kind === 'array' ? list.elements.map((el) => mapValue('marker', bare(el), ctx, unknown)) : [undefined]
  if (items.some((i) => i === undefined)) {
    throw new Error(`[Pyreon] ${where} must be a list of markers written out, \`[{ id: …, latitude: …, longitude: … }]\`. For markers from data, call \`addMarker({ … })\` for each one in onMount.`)
  }

  return ctx.target === 'swift' ? `[${items.join(', ')}]` : `listOf(${items.join(', ')})`
}

// ---------------------------------------------------------------------------------------------------------------------
// declarations
// ---------------------------------------------------------------------------------------------------------------------

/** What to write instead when the value only exists while the screen runs. */
const later = (hook: HookWithOptions): string =>
  hook === 'useMap' ? 'Pass a constant or a prop, or set it in onMount with `setCamera({ … })` or `addMarker({ … })`.' : 'Pass a constant or a prop.'

/** `value` with each `const` of the component replaced by what it holds, down to props, signals and other hooks. */
function withoutConsts(value: ExprIR, ctx: EmitContext): ExprIR {
  const { valueConsts } = ctx.component()
  let held = value
  // A `const` names only those above it, so none is left after one turn for each.
  for (let turn = 0; turn < valueConsts.size; turn++) {
    for (const [name, definition] of valueConsts) held = substituteIdentifier(held, name, definition) ?? held
  }

  return held
}

/** The options are read once, before the screen exists: only props and constants have a value there. */
function refuseLaterValues(name: string, value: ExprIR, d: ExtDecl, hook: HookWithOptions, ctx: EmitContext): void {
  for (const [read, owner] of ctx.component().reads(withoutConsts(value, ctx), [])) {
    if (owner === 'prop') continue
    throw new Error(`[Pyreon] ${call(hook, d.name)}: the option \`${name}\` reads \`${read}\`, which has no value yet when the screen is created, and the option is read then. ${later(hook)}`)
  }
}

/** The constructor's arguments for the options the app passed, in the order of the table. */
export function optionArguments(d: ExtDecl, ctx: EmitContext): string[] {
  const payload = d.payload as unknown as { hook?: HookWithOptions } & Record<string, unknown>
  const { hook } = payload
  if (hook === undefined) return []

  return Object.entries(kindsOf(hook)).flatMap(([name, kind]) => {
    const written = (kind === 'recognizer' ? payload[name] : optionsOf(d)[name]) as ExprIR | boolean | undefined
    if (written === undefined || typeof written === 'boolean') return []
    refuseLaterValues(name, written, d, hook, ctx)
    if (kind === 'recognizer') return []
    const value = ctx.target === 'swift' ? (ctx as SwiftEmitContext).inlineConsts(written) : written
    const text = optionValue(kind, value, `${call(hook, d.name)}: the option \`${name}\``, ctx)

    return [`${name}${ctx.target === 'swift' ? ':' : ' ='} ${text}`]
  })
}

const SEEDED = '-seeded'

/** The declaration's type without the mark {@link seedFromProps} gives it. */
export const plainType = (type: string): string => (type.endsWith(SEEDED) ? type.slice(0, -SEEDED.length) : type)

/** The same table entry for a declaration type and its seeded twin. */
export const bothTypes = <T>(type: string, value: T): Record<string, T> => ({ [type]: value, [type + SEEDED]: value })

/**
 * The emitters of a container `swiftType(options)` under its type, and under the seeded one: declared with its type only and
 * built in the generated `init`, where a prop is a parameter.
 */
export function optionDecls(type: string, swiftType: string, rest: Omit<DeclEmitter, 'swift' | 'swiftInit'>): Record<string, DeclEmitter> {
  const construct = (d: ExtDecl, ctx: EmitContext): string => `${swiftType}(${optionArguments(d, ctx).join(', ')})`

  return {
    [type]: { ...rest, swift: (d, ctx) => `@State private var ${ctx.ident(d.name)} = ${construct(d, ctx)}` },
    [type + SEEDED]: {
      ...rest,
      swift: (d, ctx) => `@State private var ${ctx.ident(d.name)}: ${swiftType}`,
      swiftInit: {
        order: 0,
        optionalSlotReason: 'an option of one of its hooks reads a prop, which already needs a generated init(), and the optional-slot initializers cannot',
        lines: (d, ctx) => [`_${ctx.ident(d.name)} = State(initialValue: ${construct(d, ctx)})`],
      },
    },
  }
}

const readsAny = (node: unknown, names: ReadonlySet<string>): boolean => {
  if (node === null || typeof node !== 'object') return false
  const { kind, name } = node as { kind?: unknown; name?: unknown }
  if (kind === 'identifier' && names.has(name as string)) return true

  return Object.values(node).some((child) => readsAny(child, names))
}

/** Marks each container whose options read something of the component, so SwiftUI builds it in the generated `init`. */
export function seedFromProps(module: CompilerModule): void {
  for (const c of module.components) {
    const own = new Set(c.props.map((p) => p.name))
    if (c.propsParamName !== undefined) own.add(c.propsParamName)
    for (const d of c.decls) if ('name' in d && typeof d.name === 'string') own.add(d.name)
    for (const [i, d] of c.decls.entries()) {
      if (d.kind !== 'ext' || d.plugin !== '@pyreon/hooks' || plainType(d.type) !== d.type) continue
      if (readsAny(optionsOf(d), own)) c.decls[i] = { ...d, type: d.type + SEEDED }
    }
  }
}
