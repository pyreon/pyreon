// The Kotlin spelling of a lowered schema: a data class (a sealed class for a discriminated union) with
// `parse` / `safeParse`, per-field constraint checks, and the `validateField` a native form delegates to.
// Plugin-owned: the compiler core only calls `emitKotlinSchemaItem` through the item emitter.

import { KOTLIN_INT, kotlinStr } from '@pyreon/native-compiler/plugin-api'
import type { EmailRule, SchemaDefault, ZodFieldConstraints, ZodFieldType, ZodSchemaDefnIR } from './ir'
import { EMAIL_RFC5322_MAX_LENGTH, emailPattern } from './email-rule'
import { HTTP_URL_PATTERN, URI_PATTERN } from './url-rule'
import { fieldNames, type FieldNames } from './synth-names'

/**
 * Gap 4 follow-up — `@pyreon/validation` Zod-schema v1 emit (Kotlin).
 * Mirror of emitSwiftZodSchema. Produces a data class + module-scope
 * const, plus the runtime parse / safeParse / constraint-check methods.
 *
 *   data class PyreonZodSchema_userSchema(
 *       var name: String = "",
 *       var age: Int = 0,
 *       var active: Boolean = false,
 *   )
 *   val userSchema = PyreonZodSchema_userSchema()
 */
/** Twin of `swiftFieldType`: a scalar `number()` is a `Double` unless `.int()`. */
function kotlinFieldType(t: ZodFieldType, integer = true): string {
  if (typeof t === 'string') {
    if (t === 'number') return integer ? KOTLIN_INT : 'Double'
    return t === 'string' ? 'String' : 'Boolean'
  }
  if (t.kind === 'object') {
    // Gap 4 v3.2 — nested object reference. Emit the synthesized data class name.
    return `PyreonZodSchema_${t.schemaName}`
  }
  if (t.kind === 'record') return `Map<String, ${kotlinRecordValueType(t)}${t.valueNullable === true ? '?' : ''}>`
  // v2.2 array — element may now be a nested object (v3.2).
  let elem: string
  if (typeof t.element === 'string') {
    elem =
      t.element === 'string' ? 'String' : t.element === 'number' ? KOTLIN_INT : 'Boolean'
  } else {
    elem = `PyreonZodSchema_${t.element.schemaName}`
  }

  return `List<${elem}>`
}

/** Twin of `swiftRecordValueType`: a `number()` value is a `Double` unless `.int()`. */
function kotlinRecordValueType(t: Extract<ZodFieldType, { kind: 'record' }>): string {
  if (typeof t.value !== 'string') return `PyreonZodSchema_${t.value.schemaName}`
  if (t.value === 'number') return t.valueInteger === true ? KOTLIN_INT : 'Double'

  return t.value === 'string' ? 'String' : 'Boolean'
}

/**
 * What the web accepts for one value (twin of `swiftRead`): any Number for a Double, any whole Number for an Int. A
 * list is checked ELEMENT BY ELEMENT and is null when any element is of the wrong type: `as? List<String>` checks
 * only that the value is a list (the JVM erases the element type, and kotlinc warns of an unchecked cast), so
 * `["a", 1]` passed as a `List<String>` and failed later, outside `parse`, with a `ClassCastException`.
 */
function kotlinRead(e: string, t: string): string {
  if (t === 'Double') return `(${e} as? Number)?.toDouble()`
  if (t === KOTLIN_INT) {
    return `((${e} as? Number)?.let { n -> if (n is Double || n is Float) n.toDouble().takeIf { it % 1.0 == 0.0 && Math.abs(it) < 9.2E18 }?.toLong() else n.toLong() })`
  }
  const element = /^List<(.+)>$/.exec(t)?.[1]
  if (element !== undefined) return kotlinListRead(e, (el) => kotlinRead(el, element))

  return `(${e} as? ${t})`
}

/** A list whose every element `read` accepts, else null — no unchecked cast (see `kotlinRead`). */
function kotlinListRead(e: string, read: (element: string) => string): string {
  return `((${e} as? List<*>)?.let list@{ l -> l.map { el -> ${read('el')} ?: return@list null } })`
}

