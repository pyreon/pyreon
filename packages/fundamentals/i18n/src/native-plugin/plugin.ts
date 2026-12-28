// How `@pyreon/i18n` crosses to native: `const i18n = createI18n({ locale, messages, fallbackLocale? })`
// (from `@pyreon/i18n/core`) becomes the `PyreonI18n` reactive container both runtimes ship — an `@State` on
// SwiftUI, a `remember {}` on Compose — seeded with the literal locale and message table. `i18n.t(key)` flows
// through unchanged because the runtime container defines it. Two shapes need a lowering: the interpolating
// two-argument `t(key, { count })`, because the generic object-literal emit builds a struct (or a one-field
// labelled tuple, a Swift PARSE error) where the runtime takes a dictionary; and the signal READ
// `i18n.locale()`, because the runtime's `locale` is a property, not a function. The WRITE
// `i18n.locale.set('de')` already emits as `i18n.locale = "de"`, which the runtime's settable property takes.
//
// The runtimes resolve CLDR plural categories (`zero`/`one`/`two`/`few`/`many`/`other`, then `_other`, then the
// bare key) from a baked CLDR rule table, and the active locale is writable: `i18n.locale.set('pl')` already
// lowers to the property write `i18n.locale = "pl"` through the generic signal-write path, and the READ
// `i18n.locale()` lowers here to the property `i18n.locale` (a call would not compile — it is a property on both
// runtimes).
//
// Scope: string keys and string values. Async loaders, nested message objects, `context` variants, custom
// `pluralRules` and namespaces are out of scope; top-level dotted keys are kept verbatim
// (`{ 'section.title': 'Report' }`).

import {
  interpolandAbsentSpelling,
  isObjectValue,
  staticPropKey,
  unwrapTypeLayers,
  writtenNil,
  type CallRecognizer,
  type CompilerPlugin,
  type DeclEmitter,
  type ExprIR,
  type ExtDecl,
  type ExtPayload,
  type FunctionLowering,
  type ParseContext,
  type ReceiverLowering,
  type ReceiverSite,
  type TypeIR,
} from '@pyreon/native-compiler/plugin-api'
import { i18nStubs } from './stubs'

// biome-ignore lint/suspicious/noExplicitAny: ESTree nodes are read structurally, as in the compiler.
type AnyNode = any

const I18N_TYPE = 'i18n'
export const I18N_PLUGIN_NAME = '@pyreon/i18n'

/** `locale: matchLocale(preferredLocales(), ['en', 'cs'], 'en')` with every argument read at compile time. */
interface LocaleMatchPayload {
  /** `null` for `preferredLocales()` (the device list), else the literal list. */
  readonly requested: readonly string[] | null
  readonly supported: readonly string[]
  readonly defaultLocale: string
}

interface I18nPayload {
  /** The literal locale, or `''` when {@link localeMatch} chooses it on the device instead. */
  readonly locale: string
  /** The starting locale chosen on the device. */
  readonly localeMatch?: LocaleMatchPayload
  readonly messages: Readonly<Record<string, Readonly<Record<string, string>>>>
  readonly fallbackLocale?: string
}

const payloadOf = (decl: ExtDecl): I18nPayload => decl.payload as unknown as I18nPayload

/**
 * Reads the literal `locale`, the literal `messages` map (locale → key → value) and the optional
 * `fallbackLocale`. A module-scope `const` naming the locale resolves (a default named once and shared is
 * ordinary). A config that is not a literal reports why and DECLINES, so the declaration falls through to the
 * parser's remaining chain exactly as it did when this lived in the compiler.
 */
