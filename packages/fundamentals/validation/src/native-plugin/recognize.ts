// The schema recognizers shared by every library whose schemas lower to a native struct: `zodSchema(z.object({…}))`,
// `valibotSchema(v.object({…}))`, `arktypeSchema(type({…}))` and `@pyreon/validate`'s wrapper-less `s.object({…})`.
//
// All four are ONE grammar with a different namespace prefix, which is why the field walker is parameterised over
// the wrapper call (`schemaFn`, null for `s`) and the prefix rather than copied per library. The walker reads the
// AST structurally (ESTree nodes, as the compiler's parser produced them) and returns the plugin's own
// `ZodSchemaDefnIR` model; nothing here touches the compiler's parser or emitters.

import {
  dynamicKeyText,
  hasDynamicKey,
  localBase,
  staticPropKey,
  unwrapTypeLayers,
  type ModuleParseContext,
} from '@pyreon/native-compiler/plugin-api'
import { emailRule } from './email-rule'
import { parseRecordField } from './record'
import type { ZodFieldConstraints, ZodFieldType, ZodSchemaDefnIR } from './ir'

// biome-ignore lint/suspicious/noExplicitAny: ESTree nodes are read structurally, as in the compiler.
type AnyNode = any

/**
 * A modifier that changes nothing a validator observes (documentation / typing only), so lowering without it is
 * faithful. Every OTHER modifier the walker does not lower changes what the web accepts or returns, so dropping it
 * silently made a device accept input the web rejects — those are warned by name instead.
 */
const NO_RUNTIME_EFFECT_MODIFIERS: ReadonlySet<string> = new Set(['describe', 'brand', 'readonly', 'meta'])

/** The modifiers this walker lowers (or reads at the field level) — everything else is a dropped modifier. */
const LOWERED_MODIFIERS: ReadonlySet<string> = new Set([
  'min',
  'max',
  'email',
  'url',
  'uuid',
  'regex',
  'optional',
  'nullable',
  'int',
])

/** A numeric literal argument, folding a unary minus (`.min(-1)` is a `UnaryExpression`, not a `Literal`). */
function numericLiteral(node: AnyNode | undefined): number | undefined {
  const n = node ? (unwrapTypeLayers(node) as AnyNode) : undefined
  if (n?.type === 'Literal' && typeof n.value === 'number') return n.value
  if (n?.type === 'UnaryExpression' && n.operator === '-') {
    const inner = numericLiteral(n.argument as AnyNode | undefined)
    return inner === undefined ? undefined : -inner
  }

  return undefined
}

/**
 * A modifier the walker met but does not lower: warn BY NAME. `.refine()` / `.transform()` / `.default()` /
 * `.preprocess()` / `.nonempty()` / `.trim()` … all change what the web accepts or what `parse` returns, and the
 * native struct checks only type + the constraints that lower — so the device ACCEPTS a value the web rejects.
 */
function noteDroppedModifier(modName: string, label: string, ctx: ModuleParseContext): void {
  if (LOWERED_MODIFIERS.has(modName) || NO_RUNTIME_EFFECT_MODIFIERS.has(modName)) return
  ctx.report(
    `${label}: \`.${modName}()\` is NOT lowered to native — the field is validated for its type and the constraints ` +
      `that lower (.min / .max / .email / .url / .uuid / .regex / .int / .optional / .nullable) only, so a value the web ` +
      `rejects (or reshapes) through \`.${modName}()\` is accepted unchanged on iOS/Android. Enforce that rule in a ` +
      `web-only helper or in the handler that submits the value.`,
  )
}

/** A `.min(n)` / `.max(n)` whose argument is not a numeric literal cannot be read at compile time. */
function noteUnreadableBound(modName: string, label: string, ctx: ModuleParseContext): void {
  ctx.report(
    `${label}: \`.${modName}(…)\` needs a numeric literal argument to lower natively — this one is not, so the bound is NOT enforced on iOS/Android. Write the number inline (\`.${modName}(3)\`).`,
  )
}

function warnDynamicKey(prop: AnyNode, where: string, ctx: ModuleParseContext): void {
  ctx.report(
    `${where}: the computed key \`${dynamicKeyText(prop, ctx)}\` is only known at runtime, so this entry cannot be read at compile time and does not lower to native. Write the key literally (\`{ input: … }\`, not \`{ [kind]: … }\`).`,
  )
}

/**
 * `.regex(/…/)` → a portable pattern, or `null` with a warning naming why.
 *
 * The recognizer had no `regex` arm at all, so the modifier fell straight
 * through its `else if` chain: the field emitted with only a type guard, no
 * check and no diagnostic. A schema that rejects `"Not A Slug!"` on the web
 * ACCEPTED it on device — a validation bypass with nothing to trace it by.
 *
 * The three engines (JS, NSRegularExpression, java.util.regex) agree on the
 * common syntax — anchors, classes, quantifiers, groups, alternation — and
 * diverge on the rest. Rather than emit a check that might disagree with the
 * web, anything carrying JS-specific syntax or a non-portable flag declines
 * BY NAME. A declined field is no worse off than before; it is just no
 * longer silent.
 */