/**
 * A JSON object as the `Map<String, Any?>` a schema's `parse` reads, else null. The keys are checked, so the one cast
 * left is sound; it is suppressed where it is made rather than left as a kotlinc warning in every app build.
 */
function kotlinObjectRead(e: string): string {
  return `((${e} as? Map<*, *>)?.takeIf { m -> m.keys.all { it is String } }?.let { @Suppress("UNCHECKED_CAST") (it as Map<String, Any?>) })`
}

/** The part of a field the optional reads look at: whether it is `T?`, which JSON `null` it accepts, its default. */
type Presence = Pick<ZodSchemaDefnIR['fields'][number], 'optional' | 'nulls' | 'absentValue'>

/** Whether the field is read through `kotlinHasValue`: it may hold no value (`T?`), or an absent key has a default. */
const readsOptionally = (f: Presence): boolean => f.optional === true || f.absentValue !== undefined

/**
 * The condition under which an optional field holds a value (twin of `swiftOptionalOpen`, see `pyreonSchemaHasValue`):
 * its key is present and holds neither a typed value's nil nor, when the field accepts one, a JSON `null`. A `null`
 * the field does not accept meets the condition and fails the type check, as on the web.
 */
function kotlinHasValue(field: Presence, key: string): string {
  return `pyreonSchemaHasValue(input, ${kotlinStr(key)}, ${field.nulls !== undefined})`
}

/**
 * A `.nullable()`-only field still REQUIRES its key, unless a default covers an absent one: an absent key (or one
 * holding `undefined`, see `pyreonSchemaAbsent`) throws, as on the web (twin of the Swift check).
 */
function kotlinRequireKey(lines: string[], field: Presence, key: string, expected: string): void {
  if (field.nulls !== 'nullable' || field.absentValue !== undefined) return
  lines.push(
    `            if (pyreonSchemaAbsent(input, ${kotlinStr(key)})) throw PyreonSchemaError.Missing(${kotlinStr(key)}, ${kotlinStr(expected)}, nullable = true)`,
  )
}

/** A default as a Kotlin literal of the field's type (`kotlinType`, the field's Kotlin type). */
function kotlinDefault(d: SchemaDefault, t: ZodFieldType, kotlinType: string): string {
  if ('empty' in d) return typeof t !== 'string' && t.kind === 'record' ? 'emptyMap()' : 'emptyList()'
  if (typeof d.value === 'string') return kotlinStr(d.value)
  const text = String(d.value)

  return kotlinType === 'Double' && /^-?\d+$/.test(text) ? `${text}.0` : text
}

/**
 * What an optional field is when it holds no value (the `else` of `kotlinHasValue`): null, or its default when the
 * key is absent. A field that accepts a `null` keeps null for the `null`, and for a typed value's nil (read as the
 * `null`), so only an absent key (missing, or holding `undefined`) takes the default.
 */
function kotlinNoValue(field: Presence & { type: ZodFieldType }, key: string, kotlinType: string): string {
  if (field.absentValue === undefined) return 'null'
  const d = kotlinDefault(field.absentValue, field.type, kotlinType)
  return field.nulls !== undefined ? `if (pyreonSchemaAbsent(input, ${kotlinStr(key)})) ${d} else null` : d
}

/** The field's declared type: nullable when it may hold no value. */
const kotlinDeclared = (field: Presence, t: string): string => (field.optional === true ? `${t}?` : t)

/** The throw for a value that is present but of the wrong type. */
const kotlinWrongType = (key: string, expected: string): string =>
  `throw PyreonSchemaError.WrongType(${kotlinStr(key)}, ${kotlinStr(expected)})`

/** The throw for a required read that failed: `Missing` without a value, else `WrongType` (see `failedRead`). */
const kotlinFailedRead = (key: string, expected: string): string =>
  `throw PyreonSchemaError.failedRead(input, ${kotlinStr(key)}, ${kotlinStr(expected)})`

