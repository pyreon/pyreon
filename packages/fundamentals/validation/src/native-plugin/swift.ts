// The Swift spelling of a lowered schema: a Codable struct (an enum for a discriminated union) with
// `parse` / `safeParse`, per-field constraint checks, and the `validateField` a native form delegates to.
// Plugin-owned: the compiler core only calls `emitSwiftSchemaItem` through the item emitter.

import { swiftIdent, swiftStr } from '@pyreon/native-compiler/plugin-api'
import type { EmailRule, SchemaDefault, ZodFieldConstraints, ZodFieldType, ZodSchemaDefnIR } from './ir'
import { EMAIL_RFC5322_MAX_LENGTH, emailPattern } from './email-rule'
import { HTTP_URL_PATTERN, URI_PATTERN } from './url-rule'
import { fieldNames, type FieldNames } from './synth-names'

/** zod's `.email()` rule, case-insensitive (see the options at the use site). */
const EMAIL_PATTERN = String.raw`^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$`

/**
 * The Swift condition that is TRUE when `target` FAILS the authoring
 * library's email rule (see `EmailRule`), not one rule for all.
 */
function swiftEmailFails(rule: EmailRule, target: string): string {
  if (rule.kind === 'zod') {
    return `${target}.range(of: ${swiftStr(EMAIL_PATTERN)}, options: [.regularExpression, .caseInsensitive]) == nil`
  }
  // `@pyreon/validate`'s grammar at its precision, IDN domains included.
  const len = rule.precision === 'rfc5322' ? `${target}.utf16.count > ${EMAIL_RFC5322_MAX_LENGTH} || ` : ''
  return `${len}${target}.range(of: ${swiftStr(emailPattern(rule.precision))}, options: [.regularExpression]) == nil`
}

/**
 * Gap 4 follow-up — `@pyreon/validation` Zod-schema v1 emit (Swift).
 * Produces a Codable struct + module-scope const, plus the runtime
 * parse / safeParse / constraint-check methods.
 *
 *   struct PyreonZodSchema_userSchema: Codable {
 *       var name: String = ""
 *       var age: Int = 0
 *       var active: Bool = false
 *   }
 *   let userSchema = PyreonZodSchema_userSchema()
 */
/**
 * A scalar `number()` field is a `Double`, as on the web, where `s.number()` accepts `1.5`; only `.int()` promises a
 * whole value and lowers to `Int`. (Every `number()` was `Int`, so a fractional value failed the native parse and the
 * decode of a struct carrying it.) Array elements keep `Int` — see `elementInteger` in `ir.ts`.
 */
function swiftFieldType(t: ZodFieldType, integer = true): string {
  if (typeof t === 'string') {
    if (t === 'number') return integer ? 'Int' : 'Double'
    return t === 'string' ? 'String' : 'Bool'
  }
  if (t.kind === 'object') {
    // Gap 4 v3.2 — nested object reference. Emit the synthesized struct name.
    return `PyreonZodSchema_${t.schemaName}`
  }
  if (t.kind === 'record') return `[String: ${swiftRecordValueType(t)}${t.valueNullable === true ? '?' : ''}]`
  // v2.2 array — element may now be a nested object (v3.2).
  let elem: string
  if (typeof t.element === 'string') {
    elem = t.element === 'string' ? 'String' : t.element === 'number' ? 'Int' : 'Bool'
  } else {
    elem = `PyreonZodSchema_${t.element.schemaName}`
  }

  return `[${elem}]`
}

/**
 * The cast that reads one input value as the field type, accepting what the web accepts. A `Double` field reads a
 * whole number too: a JSON-shaped input map holds `3` as an `Int`, and `as? Double` rejects a Swift `Int`. An `Int`
 * (`.int()`) field reads a whole `Double` too: the web's `s.number().int()` accepts `3.0`, which is the number 3, and
 * `as? Int` rejects a Swift `Double`. A fractional, non-finite or out-of-range value is still a wrong type.
 */
