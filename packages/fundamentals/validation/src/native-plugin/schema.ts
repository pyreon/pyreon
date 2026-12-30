// The schema item every schema-lowering plugin shares.
//
// `@pyreon/validation` (zod / valibot / arktype adapters) and `@pyreon/validate` (the `s` DSL) lower to the SAME
// native struct, so the model, its emitters, its name handling, the per-field validators a native form reads
// and the response-type evidence an endpoint reads live here, once. Each plugin registers `createSchemaItem()`
// under its OWN name: the compiler dispatches an item by `(plugin, type)`, so an app that declares only one of
// the two packages loads a plugin that is self-sufficient, and an app that declares both never collides.

import type {
  ExtItemSpec,
  ExtModuleItem,
  ModuleItemEmitter,
  StructIR,
  StructRefinement,
  TypeIR,
} from '@pyreon/native-compiler/plugin-api'
import { swiftStr, kotlinStr } from '@pyreon/native-compiler/plugin-api'
import type { ZodFieldType, ZodSchemaDefnIR } from './ir'
import { emitKotlinSchemaTree } from './kotlin'
import { emitSwiftSchemaTree } from './swift'

/** The item `type` of a lowered schema. */
export const SCHEMA_ITEM_TYPE = 'schema'

/** The schema an item carries. */
export const schemaOf = (item: ExtModuleItem): ZodSchemaDefnIR => item.payload as unknown as ZodSchemaDefnIR

/** The item spec for a recognized schema (the payload IS the model, key order included — it is hashed). */
export function schemaItemSpec(zs: ZodSchemaDefnIR): ExtItemSpec {
  return { type: SCHEMA_ITEM_TYPE, name: zs.bindingName, payload: zs as unknown as ExtItemSpec['payload'] }
}

/** Every auxiliary schema of `defs`, at any depth. */
const auxOf = (defs: readonly ZodSchemaDefnIR[] | undefined): ZodSchemaDefnIR[] =>
  (defs ?? []).flatMap((a) => [a, ...auxOf(a.auxSchemas)])

/**
 * The emitters, hash lane and form validators of a `schema` item.
 *
 * `declaredBy` is what the compiler's "no declaration by that name" warning names as the way to declare a
 * schema a form can validate against (`zodSchema/valibotSchema/arktypeSchema`); only the plugin that owns
 * those names supplies it.
 */
export function createSchemaItem(options: { readonly declaredBy?: string } = {}): ModuleItemEmitter {
  return {
    legacyList: 'zodSchemas',
    fieldValidators: {
      ...(options.declaredBy !== undefined ? { declaredBy: options.declaredBy } : {}),
      // A form Field is a text input, so only STRING fields are validated.
      fields: (item) => schemaOf(item).fields.filter((f) => f.type === 'string').map((f) => f.name),
      swift: (item, field, value) => `PyreonZodSchema_${item.name}.validateField(${swiftStr(field)}, ${value})`,
      kotlin: (item, field, value) => `PyreonZodSchema_${item.name}.validateField(${kotlinStr(field)}, ${value})`,
    },
    swift: (item) => emitSwiftSchemaTree(schemaOf(item)),
    kotlin: (item) => emitKotlinSchemaTree(schemaOf(item)),
    // `Pet.parse(x).value.owner.city` reads the emitted structs' fields: typed here as the emitters declare them.
    typing: { structs: (item) => schemaStructs(schemaOf(item)) },
  }
}

const structName = (schemaName: string): string => `PyreonZodSchema_${schemaName}`
const numberType = (integer: boolean | undefined): TypeIR => (integer === true ? { kind: 'number' } : { kind: 'number', float: true })

const scalarType = (t: 'string' | 'number' | 'boolean' | { kind: 'object'; schemaName: string }, integer: boolean | undefined): TypeIR =>
  t === 'string' ? { kind: 'string' } : t === 'boolean' ? { kind: 'boolean' } : t === 'number' ? numberType(integer) : { kind: 'typeRef', name: structName(t.schemaName), args: [] }

/** A schema field's native type: what `emitSwiftSchemaTree` / `emitKotlinSchemaTree` declare it as. */
function schemaFieldType(f: ZodSchemaDefnIR['fields'][number]): TypeIR {
  const t = f.type
  const base: TypeIR =
    typeof t === 'string' || t.kind === 'object'
      ? scalarType(t, f.integer)
      : t.kind === 'array'
        ? { kind: 'array', element: scalarType(t.element, t.elementInteger) }
        : { kind: 'map', key: { kind: 'string' }, value: t.valueNullable === true ? { kind: 'union', branches: [scalarType(t.value, t.valueInteger), { kind: 'null' }] } : scalarType(t.value, t.valueInteger) }

  return f.optional === true ? { kind: 'union', branches: [base, { kind: 'null' }] } : base
}

/** The structs a schema declares natively (its own and its nested ones), with their field types. */
function schemaStructs(zs: ZodSchemaDefnIR): { name: string; fields: { name: string; type: TypeIR }[] }[] {
  return [zs, ...auxOf(zs.auxSchemas)].map((s) => ({ name: structName(s.bindingName), fields: s.fields.map((f) => ({ name: f.name, type: schemaFieldType(f) })) }))
}

