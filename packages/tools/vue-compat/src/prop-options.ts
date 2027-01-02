/**
 * Vue's component `props` option (https://vuejs.org/guide/components/props.html):
 * declared names, `default` (a value or a factory), Boolean casting, and the
 * development-only `required` / `type` / `validator` warnings.
 */
import type { Props } from '@pyreon/core'

/** A prop type: a constructor (`String`, `Number`, `Date`, a class) or a callable one (`Symbol`, `BigInt`). */
export type PropConstructor = (abstract new (...args: never[]) => unknown) | ((...args: never[]) => unknown)

/** A prop's `type`: one constructor, several (`null` among them allows `null`), or `null` for any type. */
export type PropTypeOption = PropConstructor | readonly (PropConstructor | null)[] | null

/** One prop's full declaration, as in Vue. */
export interface PropOptions {
  type?: PropTypeOption
  required?: boolean
  /** The value when the prop is absent or `undefined`. A function is a factory, called once per component instance, unless `type` is `Function`. */
  default?: unknown
  /** Development only: a `false` result warns. A method, so its parameter may name the type of the prop, as in Vue. */
  validator?(value: unknown, props: Record<string, unknown>): boolean
}

/** The `props` option as an object: a declaration per name. */
export type PropDeclarations = Record<string, PropTypeOption | PropOptions>

/** The `props` option: names only, or a declaration per name. */
export type PropsOption = readonly string[] | PropDeclarations

/** Something that makes a `T`: a class, or a function like `String`. `Function` is both. */
type Makes<T> =
  | (new (...args: never[]) => T & {})
  | (() => T)
  | { new (): unknown; (): T; readonly prototype: unknown }

/** Vue's `PropType`: `Array as PropType<string[]>`, `[String, Number] as PropType<Id>`. */
export type PropType<T> = Makes<T> | readonly (Makes<T> | null)[]

/* oxlint-disable typescript/no-explicit-any -- as in Vue: nothing is known of what is in an `Object` or in a prop without a type */
/** The type of a prop that is declared as `C`: the constructor, or the list of them. */
type ValueOf<C> = [C] extends [null]
  ? any
  : [C] extends [ObjectConstructor]
    ? Record<string, any>
    : [C] extends [ArrayConstructor]
      ? unknown[]
      : [C] extends [DateConstructor]
        ? Date
        : [C] extends [readonly (infer Each)[]]
          ? OneOf<Each>
          : [C] extends [(...args: never[]) => infer T]
            ? T
            : [C] extends [PropType<infer T>]
              ? T
              : unknown

type OneOf<C> = C extends null ? null : ValueOf<C>

/** The type of a prop: from its `type`, or from its `default` when it has only that. */
type PropValue<D> = [D] extends [{ type: infer C }]
  ? ValueOf<C>
  : [D] extends [{ default: (...args: never[]) => infer T }]
    ? T
    : [D] extends [{ default: infer T }]
      ? T
      : [D] extends [PropTypeOption]
        ? ValueOf<D>
        : unknown

type NoDefault = { default: undefined | (() => undefined) }

/** The props that always have a value in `setup`: required, with a default, or Boolean (absent is `false`). */
type Present<O> = {
  [K in keyof O]: O[K] extends { required: true } | { default: unknown } | BooleanConstructor | { type: BooleanConstructor }
    ? O[K] extends NoDefault
      ? never
      : K
    : never
}[keyof O]

type Needed<O> = { [K in keyof O]: O[K] extends { required: true } ? K : never }[keyof O]

/** Vue's `ExtractPropTypes`: the props as `setup` sees them, from the `props` option. */
export type ExtractPropTypes<O> = { [K in Present<O> & keyof O]: PropValue<O[K]> } & {
  [K in Exclude<keyof O, Present<O>>]?: PropValue<O[K]>
}

/** Vue's `ExtractPublicPropTypes`: the props as a parent passes them, so one with a default may be left out. */
export type ExtractPublicPropTypes<O> = { [K in Needed<O> & keyof O]: PropValue<O[K]> } & {
  [K in Exclude<keyof O, Needed<O>>]?: PropValue<O[K]>
}

/**
 * The props that `setup` gets for the `props` option `O`. It also gets what is
 * not declared (`children`), as `unknown`.
 */
export type SetupProps<O extends PropsOption> = Readonly<
  O extends readonly (infer Name extends string)[] ? { [K in Name]?: any } : ExtractPropTypes<O>
> &
  Readonly<Record<string, unknown>>
/* oxlint-enable typescript/no-explicit-any */

interface NormalizedProp {
  types: readonly (PropConstructor | null)[] | undefined
  required: boolean
  hasDefault: boolean
  default: unknown
  validator: PropOptions['validator']
  /** Absent becomes `false`; `''` and the hyphenated name become `true` unless `String` is listed before `Boolean`. */
  boolean: boolean
  emptyIsTrue: boolean
  /** `ariaHidden` → `aria-hidden`: `disabled="disabled"` casts to `true`, as in Vue. */
  hyphenated: string
}

export interface NormalizedProps {
  names: string[]
  props: Map<string, NormalizedProp>
}

const isDeclaration = (v: unknown): v is PropOptions =>
  v !== null && typeof v === 'object' && !Array.isArray(v)

function toTypes(type: PropTypeOption | undefined): NormalizedProp['types'] {
  if (type === undefined || type === null) return undefined
  return Array.isArray(type) ? (type as readonly (PropConstructor | null)[]) : [type as PropConstructor]
}