function swiftRead(expr: string, t: string): string {
  if (t === 'Double') return `((${expr} as? Double) ?? (${expr} as? Int).map(Double.init))`
  if (t === 'Int') {
    return `((${expr} as? Int) ?? (${expr} as? Double).flatMap { $0.rounded(.towardZero) == $0 && abs($0) < 9.2e18 ? Int($0) : nil })`
  }

  return `${expr} as? ${t}`
}

/** A record's value type: a `number()` value is a `Double` unless `.int()`, exactly as for a scalar field. */
function swiftRecordValueType(t: Extract<ZodFieldType, { kind: 'record' }>): string {
  if (typeof t.value !== 'string') return `PyreonZodSchema_${t.value.schemaName}`
  if (t.value === 'number') return t.valueInteger === true ? 'Int' : 'Double'

  return t.value === 'string' ? 'String' : 'Bool'
}

function swiftFieldInitial(t: ZodFieldType): string {
  if (typeof t === 'string') {
    return t === 'string' ? '""' : t === 'boolean' ? 'false' : '0'
  }
  if (t.kind === 'object') {
    // Initialize nested object with its own default constructor
    return `PyreonZodSchema_${t.schemaName}()`
  }
  if (t.kind === 'record') return '[:]'

  return '[]'
}

/**
 * Gap 4 v2.1 — emit Swift constraint-check guards for a scalar value.
 * Used at three call sites: required scalar field, optional scalar
 * field (inside the present-checked block), and array-element loop
 * body (with `ruleSuffix: ' (element)'` for clearer error messages).
 */