function kotlinFieldInitial(t: ZodFieldType, integer = true): string {
  if (typeof t === 'string') {
    return t === 'string' ? '""' : t === 'boolean' ? 'false' : integer ? '0' : '0.0'
  }
  if (t.kind === 'object') {
    // Initialize nested object with its own default constructor
    return `PyreonZodSchema_${t.schemaName}()`
  }
  if (t.kind === 'record') return 'emptyMap()'

  return 'emptyList()'
}

/** The string checks of `emitKotlinScalarConstraints`, on a non-null `targetName`. */
function emitKotlinStringChecks(
  lines: string[],
  targetName: string,
  c: ZodFieldConstraints,
  ind: string,
  fail: (rule: string) => string,
): void {
  if (c.min !== undefined) lines.push(`${ind}if (${targetName}.length < ${c.min}) ${fail(`min length ${c.min}`)}`)
  if (c.max !== undefined) lines.push(`${ind}if (${targetName}.length > ${c.max}) ${fail(`max length ${c.max}`)}`)
  if (c.email) lines.push(`${ind}${kotlinEmailCheck(c.email, targetName, fail('email'))}`)
  if (c.url) {
    // The AUTHORING library's rule (see `UrlRule`), not one rule for all.
    const rule = c.url
    if (rule.kind === 'scheme') {
      // zod: `URI(...)` PARSES; it does not validate. It accepts "not a
      // url", "x.com" and "/relative", all of which zod rejects. Requiring
      // a scheme reproduces zod's rule (an absolute URL) while still
      // accepting "mailto:a@b.co" and "ftp://x.com" as zod does.
      lines.push(
        `${ind}if ((try { java.net.URI(${targetName}).scheme } catch (_: Throwable) { null }) == null) ${fail('url')}`,
      )
    } else if (rule.kind === 'http') {
      // `@pyreon/validate`'s default: http(s) with a host, exactly.
      lines.push(`${ind}if (!Regex(${kotlinStr(HTTP_URL_PATTERN)}).containsMatchIn(${targetName})) ${fail('url')}`)
    } else {
      // `.url({ protocol })`: an absolute URI, then the scheme (the text
      // before the first colon) partially matched, as `RegExp.test()` is.
      const opts = rule.ignoreCase ? ', RegexOption.IGNORE_CASE' : ''
      lines.push(
        `${ind}if (!Regex(${kotlinStr(URI_PATTERN)}).containsMatchIn(${targetName}) || !Regex(${kotlinStr(rule.source)}${opts}).containsMatchIn(${targetName}.substringBefore(':'))) ${fail('url')}`,
      )
    }
  }
  if (c.regex) {
    // `containsMatchIn`, not `matches` — `RegExp.test()` is a PARTIAL
    // match on the web, and an anchored pattern still anchors.
    const opts = c.regex.ignoreCase ? ', RegexOption.IGNORE_CASE' : ''
    lines.push(`${ind}if (!Regex(${kotlinStr(c.regex.source)}${opts}).containsMatchIn(${targetName})) ${fail('regex')}`)
  }
  if (c.uuid) {
    lines.push(`${ind}try { java.util.UUID.fromString(${targetName}) } catch (_: Throwable) { ${fail('uuid')} }`)
  }
}

/**
 * Gap 4 v2.1 + v3 — emit Kotlin constraint-check guards for a scalar
 * value. Used at three call sites: required scalar field, optional
 * scalar field, and array-element loop body (with `ruleSuffix:
 * " (element)"` for clearer messages).
 *
 * An optional field's checks run only when it holds a value: they are
 * wrapped in ONE `if (x != null) { … }`, inside which the `val` is
 * smart-cast, so each check reads it as non-null. A `?.` or `!!` on it
 * there is a kotlinc warning ("unnecessary safe call", "unnecessary
 * non-null assertion") in every app build (#4951).
 */