const recognizeI18n: CallRecognizer = (_call, ctx) => {
  const name = ctx.declName
  const configArg = ctx.args[0] as AnyNode | undefined
  if (!configArg || configArg.type !== 'ObjectExpression') {
    ctx.report(
      `createI18n declaration \`${name}\`: config argument is not an object literal — emit needs the literal { locale, messages, fallbackLocale? } shape. Falling back to silent-drop.`,
    )

    return undefined
  }

  let locale: string | undefined
  let localeMatch: LocaleMatchPayload | undefined
  let fallbackLocale: string | undefined
  let messagesNode: AnyNode | undefined
  for (const prop of (configArg.properties as AnyNode[] | undefined) ?? []) {
    if (prop?.type !== 'Property' && prop?.type !== 'ObjectProperty') continue
    if (ctx.hasDynamicKey(prop)) {
      ctx.warnDynamicKey(prop, `createI18n declaration \`${name}\`: config`)
      continue
    }
    const keyName = staticPropKey(prop)
    if (!keyName) continue
    const valueNode = unwrapTypeLayers(prop.value as AnyNode | undefined)
    if (keyName === 'locale') {
      locale = ctx.staticString(valueNode) ?? undefined
      if (locale === undefined) {
        const device = deviceLocale(valueNode, ctx)
        // A `matchLocale(…)` whose arguments cannot be read here already reported why; do not add the generic warning.
        if (device === 'reported') return undefined
        localeMatch = device
      }
    } else if (keyName === 'fallbackLocale') {
      fallbackLocale = ctx.staticString(valueNode) ?? undefined
    } else if (keyName === 'messages') {
      messagesNode = valueNode
    } else {
      // `loader`, `onMissingKey`, `pluralRules`, … used to vanish with no word.
      ctx.report(
        `createI18n declaration \`${name}\`: option \`${keyName}\` has no native lowering and is IGNORED on iOS and Android — only locale, fallbackLocale and literal messages lower (a namespace loader never runs natively).`,
      )
    }
  }

  if (!locale && !localeMatch) {
    ctx.report(
      `createI18n declaration \`${name}\`: \`locale\` field is missing or not a string literal — required to seed PyreonI18n. A bound signal (\`locale: routeLocale\`) is web-only: pass a literal tag or \`matchLocale(preferredLocales(), [...], 'en')\` in the native source. Falling back to silent-drop.`,
    )

    return undefined
  }
  if (!messagesNode || messagesNode.type !== 'ObjectExpression') {
    ctx.report(
      `createI18n declaration \`${name}\`: \`messages\` field is missing or not an object literal — required to bake the translation table. Falling back to silent-drop.`,
    )

    return undefined
  }

  // `messages: { en: { hello: 'Hi', nav: { home: 'Home' } } }` into one flat record per locale. A NESTED group is
  // flattened to dotted keys (`nav.home`), the path the web's `t('nav.home')` resolves; it used to be dropped with no
  // word, so `t('nav.home')` printed the key on native. A value that is not a string literal is named and skipped.
  const messages: Record<string, Record<string, string>> = {}
  for (const localeProp of (messagesNode.properties as AnyNode[] | undefined) ?? []) {
    if (localeProp?.type !== 'Property' && localeProp?.type !== 'ObjectProperty') continue
    if (ctx.hasDynamicKey(localeProp)) {
      ctx.warnDynamicKey(localeProp, `createI18n declaration \`${name}\`: messages`)
      continue
    }
    const locName = staticPropKey(localeProp)
    if (!locName) continue
    const dict = unwrapTypeLayers(localeProp.value as AnyNode | undefined)
    messages[locName] = {}
    if (dict?.type !== 'ObjectExpression') continue
    const flatten = (group: AnyNode, prefix: string): void => {
      for (const entry of (group.properties as AnyNode[] | undefined) ?? []) {
        if (entry?.type !== 'Property' && entry?.type !== 'ObjectProperty') {
          ctx.report(
            `createI18n declaration \`${name}\`: messages \`${locName}\`${prefix === '' ? '' : ` \`${prefix.slice(0, -1)}\``} contains a spread, which cannot be read at compile time — those keys are MISSING on iOS and Android.`,
          )
          continue
        }
        if (ctx.hasDynamicKey(entry)) {
          ctx.warnDynamicKey(entry, `createI18n declaration \`${name}\`: messages \`${locName}\``)
          continue
        }
        const key = staticPropKey(entry)
        if (!key) continue
        const value = unwrapTypeLayers(entry.value as AnyNode | undefined)
        if (value?.type === 'Literal' && typeof value.value === 'string') {
          messages[locName]![prefix + key] = value.value
        } else if (value?.type === 'ObjectExpression') {
          flatten(value, `${prefix}${key}.`)
        } else {
          ctx.report(
            `createI18n declaration \`${name}\`: message \`${locName}.${prefix}${key}\` is not a string literal (${value?.type ?? 'nothing'}) — it is MISSING on iOS and Android, where t('${prefix}${key}') prints the key.`,
          )
        }
      }
    }
    flatten(dict, '')
  }

  const seed = localeMatch === undefined ? { locale: locale! } : { locale: '', localeMatch: localeMatch as unknown as ExtPayload }

  return { type: I18N_TYPE, payload: fallbackLocale === undefined ? { ...seed, messages } : { ...seed, messages, fallbackLocale } }
}