function emitSwiftScalarConstraints(
  lines: string[],
  targetName: string,
  t: ZodFieldType,
  constraints: ZodFieldConstraints | undefined,
  fieldName: string,
  indent: number,
  ruleSuffix = '',
): void {
  if (!constraints) return
  // Only scalar string/number constraints apply at the scalar-emit level.
  const isString = t === 'string'
  const isNumber = t === 'number'
  if (!isString && !isNumber) return
  const ind = ' '.repeat(indent)
  const innerInd = ' '.repeat(indent + 4)
  const c = constraints
  if (isString) {
    if (c.min !== undefined) {
      // `.utf16.count`, NOT `.count`. Swift's String.count counts GRAPHEME
      // CLUSTERS; JS `.length` and Kotlin `.length` both count UTF-16 code
      // units. The web is the reference implementation here — @pyreon/validate
      // checks `value.length` — so `.count` made iOS REJECT strings web and
      // Android accept: `min(2)` against "👍" is 2 units (pass) but 1 grapheme
      // (fail). A validator that disagrees per platform is a data-integrity
      // bug, not a rounding difference.
      lines.push(`${ind}if ${targetName}.utf16.count < ${c.min} {`)
      lines.push(
        `${innerInd}throw PyreonSchemaError.constraintViolation(field: ${swiftStr(fieldName)}, rule: "min length ${c.min}${ruleSuffix}")`,
      )
      lines.push(`${ind}}`)
    }
    if (c.max !== undefined) {
      lines.push(`${ind}if ${targetName}.utf16.count > ${c.max} {`)
      lines.push(
        `${innerInd}throw PyreonSchemaError.constraintViolation(field: ${swiftStr(fieldName)}, rule: "max length ${c.max}${ruleSuffix}")`,
      )
      lines.push(`${ind}}`)
    }
    if (c.email) {
      lines.push(`${ind}if ${swiftEmailFails(c.email, targetName)} {`)
      lines.push(
        `${innerInd}throw PyreonSchemaError.constraintViolation(field: ${swiftStr(fieldName)}, rule: "email${ruleSuffix}")`,
      )
      lines.push(`${ind}}`)
    }
    if (c.url) {
      // The AUTHORING library's rule (see `UrlRule`), not one rule for all.
      const rule = c.url
      if (rule.kind === 'scheme') {
        // zod: `URL(string:)` is a PARSER, not a validator — it accepts
        // "not a url", "x.com" and "/relative", all of which zod rejects.
        // Requiring a scheme reproduces zod's rule (an absolute URL), which
        // still accepts "mailto:a@b.co" and "ftp://x.com" as zod does.
        lines.push(`${ind}if URL(string: ${targetName})?.scheme == nil {`)
      } else if (rule.kind === 'http') {
        // `@pyreon/validate`'s default: http(s) with a host, exactly.
        lines.push(
          `${ind}if ${targetName}.range(of: ${swiftStr(HTTP_URL_PATTERN)}, options: [.regularExpression]) == nil {`,
        )
      } else {
        // `.url({ protocol })`: an absolute URI, then the scheme (the text
        // before the first colon) partially matched, as `RegExp.test()` is.
        const opts = rule.ignoreCase ? '[.regularExpression, .caseInsensitive]' : '[.regularExpression]'
        lines.push(
          `${ind}if ${targetName}.range(of: ${swiftStr(URI_PATTERN)}, options: [.regularExpression]) == nil || String(${targetName}.prefix(while: { $0 != ":" })).range(of: ${swiftStr(rule.source)}, options: ${opts}) == nil {`,
        )
      }
      lines.push(
        `${innerInd}throw PyreonSchemaError.constraintViolation(field: ${swiftStr(fieldName)}, rule: "url${ruleSuffix}")`,
      )
      lines.push(`${ind}}`)
    }
    if (c.regex) {
      // Partial match, which is what `RegExp.test()` does on the web — an
      // anchored pattern still anchors. `swiftStr` escapes it as an ordinary string: a
      // raw `#"…"#` literal still interpolates `\#(…)`, so a pattern from an
      // untrusted spec could splice Swift into the emitted file.
      const opts = c.regex.ignoreCase
        ? '[.regularExpression, .caseInsensitive]'
        : '[.regularExpression]'
      lines.push(
        `${ind}if ${targetName}.range(of: ${swiftStr(c.regex.source)}, options: ${opts}) == nil {`,
      )
      lines.push(
        `${innerInd}throw PyreonSchemaError.constraintViolation(field: ${swiftStr(fieldName)}, rule: "regex${ruleSuffix}")`,
      )
      lines.push(`${ind}}`)
    }
    if (c.uuid) {
      lines.push(`${ind}if UUID(uuidString: ${targetName}) == nil {`)
      lines.push(
        `${innerInd}throw PyreonSchemaError.constraintViolation(field: ${swiftStr(fieldName)}, rule: "uuid${ruleSuffix}")`,
      )
      lines.push(`${ind}}`)
    }
  } else if (isNumber) {
    if (c.min !== undefined) {
      lines.push(`${ind}if ${targetName} < ${c.min} {`)
      lines.push(
        `${innerInd}throw PyreonSchemaError.constraintViolation(field: ${swiftStr(fieldName)}, rule: "min ${c.min}${ruleSuffix}")`,
      )
      lines.push(`${ind}}`)
    }
    if (c.max !== undefined) {
      lines.push(`${ind}if ${targetName} > ${c.max} {`)
      lines.push(
        `${innerInd}throw PyreonSchemaError.constraintViolation(field: ${swiftStr(fieldName)}, rule: "max ${c.max}${ruleSuffix}")`,
      )
      lines.push(`${ind}}`)
    }
  }
}

/**
 * Gap 4 v3 — emit a `for elem in <field>Val { ... }` loop that
 * applies the array's `elementConstraints` to each element. Only
 * called for array field types; no-op for scalars.
 */
function emitSwiftArrayElementConstraints(
  lines: string[],
  targetName: string,
  t: ZodFieldType,
  field: FieldNames,
  indent: number,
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
  lines.push(`${ind}for ${elementVar} in ${targetName} {`)
  emitSwiftScalarConstraints(
    lines,
    elementVar,
    t.element,
    t.elementConstraints,
    fieldName,
    indent + 4,
    ' (element)',
  )
  lines.push(`${ind}}`)
}