function emitKotlinScalarConstraints(
  lines: string[],
  targetName: string,
  t: ZodFieldType,
  constraints: ZodFieldConstraints | undefined,
  fieldName: string,
  indent: number,
  nullableTarget: boolean,
  ruleSuffix = '',
): void {
  if (!constraints) return
  const isString = t === 'string'
  const isNumber = t === 'number'
  if (!isString && !isNumber) return
  if (nullableTarget) {
    const checks: string[] = []
    emitKotlinScalarConstraints(checks, targetName, t, constraints, fieldName, indent + 4, false, ruleSuffix)
    if (checks.length === 0) return
    const ind = ' '.repeat(indent)
    lines.push(`${ind}if (${targetName} != null) {`, ...checks, `${ind}}`)

    return
  }
  const ind = ' '.repeat(indent)
  const c = constraints
  const fail = (rule: string): string =>
    `throw PyreonSchemaError.ConstraintViolation(${kotlinStr(fieldName)}, "${rule}${ruleSuffix}")`
  if (isString) {
    emitKotlinStringChecks(lines, targetName, c, ind, fail)
  } else if (isNumber) {
    if (c.min !== undefined) lines.push(`${ind}if (${targetName} < ${c.min}) ${fail(`min ${c.min}`)}`)
    if (c.max !== undefined) lines.push(`${ind}if (${targetName} > ${c.max}) ${fail(`max ${c.max}`)}`)
  }
}

/**
 * Gap 4 v3 — emit a `for (elem in <field>Val) { ... }` loop applying
 * the array's `elementConstraints` to each element. For nullable
 * (optional) arrays, wrap in a null guard. No-op for scalars.
 */
function emitKotlinArrayElementConstraints(
  lines: string[],
  targetName: string,
  t: ZodFieldType,
  field: FieldNames,
  indent: number,
  nullableTarget: boolean,
): void {
  const fieldName = field.key
  if (typeof t === 'string') return
  if (t.kind !== 'array') return
  // v3.2 — object-element arrays don't have primitive elementConstraints;
  // their per-element validation flows through the nested schema's parse().
  if (typeof t.element !== 'string') return
  if (!t.elementConstraints) return
  if (Object.keys(t.elementConstraints).length === 0) return
  const ind = ' '.repeat(indent)
  const elementVar = `${field.local}Element`
  if (nullableTarget) {
    lines.push(`${ind}if (${targetName} != null) {`)
    lines.push(`${ind}    for (${elementVar} in ${targetName}) {`)
    emitKotlinScalarConstraints(
      lines,
      elementVar,
      t.element,
      t.elementConstraints,
      fieldName,
      indent + 8,
      /* nullableTarget */ false,
      ' (element)',
    )
    lines.push(`${ind}    }`)
    lines.push(`${ind}}`)
  } else {
    lines.push(`${ind}for (${elementVar} in ${targetName}) {`)
    emitKotlinScalarConstraints(
      lines,
      elementVar,
      t.element,
      t.elementConstraints,
      fieldName,
      indent + 4,
      /* nullableTarget */ false,
      ' (element)',
    )
    lines.push(`${ind}}`)
  }
}

/**
 * Gap 4 v3.3 — emit a discriminated union as a Kotlin sealed class
 * with one data-class variant per case. Each variant wraps its aux
 * data class.
 */
function emitKotlinDiscriminatedUnion(zs: ZodSchemaDefnIR): string {
  const d = zs.discriminator!
  const typeName = `PyreonZodSchema_${zs.bindingName}`
  const lines: string[] = []
  lines.push(`sealed class ${typeName} {`)
  for (const v of d.variants) {
    lines.push(
      `    data class ${v.caseName}(val variant: PyreonZodSchema_${v.schemaName}) : ${typeName}()`,
    )
  }
  lines.push(`    companion object {`)
  lines.push(`        @Throws(PyreonSchemaError::class)`)
  lines.push(`        fun parse(input: Map<String, Any?>): ${typeName} {`)
  lines.push(
    `            val discr = (input[${kotlinStr(d.field)}] as? String)`,
  )
  lines.push(
    `                ?: ${kotlinFailedRead(d.field, 'String')}`,
  )
  lines.push(`            return when (discr) {`)
  for (const v of d.variants) {
    lines.push(
      `                ${kotlinStr(v.literal)} -> ${v.caseName}(PyreonZodSchema_${v.schemaName}.parse(input))`,
    )
  }
  lines.push(
    `                else -> throw PyreonSchemaError.ConstraintViolation(${kotlinStr(d.field)}, "unknown discriminator value")`,
  )
  lines.push(`            }`)
  lines.push(`        }`)
  lines.push(``)
  lines.push(
    `        fun safeParse(input: Map<String, Any?>): kotlin.Result<${typeName}> {`,
  )
  lines.push(`            return try {`)
  lines.push(`                kotlin.Result.success(parse(input))`)
  lines.push(`            } catch (e: PyreonSchemaError) {`)
  lines.push(`                kotlin.Result.failure(e)`)
  lines.push(`            }`)
  lines.push(`        }`)
  lines.push(`    }`)
  lines.push(`}`)

  return lines.join('\n') + '\n'
}