/**
 * `locale: matchLocale(requested, supported, defaultLocale)` — the starting locale picked from the device's list.
 *
 * The seed lands in a position that cannot see the component: a Swift `@State` STORED-PROPERTY initializer, which runs
 * before the view exists and so cannot read a prop, a signal, a body-local `let` or a component helper (swiftc: "cannot
 * find 'supported' in scope"). Compose's `remember {}` could, which is how a component-local list compiled on Android
 * and failed only on iOS. So every argument is read at COMPILE time and the seed is emitted from the values, valid in
 * both positions: `requested` is `preferredLocales()` or a list of strings, `supported` a list of strings,
 * `defaultLocale` a string — each written inline or as a `const` (module-level or in the component) holding one.
 * Anything else (a prop, a signal read, a call) is reported by name and the declaration declines, on BOTH targets.
 *
 * The callee is matched by its CLAIMED binding (the IR names it so), so an aliased import still matches and a
 * same-named user function (renamed `matchLocale_` by the hook-binding pass) does not: `undefined` lets the caller
 * report its generic "not a string literal" warning.
 */
function deviceLocale(node: AnyNode, ctx: ParseContext): LocaleMatchPayload | 'reported' | undefined {
  if (node?.type !== 'CallExpression') return undefined
  const ir = ctx.expr(node)
  if (ir.kind !== 'call' || ir.callee.kind !== 'identifier' || ir.callee.name !== 'matchLocale') {
    // Any other call — the file's own `matchLocale` (renamed `matchLocale_` by the hook-binding pass), a helper, a
    // signal read — runs on the web but has no value the seed position can hold. Name it.
    ctx.report(
      `createI18n declaration \`${ctx.declName}\`: \`locale\` is ${describeArg(node)}, which is not @pyreon/i18n's matchLocale — the only call that can seed PyreonI18n (with a literal or a const holding one). It is not lowered on either target. Import matchLocale from '@pyreon/i18n', or pass a literal locale and switch later with i18n.locale.set(…).`,
    )

    return 'reported'
  }
  const args = (node.arguments as AnyNode[] | undefined) ?? []
  const unreadable = (index: number, what: string): 'reported' => {
    ctx.report(
      `createI18n declaration \`${ctx.declName}\`: \`locale: matchLocale(…)\` needs ${what}, and ${describeArg(args[index])} is not one the compiler can read. ` +
        'iOS seeds PyreonI18n in a stored-property initializer, which cannot see component props, signals, body locals or calls, so this would not compile there; it is not lowered on either target. ' +
        "Write the value inline or as a const holding a literal (the requested list may also be preferredLocales()), or start from a literal locale and pick the match later with i18n.locale.set(matchLocale(…)).",
    )

    return 'reported'
  }
  if (args.length !== 3) {
    ctx.report(
      `createI18n declaration \`${ctx.declName}\`: \`locale: matchLocale(…)\` takes (requested, supported, defaultLocale) — ${args.length} argument(s) given. It is not lowered on either target.`,
    )

    return 'reported'
  }
  const requestedNode = ctx.unwrap(ctx.resolveStatic(ctx.unwrap(args[0])))
  let requested: readonly string[] | null | undefined
  if (requestedNode?.type === 'CallExpression') {
    const call = ctx.expr(requestedNode)
    if (call.kind === 'call' && call.callee.kind === 'identifier' && call.callee.name === 'preferredLocales' && call.args.length === 0) {
      requested = null
    }
  } else {
    requested = staticStrings(requestedNode, ctx)
  }
  if (requested === undefined) return unreadable(0, 'its requested list (argument 1) to be preferredLocales() or a list of strings')
  const supported = staticStrings(ctx.unwrap(ctx.resolveStatic(ctx.unwrap(args[1]))), ctx)
  if (supported === undefined) return unreadable(1, 'its supported list (argument 2) to be a list of strings')
  const defaultLocale = ctx.staticString(ctx.unwrap(ctx.resolveStatic(ctx.unwrap(args[2]))) ?? null)
  if (defaultLocale === null) return unreadable(2, 'its default locale (argument 3) to be a string')

  return { requested, supported, defaultLocale }
}

