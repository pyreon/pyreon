/**
 * DETERMINISTIC, constraint-satisfying sample values — the mock fixtures'
 * generator (audit C7).
 *
 * The faker plugin already chooses its generators constraints-first; the mock
 * emitter did not, so a `Pet` with `maxLength: 4`, `pattern: ^[A-Z]{3}$` and
 * `minimum: 18` got `"sample name"`, `"sample code"` and `1`, the generated
 * client REJECTED its own mock, and the Atlas `Default` scenario rendered
 * "Request failed.". This applies the same ordering — enum, then pattern, then
 * length / range, then the readable guess — with no randomness, because a
 * fixture that changes between runs turns every snapshot into a flake.
 */
import type { IrField, IrNumberType, IrStringType, IrType, StringFormat } from './ir'

/**
 * A string matching `pattern`, or `undefined` when the pattern uses syntax
 * this generator does not model (lookaround, backreferences). The result is
 * VERIFIED against the pattern before it is returned, so a wrong guess costs
 * the fixture its pattern, never a fixture that fails its own schema.
 */
export function sampleFromPattern(pattern: string): string | undefined {
  let out: string | undefined
  try {
    out = new PatternSampler(pattern).run()
  } catch {
    return undefined
  }
  if (out === undefined) return undefined
  try {
    return new RegExp(pattern).test(out) ? out : undefined
  } catch {
    return undefined
  }
}

class Unsupported extends Error {}

/** A tiny recursive-descent walker over the regex subset specs actually use. */
class PatternSampler {
  private i = 0
  constructor(private readonly src: string) {}

  run(): string {
    const out = this.alternation()
    if (this.i < this.src.length) throw new Unsupported()
    return out
  }

  private alternation(): string {
    const first = this.sequence()
    // The FIRST branch is taken; the rest are consumed for syntax only.
    while (this.src[this.i] === '|') {
      this.i++
      this.sequence()
    }
    return first
  }

  private sequence(): string {
    let out = ''
    while (this.i < this.src.length && this.src[this.i] !== '|' && this.src[this.i] !== ')') {
      const atom = this.atom()
      out += this.quantify(atom)
    }
    return out
  }

  private atom(): string {
    const c = this.src[this.i] as string
    this.i++
    switch (c) {
      case '^':
      case '$':
        return ''
      case '.':
        return 'a'
      case '(': {
        if (this.src[this.i] === '?') {
          if (this.src[this.i + 1] !== ':') throw new Unsupported()
          this.i += 2
        }
        const inner = this.alternation()
        if (this.src[this.i] !== ')') throw new Unsupported()
        this.i++
        return inner
      }
      case '[':
        return this.charClass()
      case '\\':
        return this.escape()
      default:
        if ('*+?{'.includes(c)) throw new Unsupported()
        return c
    }
  }

  private escape(): string {
    const c = this.src[this.i] as string | undefined
    this.i++
    switch (c) {
      case 'd':
        return '1'
      case 'w':
        return 'a'
      case 's':
        return ' '
      case 'D':
      case 'W':
      case 'S':
        return c === 'S' ? 'a' : '-'
      case undefined:
        throw new Unsupported()
      default:
        if (/[1-9bBkpPu]/.test(c)) throw new Unsupported()
        return c === 'n' ? '\n' : c === 't' ? '\t' : c
    }
  }

