/**
 * Vue's component `props` option (https://vuejs.org/guide/components/props.html):
 * declared names, `default` (a value or a factory), Boolean casting, and the
 * development-only `required` / `type` / `validator` warnings.
 */

/** A prop type: a constructor (`String`, `Number`, `Date`, a class) or a callable one (`Symbol`, `BigInt`). */
export type PropConstructor = (abstract new (...args: never[]) => unknown) | ((...args: never[]) => unknown)

/** A prop's `type`: one constructor, several, or `null` for any type. */
export type PropTypeOption = PropConstructor | readonly PropConstructor[] | null

/** One prop's full declaration, as in Vue. */
export interface PropOptions {
  type?: PropTypeOption
  required?: boolean
  /** The value when the prop is absent or `undefined`. A function is a factory, called once per component instance, unless `type` is `Function`. */
  default?: unknown
  /** Development only: a `false` result warns. */
  validator?: (value: unknown, props: Record<string, unknown>) => boolean
}

/** The `props` option: names only, or a declaration per name. */
export type PropsOption = readonly string[] | Record<string, PropTypeOption | PropOptions>

interface NormalizedProp {
  types: readonly PropConstructor[] | undefined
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
  /** Some prop has a default or Boolean casting: setup needs a resolved props object. */
  resolves: boolean
}

const isDeclaration = (v: unknown): v is PropOptions =>
  v !== null && typeof v === 'object' && !Array.isArray(v)

function toTypes(type: PropTypeOption | undefined): readonly PropConstructor[] | undefined {
  if (type === undefined || type === null) return undefined
  return Array.isArray(type) ? (type as readonly PropConstructor[]) : [type as PropConstructor]
}

export function normalizeProps(option: PropsOption): NormalizedProps {
  if (Array.isArray(option)) {
    return { names: [...(option as readonly string[])], props: new Map(), resolves: false }
  }
  const props = new Map<string, NormalizedProp>()
  let resolves = false
  for (const [name, raw] of Object.entries(option as Record<string, PropTypeOption | PropOptions>)) {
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
    if (hasDefault || prop.boolean) resolves = true
    props.set(name, prop)
  }

  return { names: [...props.keys()], props, resolves }
}

/**
 * Vue's order: an `undefined` value (absent or passed) takes the default;
 * then a Boolean prop that is ABSENT with no default is `false`, and `''` or
 * its own hyphenated name is `true`. A passed `undefined` with no default
 * stays `undefined`.
 */
function resolveValue(
  prop: NormalizedProp,
  present: boolean,
  value: unknown,
  factory: () => unknown,
): unknown {
  if (value === undefined && prop.hasDefault) value = factory()
  if (prop.boolean) {
    if (!present && !prop.hasDefault) return false
    if (prop.emptyIsTrue && (value === '' || value === prop.hyphenated)) return true
  }

  return value
}

/**
 * The props object `setup` receives. Each prop with a default or Boolean
 * casting is a getter over the raw prop, so a value the parent passes later
 * (a reactive prop) still comes through. A default factory runs once per
 * component INSTANCE, on first use: its result is kept in `defaults`, which
 * the caller keeps for the instance's lifetime (a hook slot), so a re-render
 * gets the same object back. Every other key, symbols included, reads
 * through to the raw props.
 */
export function resolveProps(
  raw: Record<PropertyKey, unknown>,
  normalized: NormalizedProps,
  defaults: Map<string, unknown>,
): Record<string, unknown> {
  const out = Object.create(Object.getPrototypeOf(raw) as object | null) as Record<PropertyKey, unknown>
  for (const key of Reflect.ownKeys(raw)) {
    if (typeof key === 'string' && normalized.props.has(key)) continue
    const own = Object.getOwnPropertyDescriptor(raw, key)
    Object.defineProperty(out, key, {
      get: () => raw[key],
      enumerable: own?.enumerable ?? true,
      configurable: true,
    })
  }
  for (const [key, prop] of normalized.props) {
    if (!prop.hasDefault && !prop.boolean) {
      if (key in raw) {
        Object.defineProperty(out, key, { get: () => raw[key], enumerable: true, configurable: true })
      }
      continue
    }
    const factory = () => {
      if (!defaults.has(key)) {
        const d = prop.default
        const isFactory = typeof d === 'function' && !(prop.types?.length === 1 && prop.types[0] === Function)
        defaults.set(key, isFactory ? (d as (p: Record<string, unknown>) => unknown)(raw) : d)
      }

      return defaults.get(key)
    }
    Object.defineProperty(out, key, {
      get: () => resolveValue(prop, key in raw, raw[key], factory),
      enumerable: true,
      configurable: true,
    })
  }

  return out
}

function typeName(t: PropConstructor): string {
  return (t as { name?: string }).name || 'anonymous'
}

function matchesType(value: unknown, t: PropConstructor): boolean {
  switch (t as unknown) {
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

function valueTypeName(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'Array'
  const t = typeof value

  return t === 'object' ? ((value as object).constructor?.name ?? 'Object') : t[0]!.toUpperCase() + t.slice(1)
}

/**
 * Development-only checks, as Vue's: a missing required prop, a type
 * mismatch, a validator that returns false. Reads `props` (the resolved
 * object), so defaults count as present.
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
      if (prop.required) {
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