/**
 * Type a DECODE struct's `number` fields Double when the endpoint's response schema says the wire value may be
 * fractional.
 *
 * A TS `number` carries no int/float distinction, so PMTC defaults it to Int. For a model that is DECODED from a
 * response, that default is wrong whenever the value can be fractional: `JSONDecoder` / kotlinx reject `1.5` for
 * an `Int`, so the native app fails to decode a payload the web parses. The endpoint's `response` schema is where
 * the distinction lives — `s.number()` accepts a fraction, `s.number().int()` does not — so a decode site
 * (`useQuery<Book>(() => getBook.query())`, `useFetch<Book>(getBook())`) over
 * `api.endpoint('GET /books/:id', { response: book_schema })` refines `Book`'s matching fields from
 * `book_schema`'s. Nested objects and arrays of objects recurse through the schema's aux schemas.
 *
 * Strictly ADDITIVE: only `number` → `number & float`, only on a schema field without `.int()`. An `.int()`
 * field — and every struct with no schema evidence — keeps the Int default.
 *
 * `owner` is the plugin whose items are evidence: each loaded schema plugin refines from its own.
 */
export function createSchemaStructRefinement(owner: string): StructRefinement {
  return ({ structs, items, decodes }) => {
    if (structs.length === 0 || decodes.length === 0) return
    const structByName = new Map(structs.map((st) => [st.name, st]))
    const schemaByName = new Map<string, ZodSchemaDefnIR>()
    const index = (sc: ZodSchemaDefnIR): void => {
      schemaByName.set(sc.bindingName, sc)
      for (const aux of sc.auxSchemas ?? []) index(aux)
    }
    for (const item of items) if (item.plugin === owner && item.type === SCHEMA_ITEM_TYPE) index(schemaOf(item))
    const seen = new Set<string>()

    const floatNumber = (t: TypeIR): TypeIR => {
      if (t.kind === 'number') return t.float === true ? t : { kind: 'number', float: true }
      if (t.kind === 'union') return { ...t, branches: t.branches.map(floatNumber) }
      return t
    }
    const floatElement = (t: TypeIR): TypeIR => {
      if (t.kind === 'array') return { ...t, element: floatNumber(t.element) }
      if (t.kind === 'union') return { ...t, branches: t.branches.map(floatElement) }
      return t
    }
    const floatValue = (t: TypeIR): TypeIR => {
      if (t.kind === 'map') return { ...t, value: floatNumber(t.value) }
      if (t.kind === 'union') return { ...t, branches: t.branches.map(floatValue) }
      return t
    }
    const structOf = (t: TypeIR): StructIR | undefined => {
      if (t.kind === 'typeRef') return structByName.get(t.name)
      if (t.kind === 'array') return structOf(t.element)
      if (t.kind === 'map') return structOf(t.value)
      if (t.kind === 'union') {
        for (const b of t.branches) {
          const found = structOf(b)
          if (found) return found
        }
      }

      return undefined
    }
    const refine = (struct: StructIR, schema: ZodSchemaDefnIR): void => {
      const key = `${struct.name}<-${schema.bindingName}`
      if (seen.has(key)) return
      seen.add(key)
      for (const sf of schema.fields) {
        const field = struct.fields.find((f) => f.name === sf.name)
        if (!field) continue
        const t = sf.type
        if (t === 'number') {
          if (sf.integer !== true) field.type = floatNumber(field.type)
        } else if (typeof t === 'object' && t.kind === 'array') {
          if (t.element === 'number') {
            if (t.elementInteger !== true) field.type = floatElement(field.type)
          } else if (typeof t.element === 'object') {
            const nested = structOf(field.type)
            const nestedSchema = schemaByName.get(t.element.schemaName)
            if (nested && nestedSchema) refine(nested, nestedSchema)
          }
        } else if (typeof t === 'object' && t.kind === 'record') {
          refineRecord(field, t)
        } else if (typeof t === 'object' && t.kind === 'object') {
          const nested = structOf(field.type)
          const nestedSchema = schemaByName.get(t.schemaName)
          if (nested && nestedSchema) refine(nested, nestedSchema)
        }
      }
    }

    // A map's number values are Double unless `.int()`; an object value refines its own struct.
    function refineRecord(field: StructIR['fields'][number], t: Extract<ZodFieldType, { kind: 'record' }>): void {
      if (t.value === 'number') {
        if (t.valueInteger !== true) field.type = floatValue(field.type)
        return
      }
      if (typeof t.value !== 'object') return
      const nested = structOf(field.type)
      const nestedSchema = schemaByName.get(t.value.schemaName)
      if (nested && nestedSchema) refine(nested, nestedSchema)
    }

    for (const decode of decodes) {
      const ref = decode.response
      if (!ref) continue
      const schema = schemaByName.get(ref.binding)
      const struct = structOf(decode.type)
      if (schema && struct) refine(struct, schema)
    }
  }
}
