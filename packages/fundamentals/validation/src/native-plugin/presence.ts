// What a schema field accepts in place of a value: the presence modifiers (`.optional()`, `.nullable()`, `.nullish()`,
// `.default()`, `.catch()`) evaluated the way the web wraps them, and the literal a `.default()` lowers to.

import { unwrapTypeLayers, type ModuleParseContext } from '@pyreon/native-compiler/plugin-api'
import type { SchemaDefault, ZodSchemaDefnIR } from './ir'

// biome-ignore lint/suspicious/noExplicitAny: ESTree nodes are read structurally, as in the compiler.
type AnyNode = any

/** A numeric literal argument, folding a unary minus (`.min(-1)` is a `UnaryExpression`, not a `Literal`). */
export function numericLiteral(node: AnyNode | undefined): number | undefined {
  const n = node ? (unwrapTypeLayers(node) as AnyNode) : undefined
  if (n?.type === 'Literal' && typeof n.value === 'number') return n.value
  if (n?.type === 'UnaryExpression' && n.operator === '-') {
    const inner = numericLiteral(n.argument as AnyNode | undefined)
    return inner === undefined ? undefined : -inner
  }

  return undefined
}

/** A modifier that decides what a field accepts in place of a value, with its argument (`.default(d)`'s `d`). */
export interface PresenceModifier {
  readonly name: 'optional' | 'nullable' | 'nullish' | 'default' | 'catch'
  readonly arg: AnyNode | undefined
}

export const PRESENCE_MODIFIERS: ReadonlySet<string> = new Set(['optional', 'nullable', 'nullish', 'default', 'catch'])

/**
 * A `.default()` / `.catch()` argument as a literal the target writes for an absent key, or undefined when it is not
 * one: a string, number or boolean of the field's own type (an `.int()` field's a whole number), or the empty array /
 * record for an array / record field.
 */
function schemaDefault(arg: AnyNode | undefined, entry: ZodSchemaDefnIR['fields'][number], integer: boolean): SchemaDefault | undefined {
  const node = arg ? (unwrapTypeLayers(arg) as AnyNode) : undefined
  if (!node) return undefined
  const t = entry.type
  if (typeof t !== 'string') {
    if (t.kind === 'array' && node.type === 'ArrayExpression' && (node.elements as unknown[]).length === 0) return { empty: true }
    if (t.kind === 'record' && node.type === 'ObjectExpression' && (node.properties as unknown[]).length === 0) return { empty: true }
    return undefined
  }
  if (t === 'number') {
    const n = numericLiteral(node)
    // An `.int()` field is an Int / Long natively: a whole number past 2^53 has no exact literal there (`String(1e21)` is
    // `1e+21`, which neither target compiles as an integer), so it is not lowered.
    if (n === undefined || !Number.isFinite(n) || (integer && !Number.isSafeInteger(n))) return undefined
    return { value: n }
  }
  if (node.type === 'Literal' && typeof node.value === (t === 'string' ? 'string' : 'boolean')) return { value: node.value as string | boolean }

  return undefined
}

/**
 * Record what a field accepts in place of a value, from its presence modifiers in chain order (outermost first, as the
 * walker meets them). They are evaluated innermost first, the way the web wraps them, and each one's rule is zod's:
 *
 * - `.nullable()` / `.nullish()`: a `null` parses to nil.
 * - `.optional()` / `.nullish()`: an absent key parses to nil, unless a `.default()` inside already gives it a value
 *   (`.default(d).optional()` still yields `d`; over a `.catch(d)` the absent key is nil).
 * - `.default(d)`: an absent key parses to `d`, wherever it sits (`.nullable().default(d)` and `.default(d).nullable()`
 *   both accept `null` too; `.optional().default(d)` still rejects it). The outermost default wins.
 * - `.catch(d)`: an absent key the inside rejects parses to `d`. On the web `d` also replaces a `null`, a wrong-typed and
 *   an invalid value; natively only the absent key is lowered, and a warning says so.
 *
 * `optional` makes the field `T?` natively; `nulls` (only when a null is accepted) says whether an absent key is
 * accepted too; `absentValue` is what an absent key becomes (see the IR). An `.optional()`-only field keeps the shape
 * it always had, so its schema's payload, and the struct names hashed from it, do not change. A default whose value
 * the target cannot write (`.default()` or `.catch()`) leaves the absent key nil (the field `T?`), named in a warning.
 */
export function applyPresence(
  entry: ZodSchemaDefnIR['fields'][number],
  modifiers: readonly PresenceModifier[],
  label: string,
  ctx: ModuleParseContext,
  integer = false,
): void {
  const { absent, acceptsNull } = evaluatePresence(entry, modifiers, integer)
  if (modifiers.some((m) => m.name === 'catch')) {
    ctx.report(
      `${label}: \`.catch()\` is lowered to native for an ABSENT key only — on the web its fallback also replaces a \`null\`, a value of the wrong type and a value that fails a check, which fail \`parse\` on iOS/Android instead. Validate (or default) the value before parsing where that matters.`,
    )
  }
  if (typeof absent !== 'string' && absent.value === undefined) {
    ctx.report(
      `${label}: the \`.${absent.from}()\` value is not a literal iOS/Android can write (a string, number or boolean of the field's type, a whole number within ±(2^53 − 1) for an \`.int()\` field, \`[]\` or \`{}\`), so an absent key parses to nil there where the web applies the ${absent.from === 'default' ? 'default' : 'fallback'}. Write it inline as such a literal, or apply it after parsing.`,
    )
  }
  recordPresence(entry, typeof absent !== 'string' && absent.value === undefined ? 'nil' : absent, acceptsNull)
}