  private charClass(): string {
    const negated = this.src[this.i] === '^'
    if (negated) this.i++
    const members: [number, number][] = []
    let first = true
    while (this.i < this.src.length && (this.src[this.i] !== ']' || first)) {
      first = false
      let lo = this.src[this.i] as string
      this.i++
      if (lo === '\\') {
        const e = this.src[this.i] as string
        this.i++
        if (e === 'd') {
          members.push([48, 57])
          continue
        }
        if (e === 'w') {
          members.push([97, 122])
          continue
        }
        if (e === 's') {
          members.push([32, 32])
          continue
        }
        lo = e
      }
      if (this.src[this.i] === '-' && this.src[this.i + 1] !== ']' && this.i + 1 < this.src.length) {
        this.i++
        let hi = this.src[this.i] as string
        this.i++
        if (hi === '\\') {
          hi = this.src[this.i] as string
          this.i++
        }
        members.push([lo.charCodeAt(0), hi.charCodeAt(0)])
      } else {
        members.push([lo.charCodeAt(0), lo.charCodeAt(0)])
      }
    }
    if (this.src[this.i] !== ']') throw new Unsupported()
    this.i++
    if (!negated) {
      const m = members[0]
      if (!m) throw new Unsupported()
      return String.fromCharCode(m[0])
    }
    for (const candidate of 'aA0_-x') {
      const code = candidate.charCodeAt(0)
      if (!members.some(([lo, hi]) => code >= lo && code <= hi)) return candidate
    }
    throw new Unsupported()
  }

  private quantify(atom: string): string {
    const c = this.src[this.i]
    let min: number
    if (c === '*' || c === '?') {
      this.i++
      min = 0
    } else if (c === '+') {
      this.i++
      min = 1
    } else if (c === '{') {
      const m = /^\{(\d+)(,(\d*))?\}/.exec(this.src.slice(this.i))
      if (!m) return atom
      this.i += m[0].length
      min = Number(m[1])
    } else {
      return atom
    }
    // Lazy / possessive suffixes change nothing about a minimum.
    if (this.src[this.i] === '?') this.i++
    return atom.repeat(min)
  }
}

/**
 * Does `value` satisfy `type`, constraints included? Used to decide whether a
 * spec `example` may be used verbatim: OpenAI's spec carries 40 examples that
 * contradict their own schema, and each one produced a fixture the generated
 * client rejects.
 *
 * Walks the whole value: every step into an array or object consumes a part of
 * it, and a value is finite. The one step that consumes nothing is a reference,
 * so `open` holds the names followed since the last part; one that comes back
 * (`A = A | string`) says nothing about the value and does not accept it.
 */
export function conforms(value: unknown, type: IrType, resolveRef: (name: string) => IrType | undefined): boolean {
  return accepts(value, type, { resolveRef, answers: new WeakMap() }, [])
}

/** One check of one example, against the models of one document. */
interface Check {
  readonly resolveRef: (name: string) => IrType | undefined
  /**
   * What is known about a part of the example. Every member of a union asks
   * about the same parts, so without this the work multiplies at each level.
   */
  readonly answers: WeakMap<object, Map<IrType, boolean>>
}

function accepts(value: unknown, type: IrType, check: Check, open: readonly string[]): boolean {
  // Behind an open reference the answer holds for this path alone.
  if (open.length > 0 || value === null || typeof value !== 'object') return matches(value, type, check, open)
  let answers = check.answers.get(value)
  if (!answers) check.answers.set(value, (answers = new Map()))
  let answer = answers.get(type)
  if (answer === undefined) answers.set(type, (answer = matches(value, type, check, open)))

  return answer
}