/** An array literal whose every element is a string the compiler can read, else `undefined`. */
function staticStrings(node: AnyNode, ctx: ParseContext): string[] | undefined {
  if (node?.type !== 'ArrayExpression') return undefined
  const out: string[] = []
  for (const element of (node.elements as AnyNode[] | undefined) ?? []) {
    const value = element === null ? null : ctx.staticString(ctx.unwrap(ctx.resolveStatic(ctx.unwrap(element))) ?? null)
    if (value === null) return undefined
    out.push(value)
  }

  return out
}

/** How a warning names an argument: `` `supported` ``, `` `props.list` ``, `` `getList()` ``. */
function describeArg(node: AnyNode): string {
  const name = (n: AnyNode): string | undefined =>
    n?.type === 'Identifier'
      ? (n.name as string)
      : n?.type === 'MemberExpression' && !n.computed
        ? (() => {
            const object = name(n.object)
            return object === undefined ? undefined : `${object}.${n.property?.name as string}`
          })()
        : n?.type === 'CallExpression'
          ? (() => {
              const callee = name(n.callee)
              return callee === undefined ? undefined : `${callee}(…)`
            })()
          : undefined
  const written = name(unwrapTypeLayers(node))

  return written === undefined ? `the ${String(node?.type ?? 'missing')} given` : `\`${written}\``
}

/** The seed expression: `PyreonLocales.match(PyreonLocales.preferred(), ["en", "cs"], "en")` from the read values. */
function localeMatchSeed(m: LocaleMatchPayload, lit: (value: string) => string, list: (items: string) => string): string {
  const strings = (values: readonly string[]) => list(values.map(lit).join(', '))
  const requested = m.requested === null ? 'PyreonLocales.preferred()' : strings(m.requested)

  return `PyreonLocales.match(${requested}, ${strings(m.supported)}, ${lit(m.defaultLocale)})`
}

const i18nDecl: DeclEmitter = {
  // The declaration was a closed `i18n` compiler kind before it moved here; the struct names the compiler
  // derives from a declaration's shape hash it under that name, so emitted names did not move.
  legacyKind: I18N_TYPE,
  swift(decl, ctx) {
    const { locale, localeMatch, messages, fallbackLocale } = payloadOf(decl)
    const lit = ctx.stringLiteral
    const entries = Object.entries(messages)
      .map(([loc, kv]) => {
        const inner = Object.entries(kv)
          .map(([k, v]) => `${lit(k)}: ${lit(v)}`)
          .join(', ')

        return `${lit(loc)}: ${inner === '' ? '[:]' : `[${inner}]`}`
      })
      .join(', ')
    const fallback = fallbackLocale !== undefined ? `, fallbackLocale: ${lit(fallbackLocale)}` : ''

    const seed = localeMatch === undefined ? lit(locale) : localeMatchSeed(localeMatch, lit, (items) => `[${items}]`)

    return `@State private var ${ctx.ident(decl.name)} = PyreonI18n(locale: ${seed}, messages: ${entries === '' ? '[:]' : `[${entries}]`}${fallback})`
  },
  kotlin(decl, ctx) {
    const { locale, localeMatch, messages, fallbackLocale } = payloadOf(decl)
    const lit = ctx.stringLiteral
    const entries = Object.entries(messages)
      .map(([loc, kv]) => {
        const inner = Object.entries(kv)
          .map(([k, v]) => `${lit(k)} to ${lit(v)}`)
          .join(', ')

        return `${lit(loc)} to ${inner === '' ? 'mapOf()' : `mapOf(${inner})`}`
      })
      .join(', ')
    const fallback = fallbackLocale !== undefined ? `, fallbackLocale = ${lit(fallbackLocale)}` : ''

    const seed = localeMatch === undefined ? lit(locale) : localeMatchSeed(localeMatch, lit, (items) => `listOf(${items})`)

    return `val ${ctx.ident(decl.name)} = remember { PyreonI18n(initialLocale = ${seed}, messages = ${entries === '' ? 'mapOf()' : `mapOf(${entries})`}${fallback}) }`
  },
}

type ObjectExpr = Extract<ExprIR, { kind: 'object' }>

/** What the lowering of a `t()` call asks the emitter. */
interface ValueContext {
  ident(name: string): string
  expr(e: ExprIR): string
  asString(e: ExprIR): string
  stringLiteral(value: string): string
  inferType(e: ExprIR): TypeIR
  rowFields(element: TypeIR): readonly { name: string; type: TypeIR }[]
}