/**
 * Gap 4 v3.3 — emit a discriminated union as a Swift enum with
 * associated values. Each variant case wraps its aux struct.
 */
function emitSwiftDiscriminatedUnion(zs: ZodSchemaDefnIR): string {
  const d = zs.discriminator!
  const lines: string[] = []
  const typeName = `PyreonZodSchema_${zs.bindingName}`
  lines.push(`enum ${typeName} {`)
  for (const v of d.variants) {
    lines.push(`    case ${swiftIdent(camelCase(v.caseName))}(PyreonZodSchema_${v.schemaName})`)
  }
  lines.push(``)
  lines.push(`    static func parse(_ input: [String: Any]) throws -> Self {`)
  lines.push(
    `        guard let discr = input[${swiftStr(d.field)}] as? String else {`,
  )
  lines.push(
    `            ${swiftFailedRead(d.field, 'String')}`,
  )
  lines.push(`        }`)
  lines.push(`        switch discr {`)
  for (const v of d.variants) {
    lines.push(`        case ${swiftStr(v.literal)}:`)
    lines.push(
      `            return .${swiftIdent(camelCase(v.caseName))}(try PyreonZodSchema_${v.schemaName}.parse(input))`,
    )
  }
  lines.push(`        default:`)
  lines.push(
    `            throw PyreonSchemaError.constraintViolation(field: ${swiftStr(d.field)}, rule: "unknown discriminator value")`,
  )
  lines.push(`        }`)
  lines.push(`    }`)
  lines.push(``)
  lines.push(
    `    static func safeParse(_ input: [String: Any]) -> Result<Self, PyreonSchemaError> {`,
  )
  lines.push(`        do { return .success(try parse(input)) }`)
  lines.push(`        catch let e as PyreonSchemaError { return .failure(e) }`)
  lines.push(`        catch { return .failure(.unknown) }`)
  lines.push(`    }`)
  lines.push(`}`)

  return lines.join('\n') + '\n'
}

/**
 * Gap 4 v3.3 — lowercase the first character of an identifier.
 * Used to convert PascalCased variant caseName ("Cat") to a Swift
 * enum case ("cat").
 */
function camelCase(s: string): string {
  if (s.length === 0) return s
  return s[0]!.toLowerCase() + s.slice(1)
}

/** The part of a field the optional reads look at: whether it is `T?`, which JSON `null` it accepts, its default. */
type Presence = Pick<ZodSchemaDefnIR['fields'][number], 'optional' | 'nulls' | 'absentValue'>

/** Whether the field is read through `swiftOptionalOpen`: it may hold no value (`T?`), or an absent key has a default. */
const readsOptionally = (f: Presence): boolean => f.optional === true || f.absentValue !== undefined

/**
 * Open the block that reads an optional field when it holds a value, binding it to `raw`; `swiftOptionalClose` closes
 * it. What the web accepts in place of a value decides (see `nulls`, `pyreonSchemaPresent`): an absent key and a typed
 * value's nil are no value, and so is a JSON `null` (`NSNull` once decoded) when the field accepts one. A `.nullable()`
 * field still REQUIRES its key, unless a default covers an absent one, so its absence (`pyreonSchemaAbsent`: a missing
 * key, or one holding `undefined`) throws first. A `null` the field
 * does not accept is a value, which fails the type check in the block, as on the web.
 */
function swiftOptionalOpen(lines: string[], field: Presence, key: string, expected: string): void {
  if (field.nulls === 'nullable' && field.absentValue === undefined) {
    lines.push(`        if pyreonSchemaAbsent(input, ${swiftStr(key)}) {`)
    lines.push(`            throw PyreonSchemaError.missing(field: ${swiftStr(key)}, expected: ${swiftStr(expected)}, nullable: true)`)
    lines.push(`        }`)
  }
  lines.push(`        if let raw = pyreonSchemaPresent(input, ${swiftStr(key)}, acceptsNull: ${field.nulls !== undefined}) {`)
}