/**
 * The Kotlin statement that throws when `target` fails the authoring library's
 * email rule (see `EmailRule`), not one rule for all.
 */
function kotlinEmailCheck(rule: EmailRule, target: string, fail: string): string {
  if (rule.kind === 'zod') {
    return `if (!Regex("^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\\\.[A-Za-z]{2,}$").matches(${target})) ${fail}`
  }
  // `@pyreon/validate`'s grammar at its precision, IDN domains included.
  const len = rule.precision === 'rfc5322' ? `${target}.length > ${EMAIL_RFC5322_MAX_LENGTH} || ` : ''

  return `if (${len}!Regex(${kotlinStr(emailPattern(rule.precision))}).containsMatchIn(${target})) ${fail}`
}

/**
 * `parse()` for a `record` field (twin of `emitSwiftRecordParse`): the input must be a map, every key a String and
 * every value read as the value type (a nested object through its own `parse()`), with the value constraints applied
 * per value. Insertion order is kept (`LinkedHashMap`). A missing optional field stays null.
 */
function emitKotlinRecordParse(
  lines: string[],
  field: FieldNames,
  t: Extract<ZodFieldType, { kind: 'record' }>,
  presence: Presence,
): void {
  const name = field.key
  const b = field.local
  const mapType = kotlinFieldType(t)
  const valueType = kotlinRecordValueType(t)
  const optional = readsOptionally(presence)
  if (optional) kotlinRequireKey(lines, presence, name, mapType)
  const head = optional
    ? `            val ${b}Val: ${kotlinDeclared(presence, mapType)} = if (${kotlinHasValue(presence, name)}) run {`
    : `            val ${b}Val: ${mapType} = run {`
  lines.push(head)
  lines.push(
    `                val ${b}Raw = (input[${kotlinStr(name)}] as? Map<*, *>) ?: ${optional ? kotlinWrongType(name, mapType) : kotlinFailedRead(name, mapType)}`,
  )
  const nullable = t.valueNullable === true
  lines.push(`                val ${b}Acc = LinkedHashMap<String, ${valueType}${nullable ? '?' : ''}>()`)
  lines.push(`                for ((${b}Key, ${b}Entry) in ${b}Raw) {`)
  if (nullable) {
    // A JSON `null` value is KEPT as null (twin of the Swift NSNull branch).
    lines.push(`                    if (pyreonSchemaIsNull(${b}Entry)) {`)
    lines.push(
      `                        ${b}Acc[(${b}Key as? String) ?: ${kotlinWrongType(name, 'String key')}] = null`,
    )
    lines.push(`                        continue`)
    lines.push(`                    }`)
  }
  if (typeof t.value !== 'string') {
    lines.push(
      `                    val ${b}Item = ${kotlinObjectRead(`${b}Entry`)} ?: ${kotlinWrongType(name, valueType)}`,
    )
    lines.push(
      `                    ${b}Acc[(${b}Key as? String) ?: ${kotlinWrongType(name, 'String key')}] = ${valueType}.parse(${b}Item)`,
    )
  } else {
    lines.push(
      `                    val ${b}Item = ${kotlinRead(`${b}Entry`, valueType)} ?: ${kotlinWrongType(name, valueType)}`,
    )
    emitKotlinScalarConstraints(lines, `${b}Item`, t.value, t.valueConstraints, name, 20, /* nullableTarget */ false, ' (value)')
    lines.push(
      `                    ${b}Acc[(${b}Key as? String) ?: ${kotlinWrongType(name, 'String key')}] = ${b}Item`,
    )
  }
  lines.push(`                }`)
  lines.push(`                ${b}Acc`)
  lines.push(optional ? `            } else ${kotlinNoValue({ ...presence, type: t }, name, mapType)}` : `            }`)
}