function matches(value: unknown, type: IrType, check: Check, open: readonly string[]): boolean {
  switch (type.kind) {
    case 'nullable':
      return value === null || accepts(value, type.inner, check, open)
    case 'null':
      return value === null
    case 'enum':
      return type.values.some((v) => v === value)
    case 'string': {
      if (typeof value !== 'string') return false
      if (type.minLength !== undefined && value.length < type.minLength) return false
      if (type.maxLength !== undefined && value.length > type.maxLength) return false
      if (type.format && !hasFormat(value, type.format)) return false
      if (type.pattern) {
        try {
          if (!new RegExp(type.pattern).test(value)) return false
        } catch {
          return false
        }
      }
      return true
    }
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) return false
      if (type.integer && !Number.isInteger(value)) return false
      if (type.minimum !== undefined && value < type.minimum) return false
      if (type.maximum !== undefined && value > type.maximum) return false
      if (type.exclusiveMinimum !== undefined && value <= type.exclusiveMinimum) return false
      if (type.exclusiveMaximum !== undefined && value >= type.exclusiveMaximum) return false
      if (type.multipleOf !== undefined && Math.abs(value / type.multipleOf - Math.round(value / type.multipleOf)) > 1e-9) {
        return false
      }
      return true
    case 'bigint': {
      // A spec example is a JSON number; one past 2^53 - 1 was already
      // rounded when the spec was read, so only a safe one is exact.
      const v = typeof value === 'bigint' ? value : typeof value === 'number' && Number.isSafeInteger(value) ? BigInt(value) : undefined
      if (v === undefined) return false
      const big = (n: number | undefined): bigint | undefined => (n === undefined ? undefined : BigInt(n))
      const [min, max, gt, lt, step] = [big(type.minimum), big(type.maximum), big(type.exclusiveMinimum), big(type.exclusiveMaximum), big(type.multipleOf)]
      if (min !== undefined && v < min) return false
      if (max !== undefined && v > max) return false
      if (gt !== undefined && v <= gt) return false
      if (lt !== undefined && v >= lt) return false
      if (step !== undefined && step > 0n && v % step !== 0n) return false
      return true
    }
    case 'boolean':
      return typeof value === 'boolean'
    case 'unknown':
      return true
    case 'array':
      if (!Array.isArray(value)) return false
      if (type.minItems !== undefined && value.length < type.minItems) return false
      if (type.maxItems !== undefined && value.length > type.maxItems) return false
      if (type.uniqueItems && new Set(value.map(itemKey)).size !== value.length) return false
      return value.every((v) => accepts(v, type.items, check, []))
    case 'ref': {
      if (open.includes(type.name)) return false
      const target = check.resolveRef(type.name)
      return target ? accepts(value, target, check, [...open, type.name]) : true
    }
    case 'union':
      return type.options.some((o) => accepts(value, o, check, open))
    case 'object': {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
      const rec = value as Record<string, unknown>
      for (const f of type.fields) {
        const v = rec[f.name]
        if (v === undefined) {
          if (f.required) return false
          continue
        }
        if (!accepts(v, f.type, check, [])) return false
      }
      const { additional } = type
      return !additional || extraKeys(rec, type.fields).every((k) => accepts(rec[k], additional, check, []))
    }
  }
}

/**
 * Does `value` have `format`, for every validator a client can be generated
 * for? Narrower than each of them: an example turned down costs a derived value,
 * one let through wrongly is a fixture the client rejects. The formats that are
 * missing here (`date`, `date-time`, `binary`) are plain strings there too.
 */
function hasFormat(value: string, format: StringFormat): boolean {
  switch (format) {
    case 'email':
      return /^[\w+-]+(\.[\w+-]+)*@([A-Za-z0-9]+(-+[A-Za-z0-9]+)*\.)+[A-Za-z]{2,}$/.test(value)
    case 'uuid':
      return /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(value)
    case 'uri':
      return /^[a-z][a-z\d+.-]*:\S+$/i.test(value) && URL.canParse(value)
    default:
      return true
  }
}

/**
 * A spec example, as the GENERATED type holds it.
 *
 * The only difference today is `int64: 'bigint'`: an example is JSON, so an
 * int64 in it is a number, while the generated type is a `bigint`. Rebuilt
 * along the type (`conforms` has already accepted the value), converting a
 * number at a bigint position and leaving everything else as it was -- the
 * SAME object when nothing changes, so the default mode is untouched.
 */
export function asGeneratedValue(value: unknown, type: IrType, resolveRef: (name: string) => IrType | undefined): unknown {
  return converted(value, type, { resolveRef, answers: new WeakMap() }, [])
}