/** How a target writes the values. */
interface ValueSpelling {
  entry(name: string, value: string): string
  dictionary(entries: string): string
  /** The third argument: the names whose nil is an `undefined`. */
  undefined(names: string): string
  /** `use` of what `emitted` holds, and nil when it is nil. */
  whenPresent(emitted: string, use: (value: string) => string): string
  /** The runtime's `JSON.stringify`. */
  readonly stringify: string
}

const withoutNils = (t: TypeIR): TypeIR => {
  if (t.kind !== 'union') return t
  const branches = t.branches.filter((b) => b.kind !== 'null' && b.kind !== 'undefined')

  return branches.length === 1 ? branches[0]! : { ...t, branches }
}

/**
 * A value as the runtime takes it. A string, a number and a boolean go as they are, and a nil stays one. What the web writes
 * as JSON (a list, an object, a `Date`) is written as JSON here, where its type is known, and a string union as its string.
 */
function valueText(e: ExprIR, ctx: ValueContext, spelling: ValueSpelling, nil: 'undefined' | 'null' | null): string {
  if (e.kind === 'object') return ctx.expr({ kind: 'json-stringify', arg: e })
  // An empty list has no element type to encode.
  if (e.kind === 'array' && e.elements.length === 0) return ctx.stringLiteral('[]')
  const type = withoutNils(ctx.inferType(e))
  // A `Date` is its milliseconds natively; its JSON is the text of `toISOString()`.
  const isDate = type.kind === 'number' && type.date === true
  const toJson = (value: string): string => `${spelling.stringify}(${isDate ? `pyreonDateISO(${value})` : value})`
  if (isDate || type.kind === 'array' || type.kind === 'map' || isObjectValue(type, ctx)) {
    return nil === null ? toJson(ctx.expr(e)) : spelling.whenPresent(ctx.expr(e), toJson)
  }

  return ctx.asString(e)
}

/** The nil a value can be: the one that is written, or the one its type has. */
function nilOf(e: ExprIR, ctx: ValueContext): 'undefined' | 'null' | null {
  if (e.kind === 'paren') return nilOf(e.inner, ctx)
  // The branches differ (`flag ? nick : 'you'`), so the whole has no type: ask each of them.
  if (e.kind === 'ternary' && ctx.inferType(e).kind === 'unknown') {
    const nils = [nilOf(e.then, ctx), nilOf(e.otherwise, ctx)].filter((nil) => nil !== null)
    const branches = nils.map((kind) => ({ kind }))

    return interpolandAbsentSpelling(e, () => ({ kind: 'union', branches }))
  }

  return writtenNil(e, ctx.inferType) === 'undefined' ? 'undefined' : interpolandAbsentSpelling(e, ctx.inferType)
}

/**
 * `i18n.t('items', { count: n() })` — the VALUES argument is an object literal the runtime takes as a
 * dictionary (`t(_:_:[String: …])` / `t(key, Map<String, Any?>)`). The general object-literal emit would
 * build a struct, or a labelled tuple (a single-field one is a Swift PARSE error), in this call position.
 * `t(key)` flows through unchanged; the `locale()` read is {@link localeRead}.
 */
function interpolatedT(site: ReceiverSite, ctx: ValueContext, spelling: ValueSpelling): string | undefined {
  if (site.kind !== 'call') return undefined
  const { callee, args } = site.expr
  if (
    callee.kind !== 'member' ||
    callee.property !== 't' ||
    callee.object.kind !== 'identifier' ||
    callee.object.name !== site.receiver.name ||
    args.length !== 2 ||
    args[1]!.kind !== 'object' ||
    (args[1]! as ObjectExpr).spreads !== undefined
  ) {
    return undefined
  }
  const keyArg = ctx.expr(args[0]!)
  const fields = (args[1]! as ObjectExpr).fields.map(({ name, value }) => ({
    name: ctx.stringLiteral(name),
    value,
    nil: nilOf(value, ctx),
  }))
  const entries = fields.map(({ name, value, nil }) => spelling.entry(name, valueText(value, ctx, spelling, nil))).join(', ')
  const unset = fields.filter(({ nil }) => nil === 'undefined').map(({ name }) => name)
  const last = unset.length === 0 ? '' : `, ${spelling.undefined(unset.join(', '))}`

  return `${ctx.ident(callee.object.name)}.t(${keyArg}, ${spelling.dictionary(entries)}${last})`
}