type Absent = 'fail' | 'nil' | { from: 'default' | 'catch'; value: SchemaDefault | undefined }

/** What an absent key and a `null` parse to, from the presence modifiers evaluated innermost first (see above). */
function evaluatePresence(
  entry: ZodSchemaDefnIR['fields'][number],
  modifiers: readonly PresenceModifier[],
  integer: boolean,
): { absent: Absent; acceptsNull: boolean } {
  let absent: Absent = 'fail'
  let acceptsNull = false
  for (const m of [...modifiers].reverse()) {
    if (m.name === 'nullable' || m.name === 'nullish') acceptsNull = true
    if (m.name === 'optional' || m.name === 'nullish') {
      if (typeof absent === 'string' || absent.from !== 'default') absent = 'nil'
    } else if (m.name === 'default') {
      absent = { from: 'default', value: schemaDefault(m.arg, entry, integer) }
    } else if (m.name === 'catch' && absent === 'fail') {
      absent = { from: 'catch', value: schemaDefault(m.arg, entry, integer) }
    }
  }

  return { absent, acceptsNull }
}

/** The IR for an evaluated presence (a default the target cannot write arrives as `'nil'`). */
function recordPresence(entry: ZodSchemaDefnIR['fields'][number], absent: Absent, acceptsNull: boolean): void {
  if (typeof absent !== 'string') {
    entry.absentValue = absent.value!
    if (acceptsNull) {
      entry.optional = true
      entry.nulls = 'nullable'
    }

    return
  }
  if (absent === 'fail' && !acceptsNull) return
  entry.optional = true
  if (acceptsNull) entry.nulls = absent === 'nil' ? 'nullish' : 'nullable'
}

/**
 * The dotted paths of a schema's fields (a nested object's as `box.f`, a record's values as `byId.*` and their fields
 * as `byId.*.f`; a list's elements add no segment): every field (`fields`), and those whose ABSENT key (for a record
 * value, `undefined`) and `null` parse differently
 * (`nilSensitive`): `.optional()` (absent → nil, `null` fails), `.nullable()` (the reverse), any `.default()` /
 * `.catch()` (absent → the default). A required field (both fail) and `.nullish()` / `.nullable().optional()` without a
 * default (both nil) are not sensitive. Only there can a nil whose TypeScript type is both optional and nullable —
 * which natively cannot say which it was — change the verdict, so only there is it warned at a parse site; a value of
 * unknown type is warned at any field. (A `.catch(d)` field is sensitive: the IR does not keep a `.catch()` apart from
 * a `.default()`, and the field already carries its own `.catch()` warning.)
 */
/** The nested object schema a field's type names: an object field's, an array's element's, a record's value's. */
function nestedSchemaName(t: ZodSchemaDefnIR['fields'][number]['type']): string | undefined {
  if (typeof t === 'string') return undefined
  if (t.kind === 'object') return t.schemaName
  if (t.kind === 'array') return typeof t.element === 'string' ? undefined : t.element.schemaName

  return typeof t.value === 'string' ? undefined : t.value.schemaName
}

export interface SchemaPaths {
  readonly fields: string[]
  readonly nilSensitive: string[]
}

export function schemaPaths(schema: ZodSchemaDefnIR): SchemaPaths {
  const aux = new Map<string, ZodSchemaDefnIR>()
  const collect = (defs: readonly ZodSchemaDefnIR[] | undefined): void => {
    for (const d of defs ?? []) {
      aux.set(d.bindingName, d)
      collect(d.auxSchemas)
    }
  }
  collect(schema.auxSchemas)
  const out: SchemaPaths = { fields: [], nilSensitive: [] }
  const walk = (s: ZodSchemaDefnIR, path: string, depth: number): void => {
    if (depth > 8) return
    for (const f of s.fields) {
      const at = path ? `${path}.${f.name}` : f.name
      const absent = f.absentValue !== undefined ? 'default' : f.optional !== true || f.nulls === 'nullable' ? 'fail' : 'nil'
      const nul = f.nulls !== undefined ? 'nil' : 'fail'
      out.fields.push(at)
      if (absent !== nul) out.nilSensitive.push(at)
      const t = f.type
      // A record's values are read by the record: `undefined` fails whatever the value schema, `null` parses to nil
      // when the values are `.nullable()`, so there the two differ.
      if (typeof t !== 'string' && t.kind === 'record') {
        out.fields.push(`${at}.*`)
        if (t.valueNullable === true) out.nilSensitive.push(`${at}.*`)
      }
      const inner = nestedSchemaName(t)
      const nested = inner === undefined ? undefined : aux.get(inner)
      if (nested) walk(nested, typeof t !== 'string' && t.kind === 'record' ? `${at}.*` : at, depth + 1)
    }
  }
  walk(schema, '', 0)

  return out
}

/**
 * Run a schema walker for what it RETURNS only: its warnings are dropped (the declaration's own recognition reports
 * them) and the per-file state it writes (the synthesized names it takes) lands in a private store, so the real
 * recognition names nothing differently. A parse site uses it to read the schema of a binding it validates against.
 */
export function quietly<T>(ctx: ModuleParseContext, run: (ctx: ModuleParseContext) => T): T {
  const own = new Map<string, unknown>()
  const muted = new Proxy(ctx, {
    get(target, key, receiver) {
      if (key === 'report') return () => {}
      if (key === 'fileState') {
        return <S>(k: string, init: () => S): S => {
          if (!own.has(k)) own.set(k, init())
          return own.get(k) as S
        }
      }
      const v = Reflect.get(target, key, receiver) as unknown

      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v
    },
  })

  return run(muted)
}