function converted(value: unknown, type: IrType, check: Check, open: readonly string[]): unknown {
  switch (type.kind) {
    case 'bigint':
      return typeof value === 'number' && Number.isSafeInteger(value) ? BigInt(value) : value
    case 'nullable':
      return value === null ? value : converted(value, type.inner, check, open)
    case 'ref': {
      const target = open.includes(type.name) ? undefined : check.resolveRef(type.name)
      return target ? converted(value, target, check, [...open, type.name]) : value
    }
    case 'union': {
      const option = type.options.find((o) => accepts(value, o, check, open))
      return option ? converted(value, option, check, open) : value
    }
    case 'array': {
      if (!Array.isArray(value)) return value
      const out = value.map((v) => converted(v, type.items, check, []))
      return out.every((v, i) => v === value[i]) ? value : out
    }
    case 'object': {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return value
      const rec = value as Record<string, unknown>
      let changed = false
      const out: Record<string, unknown> = { ...rec }
      const convert = (key: string, to: IrType): void => {
        const v = converted(rec[key], to, check, [])
        if (v === rec[key]) return
        out[key] = v
        changed = true
      }
      for (const f of type.fields) if (rec[f.name] !== undefined) convert(f.name, f.type)
      if (type.additional) for (const k of extraKeys(rec, type.fields)) convert(k, type.additional)
      return changed ? out : value
    }
    default:
      return value
  }
}

/** The keys of `value` no declared field names. */
function extraKeys(value: Record<string, unknown>, fields: readonly IrField[]): string[] {
  const declared = new Set(fields.map((f) => f.name))
  return Object.keys(value).filter((k) => !declared.has(k))
}

/** An array item as text, the way the generated `uniqueItems` check compares it. */
export function itemKey(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) => (typeof v === 'bigint' ? `${v}n` : v)) ?? 'undefined'
}

/** A deterministic string honouring pattern and length, in that order. */
export function sampleString(type: IrStringType, field: IrField | undefined, index: number): string {
  if (type.pattern) {
    const fromPattern = sampleFromPattern(type.pattern)
    if (fromPattern !== undefined) return fromPattern
  }
  let base: string
  switch (type.format) {
    case 'email':
      return 'user@example.com'
    case 'uri':
      return 'https://example.com'
    case 'uuid':
      return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`
    case 'date':
      return '2026-01-01'
    case 'date-time':
      return '2026-01-01T00:00:00Z'
    default:
      base = field ? `sample ${field.name}${index > 0 ? ` ${index}` : ''}` : 'sample'
  }
  if (type.maxLength !== undefined && base.length > type.maxLength) base = base.slice(0, Math.max(type.maxLength, 0))
  if (type.minLength !== undefined && base.length < type.minLength) base = base.padEnd(type.minLength, 'x')
  return base
}

/** A sample number inside the spec's bounds, distinct per index. */
export function sampleNumber(type: IrNumberType, index: number): number {
  const step = type.multipleOf ?? (type.integer ? 1 : 0.5)
  const lo = type.minimum ?? (type.exclusiveMinimum !== undefined ? type.exclusiveMinimum + step : undefined)
  const hi = type.maximum ?? (type.exclusiveMaximum !== undefined ? type.exclusiveMaximum - step : undefined)
  const base = lo !== undefined ? Math.ceil(lo / step) * step : type.integer ? 1 : 1.5
  const value = base + Math.max(0, index - 1) * step
  const picked =
    hi !== undefined && value > hi ? (lo !== undefined ? Math.ceil(lo / step) * step : Math.floor(hi / step) * step) : value
  return type.integer ? Math.round(picked) : roundToStep(picked, step)
}

/** `3 * 0.1` is `0.30000000000000004`; a fixture should read `0.3`. */
function roundToStep(value: number, step: number): number {
  const decimals = (String(step).split('.')[1] ?? '').length
  return Number(value.toFixed(Math.min(decimals + 2, 20)))
}