/** A default as a Swift literal of the field's type. */
function swiftDefault(d: SchemaDefault, t: ZodFieldType): string {
  if ('empty' in d) return typeof t !== 'string' && t.kind === 'record' ? '[:]' : '[]'
  return typeof d.value === 'string' ? swiftStr(d.value) : String(d.value)
}

/**
 * Close `swiftOptionalOpen`'s block. With a default, the field takes it when the key is absent; a field that accepts a
 * `null` keeps nil for the `null`, and for a typed value's nil (read as the `null`).
 */
function swiftOptionalClose(lines: string[], field: Presence & { type: ZodFieldType }, key: string, swiftName: string): void {
  if (field.absentValue === undefined) {
    lines.push(`        }`)
    return
  }
  lines.push(field.nulls !== undefined ? `        } else if pyreonSchemaAbsent(input, ${swiftStr(key)}) {` : `        } else {`)
  lines.push(`            result.${swiftName} = ${swiftDefault(field.absentValue, field.type)}`)
  lines.push(`        }`)
}

/** The throw for a value that is present but of the wrong type. */
const swiftWrongType = (key: string, expected: string): string =>
  `throw PyreonSchemaError.wrongType(field: ${swiftStr(key)}, expected: ${swiftStr(expected)})`

/** The throw for a required read that failed: `missing` without a value, else `wrongType` (see `failedRead`). */
const swiftFailedRead = (key: string, expected: string): string =>
  `throw PyreonSchemaError.failedRead(input, ${swiftStr(key)}, expected: ${swiftStr(expected)})`

/**
 * `parse()` for a `record` field: the input must be a `[String: Any]`, and EVERY value is read as the value type
 * (a nested object through its own `parse()`), with the value constraints applied per value. A missing optional
 * field stays nil; a present one of the wrong shape throws, as for every other field.
 */
function emitSwiftRecordParse(
  lines: string[],
  field: FieldNames,
  t: Extract<ZodFieldType, { kind: 'record' }>,
  presence: Presence,
): void {
  const name = field.key
  const b = field.local
  const mapType = swiftFieldType(t)
  const valueType = swiftRecordValueType(t)
  const optional = readsOptionally(presence)
  const ind = optional ? '            ' : '        '
  if (optional) swiftOptionalOpen(lines, presence, name, mapType)
  lines.push(`${ind}guard let ${b}Raw = ${optional ? 'raw' : `input[${swiftStr(name)}]`} as? [String: Any] else {`)
  lines.push(`${ind}    ${optional ? swiftWrongType(name, mapType) : swiftFailedRead(name, mapType)}`)
  lines.push(`${ind}}`)
  lines.push(`${ind}var ${b}Val: ${mapType} = [:]`)
  lines.push(`${ind}for (${b}Key, ${b}Entry) in ${b}Raw {`)
  if (t.valueNullable === true) {
    // A JSON `null` value (NSNull once decoded) is KEPT as nil. `updateValue`, because assigning nil through the
    // subscript would remove the key instead.
    lines.push(`${ind}    if pyreonSchemaIsNull(${b}Entry) {`)
    lines.push(`${ind}        ${b}Val.updateValue(nil, forKey: ${b}Key)`)
    lines.push(`${ind}        continue`)
    lines.push(`${ind}    }`)
  }
  if (typeof t.value !== 'string') {
    lines.push(`${ind}    guard let ${b}Item = ${b}Entry as? [String: Any] else {`)
    lines.push(`${ind}        ${swiftWrongType(name, valueType)}`)
    lines.push(`${ind}    }`)
    lines.push(`${ind}    ${b}Val[${b}Key] = try ${valueType}.parse(${b}Item)`)
  } else {
    lines.push(`${ind}    guard let ${b}Item = ${swiftRead(`${b}Entry`, valueType)} else {`)
    lines.push(`${ind}        ${swiftWrongType(name, valueType)}`)
    lines.push(`${ind}    }`)
    emitSwiftScalarConstraints(lines, `${b}Item`, t.value, t.valueConstraints, name, ind.length + 4, ' (value)')
    lines.push(`${ind}    ${b}Val[${b}Key] = ${b}Item`)
  }
  lines.push(`${ind}}`)
  lines.push(`${ind}result.${field.swift} = ${b}Val`)
  if (optional) swiftOptionalClose(lines, { ...presence, type: t }, name, field.swift)
}

