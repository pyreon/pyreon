// A `record` field of a schema declaration — `<prefix>.record(<prefix>.string(), V)`, or the one-argument
// `<prefix>.record(V)` of `@pyreon/validate` (and zod 3) — read into the plugin's `record` field type. What an
// OpenAPI `additionalProperties` schema becomes (#4924). The field walker in `recognize.ts` hands in its own readers
// for the value, so a value is read exactly as an array element is.

import type { ModuleParseContext } from '@pyreon/native-compiler/plugin-api'
import type { ZodFieldConstraints, ZodFieldType, ZodSchemaDefnIR } from './ir'

// biome-ignore lint/suspicious/noExplicitAny: ESTree nodes are read structurally, as in the compiler.
type AnyNode = any

type RecordFieldType = Extract<ZodFieldType, { kind: 'record' }>

/** How the walker reads a record's value, and where an object value's aux schema goes. */
export interface RecordValueReaders {
  /** A literal `<prefix>.object({…})` value as an aux schema, else null. */
  objectValue: (arg: AnyNode) => ZodSchemaDefnIR | null
  /** A primitive value's base method and chained constraints, else null. */
  primitiveValue: (
    arg: AnyNode,
    label: string,
  ) => { method: string; constraints: ZodFieldConstraints; integer: boolean } | null
  auxSchemas: ZodSchemaDefnIR[]
}

/** `<prefix>.string()` with nothing chained: the only key schema a JSON object's keys can be lowered against. */
function isBareStringSchema(node: AnyNode | undefined, prefix: string): boolean {
  const callee = node?.type === 'CallExpression' ? (node.callee as AnyNode | undefined) : undefined

  return (
    callee?.type === 'MemberExpression' &&
    callee.object?.type === 'Identifier' &&
    (callee.object.name as string) === prefix &&
    callee.property?.type === 'Identifier' &&
    (callee.property.name as string) === 'string'
  )
}

/**
 * Read a `record` call. V is a primitive (its constraints kept, as for an array element) or a literal
 * `<prefix>.object({…})`, which becomes an aux schema. Anything else is reported BY FIELD and the field is dropped —
 * never lowered as something narrower.
 */
export function parseRecordField(
  call: AnyNode,
  fieldLabel: string,
  prefix: string,
  ctx: ModuleParseContext,
  readers: RecordValueReaders,
): RecordFieldType | null {
  const args = (call.arguments as AnyNode[] | undefined) ?? []
  const keyArg = args.length >= 2 ? args[0] : undefined
  const valueArg = args.length >= 2 ? args[1] : args[0]
  if (keyArg !== undefined && !isBareStringSchema(keyArg, prefix)) {
    ctx.report(
      `${fieldLabel} is a ${prefix}.record() whose key schema is not a bare ${prefix}.string() — a constrained or non-string key has no native lowering (JSON object keys are strings). Dropping field.`,
    )

    return null
  }
  const objectValue = valueArg ? readers.objectValue(valueArg) : null
  if (objectValue) {
    readers.auxSchemas.push(objectValue)

    return { kind: 'record', value: { kind: 'object', schemaName: objectValue.bindingName } }
  }
  const inner = valueArg ? readers.primitiveValue(valueArg, `${fieldLabel} (map value)`) : null
  const method = inner?.method
  if (!inner || (method !== 'string' && method !== 'number' && method !== 'boolean')) {
    ctx.report(
      `${fieldLabel} is a ${prefix}.record() with an unsupported value type${method ? ` (${prefix}.${method}())` : ''} — supported: ${prefix}.record(${prefix}.string(), ${prefix}.string/${prefix}.number/${prefix}.boolean/${prefix}.object(...)). Dropping field.`,
    )

    return null
  }

  return primitiveRecord(method, inner, fieldLabel, prefix, ctx)
}

function primitiveRecord(
  method: 'string' | 'number' | 'boolean',
  inner: { constraints: ZodFieldConstraints; integer: boolean },
  fieldLabel: string,
  prefix: string,
  ctx: ModuleParseContext,
): RecordFieldType {
  const recordType: RecordFieldType = { kind: 'record', value: method }
  if (Object.keys(inner.constraints).length > 0) {
    if (method === 'boolean') {
      ctx.report(`${fieldLabel}: constraints on a ${prefix}.boolean() map value are NOT enforced on iOS/Android.`)
    } else {
      recordType.valueConstraints = inner.constraints
    }
  }
  if (inner.integer && method === 'number') recordType.valueInteger = true

  return recordType
}