/** `parse()` for a nested object field (twin of `emitSwiftNestedObjectParse`). */
function emitKotlinNestedObjectParse(lines: string[], field: FieldNames, schemaName: string, presence: Presence): void {
  const name = field.key
  const nestedType = `PyreonZodSchema_${schemaName}`
  if (readsOptionally(presence)) {
    kotlinRequireKey(lines, presence, name, nestedType)
    lines.push(
      `            val ${field.local}Val: ${kotlinDeclared(presence, nestedType)} = if (${kotlinHasValue(presence, name)}) {`,
    )
    lines.push(
      `                val raw = ${kotlinObjectRead(`input[${kotlinStr(name)}]`)} ?: ${kotlinWrongType(name, nestedType)}`,
    )
    lines.push(`                ${nestedType}.parse(raw)`)
    lines.push(`            } else ${kotlinNoValue({ ...presence, type: { kind: 'object', schemaName } }, name, nestedType)}`)
  } else {
    lines.push(
      `            val ${field.local}Raw = ${kotlinObjectRead(`input[${kotlinStr(name)}]`)}`,
    )
    lines.push(`                ?: ${kotlinFailedRead(name, nestedType)}`)
    lines.push(
      `            val ${field.local}Val = ${nestedType}.parse(${field.local}Raw)`,
    )
  }
}

/**
 * A `data class` needs at least one constructor parameter; a schema with no fields (`z.object({})`, or one whose every
 * field was dropped) is a plain class with the same empty constructor.
 */
function kotlinClassKeyword(zs: ZodSchemaDefnIR): string {
  return zs.fields.length === 0 ? 'class' : 'data class'
}

/** The Kotlin `validateField` (see the comment inside). */
function emitKotlinValidateField(lines: string[], zs: ZodSchemaDefnIR): void {
  // Per-FIELD validation — the Kotlin mirror of the Swift `validateField`, so
  // `useForm({ schema })` can wire the schema into the form. PyreonForm takes
  // `Map<String, (String) -> String>` ("" = valid); without this the option was
  // dropped SILENTLY and `isValid` stayed true for input the web rejects.
  //
  // Reuses `emitKotlinScalarConstraints`, the same generator `parse()` uses, so
  // the two cannot disagree about what a constraint means. STRING fields only:
  // a form Field is a text input.
  //
  // Only a field with a check is a branch, and with none the function is `return ""` (the Swift twin's `catch` would
  // otherwise be unreachable, #4951; the two keep one shape).
  const _kStringFields = zs.fields.filter((f) => f.type === 'string')
  if (_kStringFields.length > 0) {
    lines.push(``)
    lines.push(`        /** "" when valid, else the violated rule — the PyreonForm validator shape. */`)
    lines.push(`        fun validateField(field: String, value: String): String {`)
    const branches: string[] = []
    for (const f of _kStringFields) {
      const guards: string[] = []
      emitKotlinScalarConstraints(guards, 'value', 'string', f.constraints, f.name, 24, false)
      if (guards.length === 0) continue
      branches.push(`                    ${kotlinStr(f.name)} -> {`, ...guards, `                    }`)
    }
    if (branches.length > 0) {
      lines.push(`            try {`)
      lines.push(`                when (field) {`)
      lines.push(...branches)
      lines.push(`                    else -> Unit`)
      lines.push(`                }`)
      lines.push(`            } catch (e: PyreonSchemaError.ConstraintViolation) {`)
      lines.push(`                return e.rule`)
      lines.push(`            } catch (e: PyreonSchemaError) {`)
      lines.push(`                return "invalid"`)
      lines.push(`            }`)
    }
    lines.push(`            return ""`)
    lines.push(`        }`)
  }
}