/** `parse()` for a nested object field: through the nested schema's own `parse()`. */
function emitSwiftNestedObjectParse(lines: string[], field: FieldNames, schemaName: string, presence: Presence): void {
  const name = field.key
  const nestedType = `PyreonZodSchema_${schemaName}`
  if (readsOptionally(presence)) {
    swiftOptionalOpen(lines, presence, name, nestedType)
    lines.push(
      `            guard let ${field.local}Raw = raw as? [String: Any] else {`,
    )
    lines.push(`                ${swiftWrongType(name, nestedType)}`)
    lines.push(`            }`)
    lines.push(
      `            result.${field.swift} = try ${nestedType}.parse(${field.local}Raw)`,
    )
    swiftOptionalClose(lines, { ...presence, type: { kind: 'object', schemaName } }, name, field.swift)
  } else {
    lines.push(
      `        guard let ${field.local}Raw = input[${swiftStr(name)}] as? [String: Any] else {`,
    )
    lines.push(`            ${swiftFailedRead(name, nestedType)}`)
    lines.push(`        }`)
    lines.push(
      `        result.${field.swift} = try ${nestedType}.parse(${field.local}Raw)`,
    )
  }
}

/**
 * The struct's `CodingKeys`, when any property is not spelled as its key (a rewritten `'x-m'` → `xM`, a collision
 * suffix `xM_2`), so `Codable` reads and writes the KEYS; `[]` when every property is its key (a backticked keyword
 * is: the backticks are not part of the name).
 */
function swiftSchemaCodingKeys(names: readonly FieldNames[], pad: string): string[] {
  const bare = (ident: string): string => (ident.startsWith('`') ? ident.slice(1, -1) : ident)
  if (names.every((n) => bare(n.swift) === n.key)) return []

  return [
    `${pad}enum CodingKeys: String, CodingKey {`,
    ...names.map((n) => `${pad}  case ${n.swift}${bare(n.swift) === n.key ? '' : ` = ${swiftStr(n.key)}`}`),
    `${pad}}`,
  ]
}

/**
 * Per-FIELD validation, so `useForm({ schema })` can wire the schema into the form (see the comment inside).
 */
function emitSwiftValidateField(lines: string[], zs: ZodSchemaDefnIR): void {
  // Per-FIELD validation, so `useForm({ schema })` can wire the schema into the
  // form. `PyreonForm` takes `[String: (String) -> String]` ("" = valid), and
  // without this the option was dropped SILENTLY: `isValid` stayed true on
  // native for input the web rejected. Found by the iOS device gate.
  //
  // Reuses `emitSwiftScalarConstraints` — the same generator `parse()` uses —
  // so the two can never disagree about what a constraint means. Only STRING
  // fields are emitted: a form Field is a text input, and a non-string field is
  // not bound to one.
  //
  // Only a field with a check is a `case`, and with none the function is `return ""`: the `do` / `catch` exists to
  // catch the checks' throws, and Swift warns on a `catch` no statement in its `do` can reach (#4951), once per schema.
  const _stringFields = zs.fields.filter((f) => f.type === 'string')
  if (_stringFields.length > 0) {
    lines.push(``)
    lines.push(`    /// "" when valid, else the violated rule — the PyreonForm validator shape.`)
    lines.push(`    static func validateField(_ field: String, _ value: String) -> String {`)
    const cases: string[] = []
    for (const f of _stringFields) {
      const guards: string[] = []
      emitSwiftScalarConstraints(guards, 'value', 'string', f.constraints, f.name, 16)
      if (guards.length === 0) continue
      cases.push(`            case ${swiftStr(f.name)}:`, ...guards)
    }
    if (cases.length > 0) {
      lines.push(`        do {`)
      lines.push(`            switch field {`)
      lines.push(...cases)
      lines.push(`            default: break`)
      lines.push(`            }`)
      lines.push(`        } catch let e as PyreonSchemaError {`)
      lines.push(`            if case .constraintViolation(_, let rule) = e { return rule }`)
      lines.push(`            return "invalid"`)
      lines.push(`        } catch { return "invalid" }`)
    }
    lines.push(`        return ""`)
    lines.push(`    }`)
  }
}