export const camelCase = (name: string): string => name.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase())

export function normalizeProps(option: PropsOption): NormalizedProps {
  if (Array.isArray(option)) return { names: (option as readonly string[]).map(camelCase), props: new Map() }
  const props = new Map<string, NormalizedProp>()
  for (const [written, raw] of Object.entries(option as Record<string, PropTypeOption | PropOptions>)) {
    const name = camelCase(written)
    const decl: PropOptions = isDeclaration(raw) ? raw : { type: raw as PropTypeOption }
    const types = toTypes(decl.type)
    const boolAt = types ? types.indexOf(Boolean) : -1
    const strAt = types ? types.indexOf(String) : -1
    const hasDefault = 'default' in decl
    const prop: NormalizedProp = {
      types,
      required: decl.required === true,
      hasDefault,
      default: decl.default,
      validator: decl.validator,
      boolean: boolAt !== -1,
      emptyIsTrue: boolAt !== -1 && (strAt === -1 || boolAt < strAt),
      hyphenated: name.replace(/\B([A-Z])/g, '-$1').toLowerCase(),
    }
    props.set(name, prop)
  }

  return { names: [...props.keys()], props }
}

/** The given props with the names of the declaration: `my-prop` is given for `myProp`. */
export function byDeclaredNames(given: Props, { names }: NormalizedProps): Props {
  const others = Object.keys(given).filter((key) => key.includes('-') && names.includes(camelCase(key)))
  if (others.length === 0) return given
  const own: Record<string, PropertyDescriptor> = Object.getOwnPropertyDescriptors(given)
  for (const key of others) {
    own[camelCase(key)] = own[key] as PropertyDescriptor
    delete own[key]
  }

  return Object.defineProperties({}, own)
}

/** A default, made once per component instance: `made` keeps it. */
function defaultOf(prop: NormalizedProp, key: string, props: object, made: Map<string, unknown>): unknown {
  if (!made.has(key)) {
    const d = prop.default
    const isFactory = typeof d === 'function' && !(prop.types?.length === 1 && prop.types[0] === Function)
    made.set(key, isFactory ? (d as (props: object) => unknown)(props) : d)
  }

  return made.get(key)
}

/**
 * What a component sees for the prop `key`. Vue's order: an `undefined` value
 * (absent or passed) takes the default; then a Boolean prop that is ABSENT with
 * no default is `false`, and `''` or its own hyphenated name is `true`. A passed
 * `undefined` with no default stays `undefined`.
 */
export function resolveProp(
  prop: NormalizedProp,
  key: string,
  props: object,
  given: (() => unknown) | undefined,
  made: Map<string, unknown>,
): unknown {
  let value = given?.()
  if (value === undefined && prop.hasDefault) value = defaultOf(prop, key, props, made)
  if (prop.boolean) {
    if (!given && !prop.hasDefault) return false
    if (prop.emptyIsTrue && (value === '' || value === prop.hyphenated)) return true
  }

  return value
}

function typeName(t: PropConstructor | null): string {
  return t === null ? 'null' : (t as { name?: string }).name || 'anonymous'
}

function matchesType(value: unknown, t: PropConstructor | null): boolean {
  switch (t as unknown) {
    case null:
      return value === null
    case String:
      return typeof value === 'string'
    case Number:
      return typeof value === 'number'
    case Boolean:
      return typeof value === 'boolean'
    case Function:
      return typeof value === 'function'
    case Symbol:
      return typeof value === 'symbol'
    case BigInt:
      return typeof value === 'bigint'
    case Object:
      return Object.prototype.toString.call(value) === '[object Object]'
    case Array:
      return Array.isArray(value)
    default:
      return value instanceof (t as abstract new (...args: never[]) => unknown)
  }
}

function valueTypeName(value: NonNullable<unknown>): string {
  if (Array.isArray(value)) return 'Array'
  const t = typeof value

  return t === 'object' ? ((value as object).constructor?.name ?? 'Object') : t[0]!.toUpperCase() + t.slice(1)
}

/**
 * Development-only checks, as Vue's: a missing required prop, a type
 * mismatch, a validator that returns false. Reads `props` as the component
 * sees them, so defaults count as present.
 */
export function warnInvalidProps(
  props: Record<string, unknown>,
  normalized: NormalizedProps,
  component: string,
): void {
  const where = component ? ` in <${component}>` : ''
  for (const [key, prop] of normalized.props) {
    const value = props[key]
    if (value === undefined || value === null) {
      if (prop.required && !(value === null && prop.types?.includes(null))) {
        // oxlint-disable-next-line no-console
        console.warn(
          `[Pyreon] vue-compat: missing required prop "${key}"${where}. Pass it, or give it a default in the props option.`,
        )
      }
      continue
    }
    if (prop.types && !prop.types.some((t) => matchesType(value, t))) {
      // oxlint-disable-next-line no-console
      console.warn(
        `[Pyreon] vue-compat: invalid prop "${key}"${where}: expected ${prop.types.map(typeName).join(' | ')}, got ${valueTypeName(value)}. Pass a value of the declared type, or widen the prop's type.`,
      )
      continue
    }
    if (prop.validator && !prop.validator(value, props)) {
      // oxlint-disable-next-line no-console
      console.warn(
        `[Pyreon] vue-compat: invalid prop "${key}"${where}: its validator returned false for ${String(value)}. Pass a value the validator accepts.`,
      )
    }
  }
}
