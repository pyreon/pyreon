// The Kotlin spelling of a lowered schema: a data class (a sealed class for a discriminated union) with
// `parse` / `safeParse`, per-field constraint checks, and the `validateField` a native form delegates to.
// Plugin-owned: the compiler core only calls `emitKotlinSchemaItem` through the item emitter.

import { KOTLIN_INT, kotlinStr } from '@pyreon/native-compiler/plugin-api'
import type { EmailRule, ZodFieldConstraints, ZodFieldType, ZodSchemaDefnIR } from './ir'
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

/** What the web accepts for one value (twin of `swiftRead`): any Number for a Double, any whole Number for an Int. */
function kotlinRead(e: string, t: string): string {
  if (t === 'Double') return `(${e} as? Number)?.toDouble()`
  if (t === KOTLIN_INT) {
    return `((${e} as? Number)?.let { n -> if (n is Double || n is Float) n.toDouble().takeIf { it % 1.0 == 0.0 && Math.abs(it) < 9.2E18 }?.toLong() else n.toLong() })`
  }

  return `(${e} as? ${t})`
}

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

/**
 * Gap 4 v2.1 + v3 — emit Kotlin constraint-check guards for a scalar
 * value. Used at three call sites: required scalar field, optional
 * scalar field (with nullable-receiver `?.` syntax), and array-element
 * loop body (with `ruleSuffix: " (element)"` for clearer messages).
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
  const ind = ' '.repeat(indent)
  const c = constraints
  // Nullable-receiver guards: `${target}?.length` returns Int? so we
  // compare with `??`-aware logic. For optional fields, "null target"
  // means "field absent" → constraint doesn't fire.
  const dot = nullableTarget ? '?.' : '.'
  const lenAccess = `${targetName}${dot}length`
  if (isString) {
    if (c.min !== undefined) {
      if (nullableTarget) {
        lines.push(
          `${ind}if (${targetName} != null && ${lenAccess}!! < ${c.min}) throw PyreonSchemaError.ConstraintViolation(${kotlinStr(fieldName)}, "min length ${c.min}${ruleSuffix}")`,
        )
      } else {
        lines.push(
          `${ind}if (${lenAccess} < ${c.min}) throw PyreonSchemaError.ConstraintViolation(${kotlinStr(fieldName)}, "min length ${c.min}${ruleSuffix}")`,
        )
      }
    }
    if (c.max !== undefined) {
      if (nullableTarget) {
        lines.push(
          `${ind}if (${targetName} != null && ${lenAccess}!! > ${c.max}) throw PyreonSchemaError.ConstraintViolation(${kotlinStr(fieldName)}, "max length ${c.max}${ruleSuffix}")`,
        )
      } else {
        lines.push(
          `${ind}if (${lenAccess} > ${c.max}) throw PyreonSchemaError.ConstraintViolation(${kotlinStr(fieldName)}, "max length ${c.max}${ruleSuffix}")`,
        )
      }
    }
    if (c.email) lines.push(`${ind}${kotlinEmailCheck(c.email, targetName, nullableTarget, fieldName, ruleSuffix)}`)
    if (c.url) {
      const guard = nullableTarget ? `if (${targetName} != null) ` : ''
      const v = `${targetName}${nullableTarget ? '!!' : ''}`
      const fail = `throw PyreonSchemaError.ConstraintViolation(${kotlinStr(fieldName)}, "url${ruleSuffix}")`
      // The AUTHORING library's rule (see `UrlRule`), not one rule for all.
      const rule = c.url
      if (rule.kind === 'scheme') {
        // zod: `URI(...)` PARSES; it does not validate. It accepts "not a
        // url", "x.com" and "/relative", all of which zod rejects. Requiring
        // a scheme reproduces zod's rule (an absolute URL) while still
        // accepting "mailto:a@b.co" and "ftp://x.com" as zod does.
        lines.push(
          `${ind}${guard}if ((try { java.net.URI(${v}).scheme } catch (_: Throwable) { null }) == null) ${fail}`,
        )
      } else if (rule.kind === 'http') {
        // `@pyreon/validate`'s default: http(s) with a host, exactly.
        lines.push(`${ind}${guard}if (!Regex(${kotlinStr(HTTP_URL_PATTERN)}).containsMatchIn(${v})) ${fail}`)
      } else {
        // `.url({ protocol })`: an absolute URI, then the scheme (the text
        // before the first colon) partially matched, as `RegExp.test()` is.
        const opts = rule.ignoreCase ? ', RegexOption.IGNORE_CASE' : ''
        lines.push(
          `${ind}${guard}if (!Regex(${kotlinStr(URI_PATTERN)}).containsMatchIn(${v}) || !Regex(${kotlinStr(rule.source)}${opts}).containsMatchIn(${v}.substringBefore(':'))) ${fail}`,
        )
      }
    }
    if (c.regex) {
      const guard = nullableTarget ? `if (${targetName} != null) ` : ''
      // `containsMatchIn`, not `matches` — `RegExp.test()` is a PARTIAL
      // match on the web, and an anchored pattern still anchors.
      const opts = c.regex.ignoreCase ? ', RegexOption.IGNORE_CASE' : ''
      const pattern = kotlinStr(c.regex.source)
      lines.push(
        `${ind}${guard}if (!Regex(${pattern}${opts}).containsMatchIn(${targetName}${nullableTarget ? '!!' : ''})) throw PyreonSchemaError.ConstraintViolation(${kotlinStr(fieldName)}, "regex${ruleSuffix}")`,
      )
    }
    if (c.uuid) {
      const guard = nullableTarget ? `if (${targetName} != null) ` : ''
      lines.push(
        `${ind}${guard}try { java.util.UUID.fromString(${targetName}${nullableTarget ? '!!' : ''}) } catch (_: Throwable) { throw PyreonSchemaError.ConstraintViolation(${kotlinStr(fieldName)}, "uuid${ruleSuffix}") }`,
      )
    }
  } else if (isNumber) {
    if (c.min !== undefined) {
      if (nullableTarget) {
        lines.push(
          `${ind}if (${targetName} != null && ${targetName}!! < ${c.min}) throw PyreonSchemaError.ConstraintViolation(${kotlinStr(fieldName)}, "min ${c.min}${ruleSuffix}")`,
        )
      } else {
        lines.push(
          `${ind}if (${targetName} < ${c.min}) throw PyreonSchemaError.ConstraintViolation(${kotlinStr(fieldName)}, "min ${c.min}${ruleSuffix}")`,
        )
      }
    }
    if (c.max !== undefined) {
      if (nullableTarget) {
        lines.push(
          `${ind}if (${targetName} != null && ${targetName}!! > ${c.max}) throw PyreonSchemaError.ConstraintViolation(${kotlinStr(fieldName)}, "max ${c.max}${ruleSuffix}")`,
        )
      } else {
        lines.push(
          `${ind}if (${targetName} > ${c.max}) throw PyreonSchemaError.ConstraintViolation(${kotlinStr(fieldName)}, "max ${c.max}${ruleSuffix}")`,
        )
      }
    }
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
  fieldName: string,
  indent: number,
  nullableTarget: boolean,
  local: string,
): void {
  if (typeof t === 'string') return
  if (t.kind !== 'array') return
  // v3.2 — object-element arrays don't have primitive elementConstraints;
  // their per-element validation flows through the nested schema's parse().
  if (typeof t.element !== 'string') return
  if (!t.elementConstraints) return
  if (Object.keys(t.elementConstraints).length === 0) return
  const ind = ' '.repeat(indent)
  const elementVar = `${local}Element`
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
    `                ?: throw PyreonSchemaError.MissingOrWrongType(${kotlinStr(d.field)}, "String")`,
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
function kotlinEmailCheck(
  rule: EmailRule,
  target: string,
  nullable: boolean,
  fieldName: string,
  ruleSuffix: string,
): string {
  const fail = `throw PyreonSchemaError.ConstraintViolation(${kotlinStr(fieldName)}, "email${ruleSuffix}")`
  if (rule.kind === 'zod') {
    const guard = nullable ? `${target} != null && ` : ''
    return `if (${guard}!Regex("^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\\\.[A-Za-z]{2,}$").matches(${target}${nullable ? '!!' : ''})) ${fail}`
  }
  // `@pyreon/validate`'s grammar at its precision, IDN domains included.
  const guard = nullable ? `if (${target} != null) ` : ''
  const v = `${target}${nullable ? '!!' : ''}`
  const len = rule.precision === 'rfc5322' ? `${v}.length > ${EMAIL_RFC5322_MAX_LENGTH} || ` : ''

  return `${guard}if (${len}!Regex(${kotlinStr(emailPattern(rule.precision))}).containsMatchIn(${v})) ${fail}`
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
  optional: boolean,
): void {
  const name = field.key
  const b = field.local
  const mapType = kotlinFieldType(t)
  const valueType = kotlinRecordValueType(t)
  const head = optional
    ? `            val ${b}Val: ${mapType}? = if (input.containsKey(${kotlinStr(name)})) run {`
    : `            val ${b}Val: ${mapType} = run {`
  lines.push(head)
  lines.push(
    `                val ${b}Raw = (input[${kotlinStr(name)}] as? Map<*, *>) ?: throw PyreonSchemaError.MissingOrWrongType(${kotlinStr(name)}, ${kotlinStr(mapType)})`,
  )
  const nullable = t.valueNullable === true
  lines.push(`                val ${b}Acc = LinkedHashMap<String, ${valueType}${nullable ? '?' : ''}>()`)
  lines.push(`                for ((${b}Key, ${b}Entry) in ${b}Raw) {`)
  if (nullable) {
    // A JSON `null` value is KEPT as null (twin of the Swift NSNull branch).
    lines.push(`                    if (${b}Entry == null) {`)
    lines.push(
      `                        ${b}Acc[(${b}Key as? String) ?: throw PyreonSchemaError.MissingOrWrongType(${kotlinStr(name)}, "String key")] = null`,
    )
    lines.push(`                        continue`)
    lines.push(`                    }`)
  }
  if (typeof t.value !== 'string') {
    lines.push(
      `                    val ${b}Item = (${b}Entry as? Map<String, Any?>) ?: throw PyreonSchemaError.MissingOrWrongType(${kotlinStr(name)}, ${kotlinStr(valueType)})`,
    )
    lines.push(
      `                    ${b}Acc[(${b}Key as? String) ?: throw PyreonSchemaError.MissingOrWrongType(${kotlinStr(name)}, "String key")] = ${valueType}.parse(${b}Item)`,
    )
  } else {
    lines.push(
      `                    val ${b}Item = ${kotlinRead(`${b}Entry`, valueType)} ?: throw PyreonSchemaError.MissingOrWrongType(${kotlinStr(name)}, ${kotlinStr(valueType)})`,
    )
    emitKotlinScalarConstraints(lines, `${b}Item`, t.value, t.valueConstraints, name, 20, /* nullableTarget */ false, ' (value)')
    lines.push(
      `                    ${b}Acc[(${b}Key as? String) ?: throw PyreonSchemaError.MissingOrWrongType(${kotlinStr(name)}, "String key")] = ${b}Item`,
    )
  }
  lines.push(`                }`)
  lines.push(`                ${b}Acc`)
  lines.push(optional ? `            } else null` : `            }`)
}