export function emitSwiftZodSchema(zs: ZodSchemaDefnIR): string {
  // Gap 4 v3.3 — discriminated union: emit as a Swift enum with
  // associated values. Each variant case wraps the variant's struct
  // and parse() routes via a switch on the discriminator value.
  if (zs.discriminator) return emitSwiftDiscriminatedUnion(zs)
  const lines: string[] = []
  lines.push(`struct PyreonZodSchema_${zs.bindingName}: Codable {`)
  // One spelling per key, unique in the struct (`'x-m'` and `xM` are not both `xM`); the KEY is what is read.
  const names = fieldNames(zs.fields.map((f) => f.name))
  for (const [i, f] of zs.fields.entries()) {
    const n = names[i]!
    const t = swiftFieldType(f.type, f.integer === true)
    if (f.optional) {
      // A `null` is written into JSON as `null`; a field that may be absent too is left out (`PyreonNullable`).
      lines.push(`    ${f.nulls === 'nullable' ? '@PyreonNullable ' : ''}var ${n.swift}: ${t}? = nil`)
    } else {
      const initial = swiftFieldInitial(f.type)
      lines.push(`    var ${n.swift}: ${t} = ${initial}`)
    }
  }
  lines.push(...swiftSchemaCodingKeys(names, '    '))
  lines.push(``)
  // Gap 4 v2 — runtime .parse() / .safeParse() methods. Take a
  // `[String: Any]` (decoded JSON map), type-check each field,
  // return the validated struct or throw PyreonSchemaError.
  lines.push(`    static func parse(_ input: [String: Any]) throws -> Self {`)
  // `let` when no field is written (`z.object({})`): Swift warns on a `var` that is never mutated.
  lines.push(`        ${zs.fields.length === 0 ? 'let' : 'var'} result = Self()`)
  for (const [i, f] of zs.fields.entries()) {
    const n = names[i]!
    const t = swiftFieldType(f.type, f.integer === true)
    // Gap 4 v3.2 — nested object field: route via the nested schema's
    // own parse() method.
    if (typeof f.type !== 'string' && f.type.kind === 'object') {
      emitSwiftNestedObjectParse(lines, n, f.type.schemaName, f)
      continue
    }
    if (typeof f.type !== 'string' && f.type.kind === 'record') {
      emitSwiftRecordParse(lines, n, f.type, f)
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
      const arrayType = `[${nestedType}]`
      if (readsOptionally(f)) {
        swiftOptionalOpen(lines, f, f.name, arrayType)
        lines.push(
          `            guard let ${n.local}Raw = raw as? [[String: Any]] else {`,
        )
        lines.push(`                ${swiftWrongType(f.name, arrayType)}`)
        lines.push(`            }`)
        lines.push(
          `            result.${n.swift} = try ${n.local}Raw.map { try ${nestedType}.parse($0) }`,
        )
        swiftOptionalClose(lines, f, f.name, n.swift)
      } else {
        lines.push(
          `        guard let ${n.local}Raw = input[${swiftStr(f.name)}] as? [[String: Any]] else {`,
        )
        lines.push(`            ${swiftFailedRead(f.name, arrayType)}`)
        lines.push(`        }`)
        lines.push(
          `        result.${n.swift} = try ${n.local}Raw.map { try ${nestedType}.parse($0) }`,
        )
      }
      continue
    }
    if (readsOptionally(f)) {
      // Optional field — no value (see `swiftOptionalOpen`) → nil or the default, present-but-wrong-type → throw
      swiftOptionalOpen(lines, f, f.name, t)
      lines.push(`            guard let ${n.local}Val = ${swiftRead('raw', t)} else {`)
      lines.push(`                ${swiftWrongType(f.name, t)}`)
      lines.push(`            }`)
      // Gap 4 v3 — constraints on optional fields apply ONLY when the
      // field is present (the missing-case left nil above).
      emitSwiftScalarConstraints(
        lines,
        `${n.local}Val`,
        f.type,
        f.constraints,
        f.name,
        12,
      )
      // Gap 4 v3 — element constraints for optional arrays apply per-element.
      emitSwiftArrayElementConstraints(lines, `${n.local}Val`, f.type, n, 12)
      lines.push(`            result.${n.swift} = ${n.local}Val`)
      swiftOptionalClose(lines, f, f.name, n.swift)
      continue
    }
    lines.push(
      `        guard let ${n.local}Val = ${swiftRead(`input[${swiftStr(f.name)}]`, t)} else {`,
    )
    lines.push(`            ${swiftFailedRead(f.name, t)}`)
    lines.push(`        }`)
    // Gap 4 v2.1 — enforce scalar constraints from the modifier chain.
    emitSwiftScalarConstraints(
      lines,
      `${n.local}Val`,
      f.type,
      f.constraints,
      f.name,
      8,
    )
    // Gap 4 v3 — enforce per-element constraints for array fields.
    emitSwiftArrayElementConstraints(lines, `${n.local}Val`, f.type, n, 8)
    lines.push(`        result.${n.swift} = ${n.local}Val`)
  }
  lines.push(`        return result`)
  lines.push(`    }`)
  lines.push(``)
  lines.push(
    `    static func safeParse(_ input: [String: Any]) -> Result<Self, PyreonSchemaError> {`,
  )
  lines.push(`        do { return .success(try parse(input)) }`)
  lines.push(`        catch let e as PyreonSchemaError { return .failure(e) }`)
  lines.push(`        catch { return .failure(.unknown) }`)
  lines.push(`    }`)
  emitSwiftValidateField(lines, zs)
  // Standalone-validation: the web-faithful result shape. `s.object({ … })
  // .safeParse(x)` returns `{ success, data }` on the web, but Swift's `Result`
  // carries no `.success` Bool — so an inline-validated schema also gets a
  // `safeParseResult` returning `PyreonParseResult<Self>` (success + data).
  if (zs.emitSafeParseResult) {
    lines.push(``)
    lines.push(
      `    static func safeParseResult(_ input: [String: Any]) -> PyreonParseResult<Self> {`,
    )
    lines.push(`        switch safeParse(input) {`)
    lines.push(`        case .success(let v): return PyreonParseResult(success: true, data: v)`)
    lines.push(`        case .failure: return PyreonParseResult(success: false, data: nil)`)
    lines.push(`        }`)
    lines.push(`    }`)
  }
  lines.push(`}`)
  // An INLINE schema (synthesized from `s.object({ … }).safeParse(x)`) is
  // referenced only through its static `safeParseResult` — it needs no
  // module-scope instance binding (which exists so a top-level schema NAME
  // resolves as a value).
  if (!zs.inline) {
    lines.push(``)
    lines.push(`let ${zs.bindingName} = PyreonZodSchema_${zs.bindingName}()`)
  }

  return lines.join('\n')
}

/**
 * A schema and its auxiliary schemas as separate declarations, auxiliaries FIRST so Swift resolves the type
 * references top-down.
 */
export function emitSwiftSchemaTree(zs: ZodSchemaDefnIR): string[] {
  return [...(zs.auxSchemas ?? []).flatMap(emitSwiftSchemaTree), emitSwiftZodSchema(zs)]
}