export function emitKotlinZodSchema(zs: ZodSchemaDefnIR): string {
  // Gap 4 v3.3 — discriminated union: sealed-class shape.
  if (zs.discriminator) return emitKotlinDiscriminatedUnion(zs)
  const lines: string[] = []
  lines.push(`${kotlinClassKeyword(zs)} PyreonZodSchema_${zs.bindingName}(`)
  // One spelling per key, unique in the class (`a` and `A` are not both the getter `getA`); the KEY is what is read.
  const names = fieldNames(zs.fields.map((f) => f.name))
  for (const [i, f] of zs.fields.entries()) {
    const n = names[i]!
    const t = kotlinFieldType(f.type, f.integer === true)
    if (f.optional) {
      lines.push(`    var ${n.kotlin}: ${t}? = null,`)
    } else {
      const initial = kotlinFieldInitial(f.type, f.integer === true)
      lines.push(`    var ${n.kotlin}: ${t} = ${initial},`)
    }
  }
  lines.push(`) {`)
  // Gap 4 v2 — runtime parse() / safeParse() companion methods.
  lines.push(`    companion object {`)
  lines.push(
    `        @Throws(PyreonSchemaError::class)`,
  )
  lines.push(
    `        fun parse(input: Map<String, Any?>): PyreonZodSchema_${zs.bindingName} {`,
  )
  for (const [i, f] of zs.fields.entries()) {
    const n = names[i]!
    const t = kotlinFieldType(f.type, f.integer === true)
    // What the web accepts (twin of `swiftRead`): a Double field reads any Number (a JSON-shaped input map holds a
    // whole number as a Long); an integer (`.int()`) field reads any whole Number, so `3.0` and a platform `Int` are
    // accepted and a fractional, non-finite or out-of-range value is still a wrong type.
    const read = (e: string): string => kotlinRead(e, t)
    if (typeof f.type !== 'string' && f.type.kind === 'record') {
      emitKotlinRecordParse(lines, n, f.type, f)
      continue
    }
    // Gap 4 v3.2 — nested object field: route via the nested schema's
    // own parse() method.
    if (typeof f.type !== 'string' && f.type.kind === 'object') {
      emitKotlinNestedObjectParse(lines, n, f.type.schemaName, f)
      continue
    }
    // Gap 4 v3.2 — array of objects field: route via per-element parse().
    if (
      typeof f.type !== 'string' &&
      f.type.kind === 'array' &&
      typeof f.type.element !== 'string' &&
      f.type.element.kind === 'object'
    ) {
      const nestedType = `PyreonZodSchema_${f.type.element.schemaName}`
      const arrayType = `List<${nestedType}>`
      const objects = (e: string): string => kotlinListRead(e, kotlinObjectRead)
      if (readsOptionally(f)) {
        kotlinRequireKey(lines, f, f.name, arrayType)
        lines.push(
          `            val ${n.local}Val: ${kotlinDeclared(f, arrayType)} = if (${kotlinHasValue(f, f.name)}) {`,
        )
        lines.push(
          `                val raw = ${objects(`input[${kotlinStr(f.name)}]`)} ?: ${kotlinWrongType(f.name, arrayType)}`,
        )
        lines.push(`                raw.map { ${nestedType}.parse(it) }`)
        lines.push(`            } else ${kotlinNoValue(f, f.name, arrayType)}`)
      } else {
        lines.push(
          `            val ${n.local}Raw = ${objects(`input[${kotlinStr(f.name)}]`)}`,
        )
        lines.push(`                ?: ${kotlinFailedRead(f.name, arrayType)}`)
        lines.push(
          `            val ${n.local}Val = ${n.local}Raw.map { ${nestedType}.parse(it) }`,
        )
      }
      continue
    }
    if (readsOptionally(f)) {
      // Optional field: no value (see `kotlinHasValue`) → null or the default, present-but-wrong-type → throw.
      // The checks run on the value READ, never on a default (the web does not check one: `.min(3).default('d')`
      // yields 'd'), so a field with a default is read into `<name>Read` first and takes the default after.
      kotlinRequireKey(lines, f, f.name, t)
      const withDefault = f.absentValue !== undefined
      const target = withDefault ? `${n.local}Read` : `${n.local}Val`
      lines.push(
        `            val ${target}: ${withDefault ? `${t}?` : kotlinDeclared(f, t)} = if (${kotlinHasValue(f, f.name)}) ${read(`input[${kotlinStr(f.name)}]`)} ?: ${kotlinWrongType(f.name, t)} else null`,
      )
      // Gap 4 v3 — constraints on optional fields apply ONLY when present;
      // the null branch above leaves the field null untouched.
      emitKotlinScalarConstraints(lines, target, f.type, f.constraints, f.name, 12, /* nullableTarget */ true)
      // Gap 4 v3 — element constraints for optional arrays apply per-element
      // when the array is present.
      emitKotlinArrayElementConstraints(lines, target, f.type, n, 12, /* nullableTarget */ true)
      if (withDefault) lines.push(`            val ${n.local}Val: ${kotlinDeclared(f, t)} = ${target} ?: ${kotlinNoValue(f, f.name, t)}`)
      continue
    }
    lines.push(
      `            val ${n.local}Val = ${read(`input[${kotlinStr(f.name)}]`)}`,
    )
    lines.push(`                ?: ${kotlinFailedRead(f.name, t)}`)
    // Gap 4 v2.1 — scalar constraints.
    emitKotlinScalarConstraints(
      lines,
      `${n.local}Val`,
      f.type,
      f.constraints,
      f.name,
      12,
      /* nullableTarget */ false,
    )
    // Gap 4 v3 — per-element constraints for required array fields.
    emitKotlinArrayElementConstraints(
      lines,
      `${n.local}Val`,
      f.type,
      n,
      12,
      /* nullableTarget */ false,
    )
  }
  const ctorArgs = names.map((n) => `${n.kotlin} = ${n.local}Val`).join(', ')
  lines.push(
    `            return PyreonZodSchema_${zs.bindingName}(${ctorArgs})`,
  )
  lines.push(`        }`)
  lines.push(``)
  lines.push(
    `        fun safeParse(input: Map<String, Any?>): kotlin.Result<PyreonZodSchema_${zs.bindingName}> {`,
  )
  lines.push(`            return try {`)
  lines.push(`                kotlin.Result.success(parse(input))`)
  lines.push(`            } catch (e: PyreonSchemaError) {`)
  lines.push(`                kotlin.Result.failure(e)`)
  lines.push(`            }`)
  lines.push(`        }`)
  emitKotlinValidateField(lines, zs)
  // Standalone-validation: the web-faithful `{ success, data }` result.
  // Kotlin's `Result` carries no `.success` Bool, so an inline-validated
  // schema also gets `safeParseResult` → `PyreonParseResult<T>`.
  if (zs.emitSafeParseResult) {
    lines.push(``)
    lines.push(
      `        fun safeParseResult(input: Map<String, Any?>): PyreonParseResult<PyreonZodSchema_${zs.bindingName}> {`,
    )
    lines.push(`            return try {`)
    lines.push(`                PyreonParseResult(true, parse(input))`)
    lines.push(`            } catch (e: PyreonSchemaError) {`)
    lines.push(`                PyreonParseResult(false, null)`)
    lines.push(`            }`)
    lines.push(`        }`)
  }
  lines.push(`    }`)
  lines.push(`}`)
  // An INLINE schema is referenced only through its static `safeParseResult`,
  // so it needs no module-scope instance binding.
  if (!zs.inline) {
    lines.push(``)
    lines.push(`val ${zs.bindingName} = PyreonZodSchema_${zs.bindingName}()`)
  }

  return lines.join('\n')
}

/**
 * A schema and its auxiliary schemas as separate declarations, auxiliaries FIRST so the type references read
 * top-down.
 */
export function emitKotlinSchemaTree(zs: ZodSchemaDefnIR): string[] {
  return [...(zs.auxSchemas ?? []).flatMap(emitKotlinSchemaTree), emitKotlinZodSchema(zs)]
}