function tryPortableRegexLiteral(
  node: AnyNode | undefined,
  fieldLabel: string,
  ctx: ModuleParseContext,
): { source: string; ignoreCase: boolean } | null {
  const re = node?.type === 'Literal' ? (node.regex as { pattern?: string; flags?: string } | undefined) : undefined
  if (!re || typeof re.pattern !== 'string') {
    ctx.report(
      `${fieldLabel}: .regex() needs an inline regular-expression literal to lower natively — this argument is not one, so the field is NOT validated on device.`,
    )

    return null
  }
  const flags = re.flags ?? ''
  // `i` maps to both engines. `g`/`y` are stateful-iteration flags with no
  // meaning for a single test; `s`/`u`/`v`/`m`/`d` change matching semantics
  // in ways that do not port identically.
  const unportableFlags = [...flags].filter((f) => f !== 'i')
  if (unportableFlags.length > 0) {
    ctx.report(
      `${fieldLabel}: .regex() flag(s) \`${unportableFlags.join('')}\` do not port to NSRegularExpression / java.util.regex, so the field is NOT validated on device. Only the \`i\` flag lowers.`,
    )

    return null
  }
  // JS-only constructs. Named groups and lookbehind exist in the newer
  // engines but not identically across the OS versions PMTC targets, and a
  // pattern that means something different on device is worse than one that
  // openly does not run.
  const jsOnly = [
    ['\\d', null],
  ] as const
  void jsOnly
  const unportable = /\(\?<[=!]|\\p\{|\\P\{|\(\?<[A-Za-z_]/.test(re.pattern)
  if (unportable) {
    ctx.report(
      `${fieldLabel}: .regex() uses lookbehind, a named group or a Unicode property escape, which do not port identically to NSRegularExpression / java.util.regex — the field is NOT validated on device.`,
    )

    return null
  }
  // No character is refused here: both emitters embed the source through the
  // central quoters (`swiftStr` / `kotlinStr`), which escape every character
  // that could end the literal or start an interpolation.
  return { source: re.pattern, ignoreCase: flags.includes('i') }
}

/**
 * The URL rule a `.url(...)` call lowers to -- or null, with a warning, when it
 * cannot lower faithfully (see `UrlRule` for why the library matters).
 *
 * Only `@pyreon/validate` has a `protocol` option. It lowers when it is an
 * inline regular-expression literal that ports (the same test `.regex()`
 * applies); anything else DECLINES by name rather than falling back to the
 * default rule, which would reject on device the schemes the web accepts.
 * zod's `.url(...)` options (`hostname`, its own `protocol`) are not read, as
 * before -- its rule was, and stays, "any scheme".
 */
function urlRule(
  arg: AnyNode | undefined,
  pyreonValidate: boolean,
  label: string,
  ctx: ModuleParseContext,
): ZodFieldConstraints['url'] | null {
  if (!pyreonValidate) return { kind: 'scheme' }
  if (!arg) return { kind: 'http' }
  const opts = unwrapTypeLayers(arg) as AnyNode | undefined
  if (opts?.type !== 'ObjectExpression') {
    ctx.report(
      `${label}: the options argument is not an inline object, so whether it sets \`protocol\` cannot be read — the field is NOT URL-validated on device. Write the options inline: \`.url({ protocol: /^https?$/ })\`.`,
    )

    return null
  }
  let protocol: AnyNode | undefined
  for (const p of (opts.properties as AnyNode[] | undefined) ?? []) {
    if (p?.type !== 'Property' && p?.type !== 'ObjectProperty') {
      ctx.report(
        `${label}: a spread in the options cannot be read, so whether it sets \`protocol\` is unknown — the field is NOT URL-validated on device. Write \`protocol\` inline.`,
      )

      return null
    }
    if (hasDynamicKey(p)) {
      ctx.report(
        `${label}: the computed key \`${dynamicKeyText(p, ctx)}\` in the options cannot be read, so whether it sets \`protocol\` is unknown — the field is NOT URL-validated on device. Write \`protocol\` inline.`,
      )

      return null
    }
    if (staticPropKey(p) === 'protocol') protocol = p.value as AnyNode | undefined
  }
  if (protocol === undefined) return { kind: 'http' }
  const re = tryPortableRegexLiteral(protocol, `${label} protocol`, ctx)
  if (!re) return null

  return { kind: 'protocol', source: re.source, ignoreCase: re.ignoreCase }
}

/**
 * Gap 4 v3 — walk a `z.X()...modifier()...modifier()` chain and return
 * the base method name plus accumulated constraints. Used both for
 * top-level field types AND for the inner element of `z.array(...)`.
 * Returns null when the expression doesn't have the `<prefix>.X()`
 * shape after the chain unwinds. Does NOT recognize `.optional()` /
 * `.nullable()` — those are handled at the field level only (an
 * `optional` array element isn't part of the v3 contract).
 */
function extractTypeAndConstraints(
  expr: AnyNode,
  prefix: string,
  ctx: ModuleParseContext,
  /** `@pyreon/validate`'s `s` DSL, whose `.url()` differs from zod's. */
  pyreonValidate: boolean,
  /** Names the field in a dropped-modifier warning. */
  label: string,
): { method: string; constraints: ZodFieldConstraints; integer: boolean } | null {
  const constraints: ZodFieldConstraints = {}
  let integer = false
  let cursor: AnyNode | undefined = expr
  while (cursor && cursor.type === 'CallExpression') {
    const callee = cursor.callee as AnyNode | undefined
    if (
      callee?.type === 'MemberExpression' &&
      callee.object?.type === 'CallExpression' &&
      callee.property?.type === 'Identifier'
    ) {
      const modName = callee.property.name as string
      const modArgs = (cursor.arguments as AnyNode[] | undefined) ?? []
      const firstArg = modArgs[0]
      if (modName === 'min') {
        const n = numericLiteral(firstArg)
        if (n !== undefined) constraints.min = n
        else noteUnreadableBound(modName, label, ctx)
      } else if (modName === 'max') {
        const n = numericLiteral(firstArg)
        if (n !== undefined) constraints.max = n
        else noteUnreadableBound(modName, label, ctx)
      } else if (modName === 'email') {
        const rule = emailRule(firstArg, pyreonValidate, 'schema element .email()', ctx)
        if (rule) constraints.email = rule
      } else if (modName === 'url') {
        const rule = urlRule(firstArg, pyreonValidate, 'schema element .url()', ctx)
        if (rule) constraints.url = rule
      } else if (modName === 'uuid') {
        constraints.uuid = true
      } else if (modName === 'regex') {
        const r = tryPortableRegexLiteral(firstArg, `schema element .regex()`, ctx)
        if (r) constraints.regex = r
      } else if (modName === 'int') {
        integer = true
      } else if (modName === 'optional' || modName === 'nullable') {
        // Applies at the field level only — an optional/nullable array ELEMENT or map VALUE is not part of the lowered contract.
        ctx.report(
          `${label}: \`.${modName}()\` on an array element or map value is NOT lowered to native — every element and value is required and non-null on iOS/Android. Make the field itself optional, or enforce element nullability in a web-only helper.`,
        )
      } else {
        noteDroppedModifier(modName, label, ctx)
      }
      cursor = callee.object as AnyNode
      continue
    }
    break
  }
  if (!cursor || cursor.type !== 'CallExpression') return null
  const baseCallee = cursor.callee as AnyNode | undefined
  if (
    baseCallee?.type !== 'MemberExpression' ||
    baseCallee.object?.type !== 'Identifier' ||
    (baseCallee.object.name as string) !== prefix ||
    baseCallee.property?.type !== 'Identifier'
  ) {
    return null
  }

  return {
    method: baseCallee.property.name as string,
    constraints,
    integer,
  }
}

/**
 * Gap 4 v3.2 — capitalize the first character of an identifier.
 * Used to synthesize aux schema names: `userSchema` + `address` →
 * `userSchema_Address`.
 */
function capitalizeFirst(s: string): string {
  if (s.length === 0) return s
  return s[0]!.toUpperCase() + s.slice(1)
}

/**
 * Names a nested type may not take: the members every emitted schema type already declares in the same scope (a
 * Kotlin sealed class's `companion object` is the class `Companion`).
 */
const SYNTHESIZED_TYPE_RESERVED: ReadonlySet<string> = new Set(['Companion'])

/**
 * One segment of a SYNTHESIZED type name, built from an object key. The key is spec-controlled (an OpenAPI property
 * name reaches here through lathe: `x-rate-limit`, `2fa`, or anything at all), and it lands in a Swift struct / Kotlin
 * class name, a `let` / `val` binding and every reference to them — so it is reduced to ASCII letters, digits and `_`
 * (hyphens camelCased, as for a field). Everything else about the name is the caller's: it is always prefixed by its
 * parent's name, so it never starts with a digit and is never a reserved word.
 */
function typeNameSegment(key: string): string {
  return capitalizeFirst(localBase(key)) || '_'
}

/**
 * `candidate`, or `candidate_2`, `candidate_3`, … — the first one no type in this schema tree took. Two keys that
 * reduce to one segment (`x-m` / `xM` / `x_m`), or a key that spells another synthesized name (`a` + `_Item` versus a
 * key `a_Item`), would otherwise declare one type twice. Deterministic: names are taken in walk order.
 */
function uniqueTypeName(candidate: string, taken: Set<string>): string {
  let name = candidate
  for (let i = 2; taken.has(name) || SYNTHESIZED_TYPE_RESERVED.has(name); i++) name = `${candidate}_${i}`
  taken.add(name)

  return name
}

/** The name of the type synthesized for `key` of `parent` (`Thing` + `x-m` + `_Value` → `Thing_XM_Value`). */
function auxTypeName(parent: string, key: string, suffix: string, taken: Set<string>): string {
  return uniqueTypeName(`${parent}_${typeNameSegment(key)}${suffix}`, taken)
}

/**
 * Gap 4 v3.2 — parse a `z.object({ ... })` CallExpression node into
 * a `ZodSchemaDefnIR` with the supplied `name` as `bindingName`. Used
 * for nested object fields. Returns null when the shape isn't a
 * literal `z.object({...})`.
 *
 * Implementation reuses `tryNamespacedSchemaDefnFromTopLevel`'s body
 * by synthesizing a wrapper VariableDeclaration that holds the
 * `<schemaFn>(z.object(...))` shape so we don't fork the walker.
 */
function parseNestedObjectShape(
  objectCallNode: AnyNode,
  name: string,
  ctx: ModuleParseContext,
  prefix: string,
  schemaFn: string | null,
  taken: Set<string>,
): ZodSchemaDefnIR | null {
  // objectCallNode is `z.object({...})`. Wrap it as `<schemaFn>(z.object({...}))`
  // so the existing walker can extract fields + auxSchemas — EXCEPT for the
  // wrapper-LESS `s` DSL (`schemaFn === null`), whose own re-entry branch
  // (`tryNamespacedSchemaDefnFromTopLevel`'s `if (schemaFn === null) innerCall
  // = init`) expects `init` to BE the `<prefix>.object(...)` call directly —
  // wrapping it here built `<null>(objectCallNode)` (callee `{name: null}`,
  // not the required MemberExpression), so a nested `s.object({...})` inside
  // an `s.object`/`s.array` always failed to lower, silently dropping the
  // field and then the whole schema. Hand `objectCallNode` straight through
  // as `init` in that case.
  const wrapped: AnyNode = {
    type: 'VariableDeclaration',
    declarations: [
      {
        type: 'VariableDeclarator',
        id: { type: 'Identifier', name },
        init:
          schemaFn === null
            ? objectCallNode
            : {
                type: 'CallExpression',
                callee: { type: 'Identifier', name: schemaFn },
                arguments: [objectCallNode],
              },
      },
    ],
  }

  return tryNamespacedSchemaDefnFromTopLevel(
    wrapped,
    ctx,
    schemaFn,
    prefix,
    // libraryDisplay — falls back to the namespace prefix for the
    // wrapper-less form (`@pyreon/validate`'s `s.object(...)`).
    /* libraryDisplay (unused here) */ schemaFn ?? prefix,
    taken,
  )
}

/**
 * Gap 4 v3.2 — recognize `z.object({...})` as an array element. If
 * yes, synthesize the aux schema. Returns null when the inner is NOT
 * a `z.object` CallExpression (the caller falls back to the primitive
 * element path).
 */
function tryParseInnerObjectElement(
  innerArg: AnyNode,
  name: () => string,
  ctx: ModuleParseContext,
  prefix: string,
  schemaFn: string | null,
  taken: Set<string>,
): ZodSchemaDefnIR | null {
  if (innerArg.type !== 'CallExpression') return null
  const callee = innerArg.callee as AnyNode | undefined
  if (callee?.type !== 'MemberExpression') return null
  if (callee.object?.type !== 'Identifier') return null
  if ((callee.object.name as string) !== prefix) return null
  if (callee.property?.type !== 'Identifier') return null
  if ((callee.property.name as string) !== 'object') return null

  return parseNestedObjectShape(innerArg, name(), ctx, prefix, schemaFn, taken)
}

/**
 * Gap 4 v3.3 — parse `z.discriminatedUnion('field', [z.object(...), ...])`.
 *
 * Each variant must be a `z.object()` containing a field with name
 * matching the discriminator and value `z.literal('xxx')`. Variants
 * are synthesized as aux schemas; the parent schema carries a
 * `discriminator` field listing them with their literal values + the
 * synthesized case names.
 */
function parseDiscriminatedUnion(
  innerCall: AnyNode,
  bindingName: string,
  ctx: ModuleParseContext,
  prefix: string,
  schemaFn: string | null,
  taken: Set<string>,
): ZodSchemaDefnIR | null {
  const callArgs = (innerCall.arguments as AnyNode[] | undefined) ?? []
  // First arg = discriminator field name (string literal).
  const discrArg = callArgs[0]
  if (
    !discrArg ||
    discrArg.type !== 'Literal' ||
    typeof discrArg.value !== 'string'
  ) {
    ctx.report(
      `${schemaFn ?? prefix} declaration \`${bindingName}\`: ${prefix}.discriminatedUnion() first arg must be a string literal field name — dropping.`,
    )

    return null
  }
  const discrField = discrArg.value
  // Second arg = array of z.object() variants.
  const variantsArg = callArgs[1]
  if (
    !variantsArg ||
    variantsArg.type !== 'ArrayExpression'
  ) {
    ctx.report(
      `${schemaFn ?? prefix} declaration \`${bindingName}\`: ${prefix}.discriminatedUnion() second arg must be a literal array of ${prefix}.object() variants — dropping.`,
    )

    return null
  }
  const variantNodes = (variantsArg.elements as AnyNode[] | undefined) ?? []
  if (variantNodes.length === 0) {
    ctx.report(
      `${schemaFn ?? prefix} declaration \`${bindingName}\`: ${prefix}.discriminatedUnion() needs at least one variant — dropping.`,
    )

    return null
  }
  const auxSchemas: ZodSchemaDefnIR[] = []
  const caseNames = new Set<string>()
  const variants: NonNullable<ZodSchemaDefnIR['discriminator']>['variants'] = []
  for (let i = 0; i < variantNodes.length; i++) {
    const variantNode = variantNodes[i]!
    if (variantNode.type !== 'CallExpression') {
      ctx.report(
        `${schemaFn ?? prefix} declaration \`${bindingName}\`: ${prefix}.discriminatedUnion() variant ${i} is not a ${prefix}.object() call — dropping.`,
      )

      return null
    }
    // Detect the literal value of the discriminator field BEFORE
    // synthesizing the aux schema — we need this for `case`-mapping.
    const literal = extractDiscriminatorLiteral(variantNode, discrField, prefix)
    if (literal === null) {
      ctx.report(
        `${schemaFn ?? prefix} declaration \`${bindingName}\`: ${prefix}.discriminatedUnion() variant ${i} doesn't expose ${prefix}.literal() at "${discrField}" — dropping.`,
      )

      return null
    }
    // The case is a Swift enum case and a Kotlin nested class: identifier-safe, not starting with a digit, not all
    // underscores (`_` is no Swift case name, and Kotlin reserves `_` / `__`, so an empty or all-symbol literal is
    // `Variant`), and unique among the variants (`a-b` and `a_b` are two literals but one sanitised name).
    const segment = typeNameSegment(literal)
    const caseName = uniqueTypeName(/^_*$/.test(segment) ? 'Variant' : /^[0-9]/.test(segment) ? `_${segment}` : segment, caseNames)
    const variantSchemaName = uniqueTypeName(`${bindingName}_${caseName}`, taken)
    const variantSchema = parseNestedObjectShape(
      variantNode,
      variantSchemaName,
      ctx,
      prefix,
      schemaFn,
      taken,
    )
    if (!variantSchema) {
      ctx.report(
        `${schemaFn ?? prefix} declaration \`${bindingName}\`: ${prefix}.discriminatedUnion() variant ${i} has an unparseable ${prefix}.object() shape — dropping.`,
      )

      return null
    }
    auxSchemas.push(variantSchema)
    variants.push({ literal, schemaName: variantSchemaName, caseName })
  }
  const result: ZodSchemaDefnIR = {
    bindingName,
    fields: [],
    discriminator: { field: discrField, variants },
  }
  if (auxSchemas.length > 0) result.auxSchemas = auxSchemas

  return result
}

/**
 * Gap 4 v3.3 — locate the discriminator field inside a variant's
 * `z.object({...})` shape and return its `z.literal()` value as a
 * string. Returns null when the field is missing OR its value isn't
 * a `<prefix>.literal('xxx')` call.
 */
function extractDiscriminatorLiteral(
  objectCallNode: AnyNode,
  discrField: string,
  prefix: string,
): string | null {
  if (objectCallNode.type !== 'CallExpression') return null
  const callee = objectCallNode.callee as AnyNode | undefined
  if (callee?.type !== 'MemberExpression') return null
  if (callee.object?.type !== 'Identifier') return null
  if ((callee.object.name as string) !== prefix) return null
  if (callee.property?.type !== 'Identifier') return null
  if ((callee.property.name as string) !== 'object') return null
  const shapeArg = (objectCallNode.arguments as AnyNode[] | undefined)?.[0]
  if (!shapeArg || shapeArg.type !== 'ObjectExpression') return null
  for (const prop of (shapeArg.properties as AnyNode[] | undefined) ?? []) {
    if (prop?.type !== 'Property' && prop?.type !== 'ObjectProperty') continue
    // A runtime computed key is skipped here; the variant's shape walker
    // names it. A literal discriminator elsewhere in the shape still wins.
    const fieldName = staticPropKey(prop)
    if (fieldName !== discrField) continue
    const value = prop.value as AnyNode | undefined
    if (value?.type !== 'CallExpression') return null
    const valCallee = value.callee as AnyNode | undefined
    if (valCallee?.type !== 'MemberExpression') return null
    if (valCallee.object?.type !== 'Identifier') return null
    if ((valCallee.object.name as string) !== prefix) return null
    if (valCallee.property?.type !== 'Identifier') return null
    if ((valCallee.property.name as string) !== 'literal') return null
    const litArg = (value.arguments as AnyNode[] | undefined)?.[0]
    if (
      !litArg ||
      litArg.type !== 'Literal' ||
      typeof litArg.value !== 'string'
    ) {
      return null
    }

    return litArg.value
  }

  return null
}

/**
 * A literal object shape none of whose fields lowered: a struct with NO fields, never a null.
 *
 * A null made the caller reproduce the whole declaration VERBATIM (`zodSchema(z.object({ … }))` in Swift and Kotlin,
 * which fail on `z`) under a warning that blamed the wrong thing ("the schema argument is not an inline literal").
 * An empty shape (`z.object({})`) accepts any object on the web, so the empty struct is its faithful lowering. A
 * shape whose every key was dropped is lowered the same way and says so BY NAME: each key was already reported, and
 * this names the consequence — the struct checks only that the input is an object.
 */
function emptySchema(label: string, bindingName: string, keys: readonly string[], ctx: ModuleParseContext): ZodSchemaDefnIR {
  if (keys.length > 0) {
    ctx.report(
      `${label}: every field was dropped (${keys.map((k) => `\`${k}\``).join(', ')}), so the native struct has NO ` +
        `fields — it checks only that the input is an object, and accepts on iOS/Android any value of ` +
        `${keys.length === 1 ? 'that field' : 'those fields'} the web rejects. Each field's own warning says why it ` +
        `was dropped; validate ${keys.length === 1 ? 'it' : 'them'} in a web-only helper or reshape the schema.`,
    )
  }

  return { bindingName, fields: [] }
}

/**
 * Shared parser body for Zod + Valibot recognition (the two
 * libraries use isomorphic `<prefix>.object({ field: <prefix>.X() })`
 * call shapes). ArkType's string-valued shape needs its own parser.
 */
export function tryNamespacedSchemaDefnFromTopLevel(
  node: AnyNode,
  ctx: ModuleParseContext,
  /**
   * The wrapper call the schema arrives inside (`zodSchema`, `valibotSchema`,
   * `arktypeSchema`), or NULL when the declaration is the namespaced call
   * itself. `@pyreon/validate`'s `s.object({ … })` needs no wrapper because it
   * already IS a Standard Schema; every other field-walking rule below is
   * identical, which is why this is a parameter rather than a second copy of
   * the walker.
   */
  schemaFn: string | null,
  prefix: string,
  libraryDisplay: string,
  /**
   * Every type name the schema tree has taken so far. A top-level call starts a fresh set; a nested object shares
   * its parent's, so a synthesized name is unique across the whole tree (see `uniqueTypeName`).
   */
  taken: Set<string> = new Set(),
): ZodSchemaDefnIR | null {
  let varDecl: AnyNode | null = null
  if (
    node.type === 'ExportNamedDeclaration' &&
    node.declaration?.type === 'VariableDeclaration'
  ) {
    varDecl = node.declaration
  } else if (node.type === 'VariableDeclaration') {
    varDecl = node
  }
  if (!varDecl) return null
  const declarators = varDecl.declarations as AnyNode[]
  if (declarators.length !== 1) return null
  const declarator = declarators[0]
  if (!declarator) return null
  if (declarator.id?.type !== 'Identifier') return null
  const bindingName = declarator.id.name as string
  taken.add(bindingName)

  const init = declarator.init as AnyNode | undefined
  if (init?.type !== 'CallExpression') return null

  let innerCall: AnyNode | undefined
  if (schemaFn === null) {
    // Wrapper-less form — the declaration IS `<prefix>.object({ … })`.
    innerCall = init
  } else {
    if (init.callee?.type !== 'Identifier') return null
    if ((init.callee.name as string) !== schemaFn) return null
    const args = (init.arguments as AnyNode[] | undefined) ?? []
    innerCall = args[0]
  }
  if (!innerCall || innerCall.type !== 'CallExpression') return null
  // innerCall.callee must be `<prefix>.object` MemberExpression.
  const innerCallee = innerCall.callee as AnyNode | undefined
  if (innerCallee?.type !== 'MemberExpression') return null
  if (innerCallee.object?.type !== 'Identifier') return null
  if ((innerCallee.object.name as string) !== prefix) return null
  if (innerCallee.property?.type !== 'Identifier') return null
  const innerCallMethod = innerCallee.property.name as string
  // Gap 4 v3.3 — discriminated union shape.
  if (innerCallMethod === 'discriminatedUnion') {
    return parseDiscriminatedUnion(
      innerCall,
      bindingName,
      ctx,
      prefix,
      schemaFn,
      taken,
    )
  }
  if (innerCallMethod !== 'object') return null

  const shapeArg = (innerCall.arguments as AnyNode[] | undefined)?.[0]
  if (!shapeArg || shapeArg.type !== 'ObjectExpression') {
    ctx.report(
      `${schemaFn ?? prefix} declaration \`${bindingName}\`: ${prefix}.object() argument must be a literal shape — v1 emit needs the literal { field: ${prefix}.X() } map. Falling back to silent-drop.`,
    )

    return null
  }

  // Gap 4 v3.2 — auxiliary schemas synthesized while walking this
  // shape (one per nested z.object). Each carries its OWN fields +
  // its OWN auxSchemas (recursive). The emitter will emit them all
  // ahead of the main schema.
  const auxSchemas: ZodSchemaDefnIR[] = []

  // Walk shape's properties; each value should be a <prefix>.X() call (possibly chained).
  const fields: ZodSchemaDefnIR['fields'] = []
  /** Every literal key of the shape, lowered or not — what a schema whose fields were ALL dropped names. */
  const keys: string[] = []
  for (const prop of (shapeArg.properties as AnyNode[] | undefined) ?? []) {
    if (prop?.type !== 'Property' && prop?.type !== 'ObjectProperty') continue
    if (hasDynamicKey(prop)) {
      warnDynamicKey(prop, `${schemaFn ?? prefix} declaration \`${bindingName}\`: ${prefix}.object() shape`, ctx)
      continue
    }
    const fieldName = staticPropKey(prop)
    if (!fieldName) continue
    keys.push(fieldName)

    // Walk the chain twice: once to find the BASE <prefix>.X() call,
    // and once (top-down) to collect constraint modifiers.
    // v2.2 — also collect `.optional()` / `.nullable()` flags.
    const fieldLabel = `${schemaFn ?? prefix} declaration \`${bindingName}\`: field \`${fieldName}\``
    const constraints: ZodFieldConstraints = {}
    let optional = false
    let integer = false
    let value = unwrapTypeLayers(prop.value as AnyNode | undefined) as AnyNode | undefined
    // First pass — collect modifiers from outermost call inward.
    let cursor: AnyNode | undefined = value
    while (cursor && cursor.type === 'CallExpression') {
      const callee = cursor.callee as AnyNode | undefined
      if (
        callee?.type === 'MemberExpression' &&
        callee.object?.type === 'CallExpression' &&
        callee.property?.type === 'Identifier'
      ) {
        const modName = callee.property.name as string
        const modArgs = (cursor.arguments as AnyNode[] | undefined) ?? []
        const firstArg = modArgs[0]
        if (modName === 'min') {
          const n = numericLiteral(firstArg)
          if (n !== undefined) constraints.min = n
          else noteUnreadableBound(modName, fieldLabel, ctx)
        } else if (modName === 'max') {
          const n = numericLiteral(firstArg)
          if (n !== undefined) constraints.max = n
          else noteUnreadableBound(modName, fieldLabel, ctx)
        } else if (modName === 'email') {
          const rule = emailRule(firstArg, schemaFn === null, `schema field \`${fieldName}\` .email()`, ctx)
          if (rule) constraints.email = rule
        } else if (modName === 'url') {
          const rule = urlRule(firstArg, schemaFn === null, `schema field \`${fieldName}\` .url()`, ctx)
          if (rule) constraints.url = rule
        } else if (modName === 'uuid') {
          constraints.uuid = true
        } else if (modName === 'regex') {
          const r = tryPortableRegexLiteral(firstArg, `schema field .regex()`, ctx)
          if (r) constraints.regex = r
        } else if (modName === 'optional' || modName === 'nullable') {
          // Gap 4 v2.2 — `.optional()` / `.nullable()` mark the field
          // nullable on native. parse() returns nil instead of throwing
          // when missing.
          optional = true
        } else if (modName === 'int') {
          // `number().int()` — the ONLY spelling that promises a whole
          // number. A bare `number()` accepts `1.5`.
          integer = true
        } else {
          noteDroppedModifier(modName, fieldLabel, ctx)
        }
        cursor = callee.object as AnyNode
        continue
      }
      break
    }
    value = cursor
    // value should now be a CallExpression whose callee is `<prefix>.X`.
    if (!value || value.type !== 'CallExpression') {
      ctx.report(
        `${schemaFn ?? prefix} declaration \`${bindingName}\`: field \`${fieldName}\` is not a ${prefix}.X() call — dropping.`,
      )
      continue
    }
    const baseCallee = value.callee as AnyNode | undefined
    if (
      baseCallee?.type !== 'MemberExpression' ||
      baseCallee.object?.type !== 'Identifier' ||
      (baseCallee.object.name as string) !== prefix ||
      baseCallee.property?.type !== 'Identifier'
    ) {
      ctx.report(
        `${schemaFn ?? prefix} declaration \`${bindingName}\`: field \`${fieldName}\` has unsupported shape (expected ${prefix}.string/${prefix}.number/${prefix}.boolean) — dropping.`,
      )
      continue
    }
    const method = baseCallee.property.name as string
    const hasConstraints = Object.keys(constraints).length > 0
    if (hasConstraints && method !== 'string' && method !== 'number') {
      ctx.report(
        `${fieldLabel}: ${Object.keys(constraints).map((c) => `.${c}()`).join(' / ')} on a ${prefix}.${method}() field is NOT enforced on iOS/Android — only string and number fields carry lowered constraints.`,
      )
    }
    if (method === 'string') {
      const entry: ZodSchemaDefnIR['fields'][number] = { name: fieldName, type: 'string' }
      if (hasConstraints) entry.constraints = constraints
      if (optional) entry.optional = true
      fields.push(entry)
    } else if (method === 'number') {
      const entry: ZodSchemaDefnIR['fields'][number] = { name: fieldName, type: 'number' }
      if (hasConstraints) entry.constraints = constraints
      if (optional) entry.optional = true
      if (integer) entry.integer = true
      fields.push(entry)
    } else if (method === 'boolean') {
      const entry: ZodSchemaDefnIR['fields'][number] = { name: fieldName, type: 'boolean' }
      if (optional) entry.optional = true
      fields.push(entry)
    } else if (method === 'literal') {
      // Gap 4 v3.3 — `z.literal('xxx')` used inside discriminated-union
      // variants as the discriminator field. Inferred type from the
      // literal's runtime type (string / number / boolean). The literal
      // value is enforced at the union-level switch (per-variant
      // parse() just type-checks the field, not the value).
      const litArg = (value.arguments as AnyNode[] | undefined)?.[0]
      let litType: ZodFieldType = 'string'
      if (litArg && litArg.type === 'Literal') {
        const v = litArg.value
        if (typeof v === 'number') litType = 'number'
        else if (typeof v === 'boolean') litType = 'boolean'
      }
      const entry: ZodSchemaDefnIR['fields'][number] = {
        name: fieldName,
        type: litType,
      }
      if (optional) entry.optional = true
      fields.push(entry)
    } else if (method === 'object') {
      // Gap 4 v3.2 — nested object field. Synthesize an auxiliary
      // schema named `<binding>_<field>` and reference it from the
      // field's type. The aux schema is added to `auxSchemas` so the
      // emitter renders it as its own struct/data class.
      const nested = parseNestedObjectShape(
        value,
        auxTypeName(bindingName, fieldName, '', taken),
        ctx,
        prefix,
        schemaFn,
        taken,
      )
      if (!nested) {
        ctx.report(
          `${schemaFn ?? prefix} declaration \`${bindingName}\`: field \`${fieldName}\` is a nested ${prefix}.object() but its shape isn't a literal — dropping field.`,
        )
        continue
      }
      auxSchemas.push(nested)
      const entry: ZodSchemaDefnIR['fields'][number] = {
        name: fieldName,
        type: { kind: 'object', schemaName: nested.bindingName },
      }
      if (optional) entry.optional = true
      fields.push(entry)
    } else if (method === 'array') {
      // Gap 4 v2.2 — `z.array(z.string())` etc.
      // Gap 4 v3 — element modifier chain for per-element constraints.
      // Gap 4 v3.2 — `z.array(z.object({...}))` synthesizes a nested
      // schema for the element type.
      const innerArg = (value.arguments as AnyNode[] | undefined)?.[0] as
        | AnyNode
        | undefined
      // First check: is the inner element itself a z.object literal?
      const innerObjectSchema = innerArg
        ? tryParseInnerObjectElement(
            innerArg,
            () => auxTypeName(bindingName, fieldName, '_Item', taken),
            ctx,
            prefix,
            schemaFn,
            taken,
          )
        : null
      if (innerObjectSchema) {
        auxSchemas.push(innerObjectSchema)
        const arrayType: Extract<ZodFieldType, { kind: 'array' }> = {
          kind: 'array',
          element: {
            kind: 'object',
            schemaName: innerObjectSchema.bindingName,
          },
        }
        const entry: ZodSchemaDefnIR['fields'][number] = {
          name: fieldName,
          type: arrayType,
        }
        if (optional) entry.optional = true
        fields.push(entry)
        continue
      }
      // Otherwise: primitive element (with possible per-element constraints)
      const inner = innerArg
        ? extractTypeAndConstraints(innerArg, prefix, ctx, schemaFn === null, `${fieldLabel} (array element)`)
        : null
      let innerType: 'string' | 'number' | 'boolean' | undefined
      if (inner) {
        if (inner.method === 'string') innerType = 'string'
        else if (inner.method === 'number') innerType = 'number'
        else if (inner.method === 'boolean') innerType = 'boolean'
      }
      if (!innerType) {
        ctx.report(
          `${schemaFn ?? prefix} declaration \`${bindingName}\`: field \`${fieldName}\` is ${prefix}.array() with an unsupported inner type — supported: ${prefix}.array(${prefix}.string/${prefix}.number/${prefix}.boolean) and ${prefix}.array(${prefix}.object(...)). Dropping field.`,
        )
        continue
      }
      const arrayType: Extract<ZodFieldType, { kind: 'array' }> = {
        kind: 'array',
        element: innerType,
      }
      if (inner && Object.keys(inner.constraints).length > 0) {
        arrayType.elementConstraints = inner.constraints
      }
      if (inner?.integer === true && innerType === 'number') arrayType.elementInteger = true
      const entry: ZodSchemaDefnIR['fields'][number] = {
        name: fieldName,
        type: arrayType,
      }
      if (optional) entry.optional = true
      fields.push(entry)
    } else if (method === 'record') {
      const recordType = parseRecordField(value, fieldLabel, prefix, ctx, {
        objectValue: (arg) =>
          tryParseInnerObjectElement(arg, () => auxTypeName(bindingName, fieldName, '_Value', taken), ctx, prefix, schemaFn, taken),
        primitiveValue: (arg, label) => extractTypeAndConstraints(arg, prefix, ctx, schemaFn === null, label),
        auxSchemas,
      })
      if (!recordType) continue
      const entry: ZodSchemaDefnIR['fields'][number] = { name: fieldName, type: recordType }
      if (optional) entry.optional = true
      fields.push(entry)
    } else {
      ctx.report(
        `${schemaFn ?? prefix} declaration \`${bindingName}\`: field \`${fieldName}\` uses unsupported ${prefix}.${method}() — supported: ${prefix}.string / ${prefix}.number / ${prefix}.boolean / ${prefix}.array / ${prefix}.record / ${prefix}.object. Dropping field.`,
      )
    }
    void libraryDisplay
  }

  if (fields.length === 0) return emptySchema(`${schemaFn ?? prefix} declaration \`${bindingName}\``, bindingName, keys, ctx)

  const result: ZodSchemaDefnIR = { bindingName, fields }
  if (auxSchemas.length > 0) result.auxSchemas = auxSchemas

  return result
}

/**
 * Gap 4 follow-up — `@pyreon/validation` Zod-schema v1 recognizer.
 * Matches the shape:
 *
 *   const userSchema = zodSchema(z.object({
 *     name: z.string(),
 *     age: z.number(),
 *     active: z.boolean(),
 *   }))
 *
 * Walks the call tree manually:
 *   - top: CallExpression callee Identifier `zodSchema`
 *   - arg[0]: CallExpression callee MemberExpression `z.object`
 *   - arg[0].arg[0]: ObjectExpression with z.string()/z.number()/z.boolean() values
 *
 * Schema modifier chains (`z.string().min(2).email()`) are unwrapped
 * at the head of the chain — we look for the BASE z.X() call.
 */
export function tryZodSchemaDefnFromTopLevel(
  node: AnyNode,
  ctx: ModuleParseContext,
): ZodSchemaDefnIR | null {
  return tryNamespacedSchemaDefnFromTopLevel(
    node,
    ctx,
    'zodSchema',
    'z',
    'zod',
  )
}

/**
 * Gap 4 follow-up — `@pyreon/validation` Valibot-schema v1 recognizer.
 * Same parser shape as Zod (`v.object({ field: v.X() })`) with the
 * `v` prefix instead. Matches:
 *
 *   const userSchema = valibotSchema(
 *     v.object({ name: v.string(), age: v.number() }),
 *     safeParse,
 *   )
 *
 * The 2nd `safeParse` arg is discarded — it's the runtime parse fn
 * used by the duck-typed Standard Schema wrapper, irrelevant on
 * native. v1 emits SHAPE only.
 */
export function tryValibotSchemaDefnFromTopLevel(
  node: AnyNode,
  ctx: ModuleParseContext,
): ZodSchemaDefnIR | null {
  return tryNamespacedSchemaDefnFromTopLevel(
    node,
    ctx,
    'valibotSchema',
    'v',
    'valibot',
  )
}

/**
 * Gap 4 follow-up — `@pyreon/validation` ArkType-schema v1 recognizer.
 * ArkType uses STRING-VALUED type names instead of call-expression
 * field types (very different from Zod/Valibot):
 *
 *   const userSchema = arktypeSchema(type({
 *     name: 'string',
 *     age: 'number',
 *     active: 'boolean',
 *   }))
 *
 * Walks:
 *   - top: CallExpression callee Identifier `arktypeSchema`
 *   - arg[0]: CallExpression callee Identifier `type`
 *   - arg[0].arg[0]: ObjectExpression with string-literal values
 */
export function tryArktypeSchemaDefnFromTopLevel(
  node: AnyNode,
  ctx: ModuleParseContext,
): ZodSchemaDefnIR | null {
  let varDecl: AnyNode | null = null
  if (
    node.type === 'ExportNamedDeclaration' &&
    node.declaration?.type === 'VariableDeclaration'
  ) {
    varDecl = node.declaration
  } else if (node.type === 'VariableDeclaration') {
    varDecl = node
  }
  if (!varDecl) return null
  const declarators = varDecl.declarations as AnyNode[]
  if (declarators.length !== 1) return null
  const declarator = declarators[0]
  if (!declarator) return null
  if (declarator.id?.type !== 'Identifier') return null
  const bindingName = declarator.id.name as string

  const init = declarator.init as AnyNode | undefined
  if (init?.type !== 'CallExpression') return null
  if (init.callee?.type !== 'Identifier') return null
  if ((init.callee.name as string) !== 'arktypeSchema') return null

  const args = (init.arguments as AnyNode[] | undefined) ?? []
  const innerCall = args[0]
  if (!innerCall || innerCall.type !== 'CallExpression') return null
  const innerCallee = innerCall.callee as AnyNode | undefined
  if (innerCallee?.type !== 'Identifier') return null
  if ((innerCallee.name as string) !== 'type') return null

  const shapeArg = (innerCall.arguments as AnyNode[] | undefined)?.[0]
  if (!shapeArg || shapeArg.type !== 'ObjectExpression') {
    ctx.report(
      `arktypeSchema declaration \`${bindingName}\`: type() argument must be a literal shape. Falling back to silent-drop.`,
    )

    return null
  }

  const fields: ZodSchemaDefnIR['fields'] = []
  const keys: string[] = []
  for (const prop of (shapeArg.properties as AnyNode[] | undefined) ?? []) {
    if (prop?.type !== 'Property' && prop?.type !== 'ObjectProperty') continue
    if (hasDynamicKey(prop)) {
      warnDynamicKey(prop, `arktypeSchema declaration \`${bindingName}\`: type() shape`, ctx)
      continue
    }
    const fieldName = staticPropKey(prop)
    if (!fieldName) continue
    keys.push(fieldName)
    const value = unwrapTypeLayers(prop.value as AnyNode | undefined)
    if (value?.type !== 'Literal' || typeof value.value !== 'string') {
      ctx.report(
        `arktypeSchema declaration \`${bindingName}\`: field \`${fieldName}\` is not a string-literal type — v1 supports 'string' | 'number' | 'boolean' literals. Dropping.`,
      )
      continue
    }
    const t = value.value
    if (t === 'string') {
      fields.push({ name: fieldName, type: 'string' })
    } else if (t === 'number') {
      fields.push({ name: fieldName, type: 'number' })
    } else if (t === 'boolean') {
      fields.push({ name: fieldName, type: 'boolean' })
    } else {
      ctx.report(
        `arktypeSchema declaration \`${bindingName}\`: field \`${fieldName}\` has unsupported type '${t}' — v1 supports 'string' | 'number' | 'boolean'. Dropping.`,
      )
    }
  }

  if (fields.length === 0) return emptySchema(`arktypeSchema declaration \`${bindingName}\``, bindingName, keys, ctx)

  return { bindingName, fields }
}

/**
 * Warn when a `@pyreon/validation` adapter call reaches the emit un-lowered.
 *
 * Pure and total over the three adapters: anything not matched by the inline
 * recognizers reaches here, so a new adapter is caught by adding its name to
 * the set rather than by remembering to warn at a new call site.
 */
export const SCHEMA_ADAPTERS: ReadonlySet<string> = new Set(['zodSchema', 'valibotSchema', 'arktypeSchema'])

export function warnUnloweredSchemaAdapter(node: AnyNode, ctx: ModuleParseContext): void {
  const varDecl =
    node.type === 'ExportNamedDeclaration' && node.declaration?.type === 'VariableDeclaration'
      ? node.declaration
      : node.type === 'VariableDeclaration'
        ? node
        : null
  if (!varDecl) return
  const declarators = (varDecl.declarations as AnyNode[] | undefined) ?? []
  if (declarators.length !== 1) return
  const d = declarators[0]
  if (!d || d.id?.type !== 'Identifier') return
  const init = d.init as AnyNode | undefined
  if (init?.type !== 'CallExpression' || init.callee?.type !== 'Identifier') return
  const adapter = init.callee.name as string
  if (!SCHEMA_ADAPTERS.has(adapter)) return
  // `zodSchema(z.object({…}).refine(…))`: the shape IS inline, but an object-level modifier wraps it, and the walker
  // reads the bare `z.object(…)` call. Say which modifier, rather than the misleading "not an inline literal".
  const arg = (init.arguments as AnyNode[] | undefined)?.[0]
  const wrap = arg?.type === 'CallExpression' ? (arg.callee as AnyNode) : undefined
  if (
    wrap?.type === 'MemberExpression' &&
    !wrap.computed &&
    wrap.object?.type === 'CallExpression' &&
    wrap.property?.type === 'Identifier'
  ) {
    ctx.report(
      `\`${adapter}\` declaration \`${d.id.name as string}\`: the object-level \`.${wrap.property.name as string}()\` ` +
        `wrapping the schema is not lowered, so no native struct is synthesized and the call is reproduced VERBATIM — ` +
        `the native build then fails on a symbol that exists only in JS. Remove the object-level modifier ` +
        `(\`${adapter}(z.object({ … }))\`) and enforce that rule in a web-only helper, or validate per field.`,
    )

    return
  }
  ctx.report(
    `\`${adapter}\` declaration \`${d.id.name as string}\`: the schema argument is not an inline ` +
      `literal, so no native struct is synthesized and the call is reproduced VERBATIM — the native ` +
      `build then fails on a symbol that exists only in JS (\`cannot find 'z' in scope\` / ` +
      `\`unresolved reference\`). Inline the schema at the call site ` +
      `(\`${adapter}(z.object({ … }))\`) so it can be lowered.`,
  )
}