/** `parse()` for a nested object field (twin of `emitSwiftNestedObjectParse`). */
function emitKotlinNestedObjectParse(lines: string[], field: FieldNames, schemaName: string, optional: boolean): void {
  const name = field.key
  const nestedType = `PyreonZodSchema_${schemaName}`
  if (optional) {
    lines.push(
      `            val ${field.local}Val: ${nestedType}? = if (input.containsKey(${kotlinStr(name)})) {`,
    )
    lines.push(
      `                val raw = (input[${kotlinStr(name)}] as? Map<String, Any?>) ?: throw PyreonSchemaError.MissingOrWrongType(${kotlinStr(name)}, ${kotlinStr(nestedType)})`,
    )
    lines.push(`                ${nestedType}.parse(raw)`)
    lines.push(`            } else null`)
  } else {
    lines.push(
      `            val ${field.local}Raw = (input[${kotlinStr(name)}] as? Map<String, Any?>)`,
    )
    lines.push(
      `                ?: throw PyreonSchemaError.MissingOrWrongType(${kotlinStr(name)}, ${kotlinStr(nestedType)})`,
    )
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
      emitKotlinRecordParse(lines, n, f.type, f.optional === true)
      continue
    }
    // Gap 4 v3.2 — nested object field: route via the nested schema's
    // own parse() method.
    if (typeof f.type !== 'string' && f.type.kind === 'object') {
      emitKotlinNestedObjectParse(lines, n, f.type.schemaName, f.optional === true)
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
      if (f.optional) {
        lines.push(
          `            val ${n.local}Val: ${arrayType}? = if (input.containsKey(${kotlinStr(f.name)})) {`,
        )
        lines.push(
          `                val raw = (input[${kotlinStr(f.name)}] as? List<Map<String, Any?>>) ?: throw PyreonSchemaError.MissingOrWrongType(${kotlinStr(f.name)}, ${kotlinStr(arrayType)})`,
        )
        lines.push(`                raw.map { ${nestedType}.parse(it) }`)
        lines.push(`            } else null`)
      } else {
        lines.push(
          `            val ${n.local}Raw = (input[${kotlinStr(f.name)}] as? List<Map<String, Any?>>)`,
        )
        lines.push(
          `                ?: throw PyreonSchemaError.MissingOrWrongType(${kotlinStr(f.name)}, ${kotlinStr(arrayType)})`,
        )
        lines.push(
          `            val ${n.local}Val = ${n.local}Raw.map { ${nestedType}.parse(it) }`,
        )
      }
      continue
    }
    if (f.optional) {
      // Optional field: missing → null, present-but-wrong-type → throw
      lines.push(
        `            val ${n.local}Val: ${t}? = if (input.containsKey(${kotlinStr(f.name)})) ${read(`input[${kotlinStr(f.name)}]`)} ?: throw PyreonSchemaError.MissingOrWrongType(${kotlinStr(f.name)}, ${kotlinStr(t)}) else null`,
      )
      // Gap 4 v3 — constraints on optional fields apply ONLY when present;
      // the null branch above leaves the field null untouched.
      emitKotlinScalarConstraints(
        lines,
        `${n.local}Val`,
        f.type,
        f.constraints,
        f.name,
        12,
        /* nullableTarget */ true,
      )
      // Gap 4 v3 — element constraints for optional arrays apply per-element
      // when the array is present.
      emitKotlinArrayElementConstraints(
        lines,
        `${n.local}Val`,
        f.type,
        f.name,
        12,
        /* nullableTarget */ true,
        n.local,
      )
      continue
    }
    lines.push(
      `            val ${n.local}Val = ${read(`input[${kotlinStr(f.name)}]`)}`,
    )
    lines.push(
      `                ?: throw PyreonSchemaError.MissingOrWrongType(${kotlinStr(f.name)}, ${kotlinStr(t)})`,
    )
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
      f.name,
      12,
      /* nullableTarget */ false,
      n.local,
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
  // Per-FIELD validation — the Kotlin mirror of the Swift `validateField`, so
  // `useForm({ schema })` can wire the schema into the form. PyreonForm takes
  // `Map<String, (String) -> String>` ("" = valid); without this the option was
  // dropped SILENTLY and `isValid` stayed true for input the web rejects.
  //
  // Reuses `emitKotlinScalarConstraints`, the same generator `parse()` uses, so
  // the two cannot disagree about what a constraint means. STRING fields only:
  // a form Field is a text input.
  const _kStringFields = zs.fields.filter((f) => f.type === 'string')
  if (_kStringFields.length > 0) {
    lines.push(``)
    lines.push(`        /** "" when valid, else the violated rule — the PyreonForm validator shape. */`)
    lines.push(`        fun validateField(field: String, value: String): String {`)
    lines.push(`            try {`)
    lines.push(`                when (field) {`)
    for (const f of _kStringFields) {
      lines.push(`                    ${kotlinStr(f.name)} -> {`)
      const guards: string[] = []
      emitKotlinScalarConstraints(guards, 'value', 'string', f.constraints, f.name, 24, false)
      if (guards.length === 0) guards.push(`                        Unit`)
      lines.push(...guards)
      lines.push(`                    }`)
    }
    lines.push(`                    else -> Unit`)
    lines.push(`                }`)
    lines.push(`            } catch (e: PyreonSchemaError.ConstraintViolation) {`)
    lines.push(`                return e.rule`)
    lines.push(`            } catch (e: PyreonSchemaError) {`)
    lines.push(`                return "invalid"`)
    lines.push(`            }`)
    lines.push(`            return ""`)
    lines.push(`        }`)
  }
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