/**
 * `i18n.locale()` — on the web `locale` is a signal, so it is read by calling it. Natively it is a property of
 * the container, and the verbatim call does not compile on either target (Swift cannot call a `String`; Kotlin
 * reports "expression 'locale' cannot be invoked as a function").
 */
function localeRead(site: ReceiverSite, ctx: { ident(name: string): string }): string | undefined {
  if (site.kind !== 'call') return undefined
  const { callee, args } = site.expr
  if (
    callee.kind !== 'member' ||
    callee.property !== 'locale' ||
    callee.object.kind !== 'identifier' ||
    callee.object.name !== site.receiver.name ||
    args.length !== 0
  ) {
    return undefined
  }

  return `${ctx.ident(callee.object.name)}.locale`
}

/** `a.b` takes `.map` and `?.let` as it is; anything else in parentheses. */
const receiver = (emitted: string): string => (/^[\w.`]+$/.test(emitted) ? emitted : `(${emitted})`)

const SWIFT_VALUES: ValueSpelling = {
  entry: (name, value) => `${name}: ${value}`,
  dictionary: (entries) => `[${entries === '' ? ':' : entries}]`,
  undefined: (names) => `undefined: [${names}]`,
  whenPresent: (emitted, use) => `${receiver(emitted)}.map { ${use('$0')} }`,
  stringify: 'PyreonJSON.stringify',
}

const KOTLIN_VALUES: ValueSpelling = {
  entry: (name, value) => `${name} to ${value}`,
  dictionary: (entries) => `mapOf(${entries})`,
  undefined: (names) => `undefined = setOf(${names})`,
  whenPresent: (emitted, use) => `${receiver(emitted)}?.let { ${use('it')} }`,
  stringify: 'PyreonJson.stringify',
}

const i18nReceiver: ReceiverLowering = {
  swift: { expr: (site, ctx) => localeRead(site, ctx) ?? interpolatedT(site, ctx, SWIFT_VALUES) },
  kotlin: { expr: (site, ctx) => localeRead(site, ctx) ?? interpolatedT(site, ctx, KOTLIN_VALUES) },
}

/**
 * `matchLocale` arguments, each read as the String / list of Strings it is on the web (`ctx.asString`). A string-union
 * list (`const LANGS: Lang[]`) or default is an enum natively; the runtime takes Strings, so such an argument becomes
 * the union's ORIGINAL member strings (literals when known at compile time, else read off the enum by the compiler),
 * never the enum. A plain-string argument is emitted as written.
 */
function matchArgs(args: readonly ExprIR[], ctx: { asString(e: ExprIR): string }): string {
  return args.map((a) => ctx.asString(a)).join(', ')
}

/**
 * `preferredLocales()` and `matchLocale(requested, supported, default)` lower to the co-located `PyreonLocales`
 * runtime on both targets (`native/{swift,kotlin}`), a line-for-line port of `src/locale-match.ts`. `matchLocale`
 * returns a String on every target, as on the web, whatever its arguments are typed as (`matchArgs`).
 */
const localeFunctions: Record<string, FunctionLowering> = {
  preferredLocales: {
    returns: { kind: 'array', element: { kind: 'string' } },
    swift: (site) => (site.args.length === 0 ? 'PyreonLocales.preferred()' : undefined),
    kotlin: (site) => (site.args.length === 0 ? 'PyreonLocales.preferred()' : undefined),
  },
  matchLocale: {
    returns: { kind: 'string' },
    swift: (site, ctx) => (site.args.length === 3 ? `PyreonLocales.match(${matchArgs(site.args, ctx)})` : undefined),
    kotlin: (site, ctx) => (site.args.length === 3 ? `PyreonLocales.match(${matchArgs(site.args, ctx)})` : undefined),
  },
}

/**
 * The `@pyreon/i18n` native plugin. Shipped by `@pyreon/i18n` itself and discovered from its manifest
 * (`pyreon.native.plugin`) when a source file imports the package.
 */
export const i18nPlugin: CompilerPlugin = {
  name: I18N_PLUGIN_NAME,
  apiVersion: 2,
  modules: ['@pyreon/i18n'],
  calls: { createI18n: recognizeI18n },
  componentOnlyCalls: ['createI18n'],
  functions: localeFunctions,
  decls: { [I18N_TYPE]: i18nDecl },
  receivers: { [I18N_TYPE]: i18nReceiver },
  stubs: i18nStubs,
}
