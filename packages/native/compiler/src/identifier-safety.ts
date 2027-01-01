// Identifier safety — keep emit syntactically valid in target
// languages that disallow characters JSX / HTML attrs accept.
//
// Swift and Kotlin both require identifier characters for argument
// labels + parameter names: letters, digits, underscore. HTML attrs
// like `data-test`, `aria-label` carry hyphens — emit them verbatim
// and `swiftc -parse` / `kotlinc` reject with `expected ',' separator`.
//
// Coverage-gate analysis (2026-05-21, 525 real `.tsx` files):
// hyphenated attrs were the #1 cause of `swiftc -parse` failures —
// 19 of 30 invalid files. The conversion below + identical wiring on
// the Kotlin emit side closes that bucket.
//
// Convention: kebab-case → camelCase. Matches how React / Vue web
// frameworks have rewritten attrs for years (`data-test` → `dataTest`,
// `aria-label` → `ariaLabel`). The choice is structural, not stylistic:
// camelCase is the only mapping Swift + Kotlin BOTH accept without
// further escaping, AND round-trips back to a recognisable form if a
// future SwiftUI / Compose binding wants the original.
import { nativeNames } from './own-names'

/**
 * Convert a kebab-case identifier to camelCase. Idempotent for
 * inputs without hyphens.
 *
 *   safeIdent('data-test')      → 'dataTest'
 *   safeIdent('aria-label')     → 'ariaLabel'
 *   safeIdent('background')     → 'background'
 *   safeIdent('on-mount-once')  → 'onMountOnce'
 *
 * Trailing or leading hyphens are stripped (defensive — neither HTML
 * nor JSX attr names should start/end with `-`, but the emitter
 * shouldn't crash if a fixture provides one).
 */
const PLAIN_IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/

/** Characters a Kotlin backtick-quoted name may NOT contain (JVM + dex rules). */
const KOTLIN_UNQUOTABLE = /[.;[\]/<>:\\`\r\n]/

export function safeIdent(name: string): string {
  if (!name.includes('-')) return name
  const segments = name.split('-').filter((s) => s.length > 0)
  if (segments.length === 0) return name

  return segments
    .map((seg, i) =>
      i === 0 ? seg : seg.charAt(0).toUpperCase() + seg.slice(1),
    )
    .join('')
}

// Swift reserved keywords — when a Pyreon identifier collides with one
// of these, Swift requires backtick-escaping: `let \`class\`: String`,
// `struct \`guard\`: View {}`, `obj.\`fun\` = 1`. Without escaping,
// swiftc rejects with `keyword '<x>' cannot be used as an identifier`.
//
// Coverage-gate analysis (2026-05-21) identified keyword collisions
// as the #2 cause of swiftc-parse failures — 8 of 14 remaining
// invalid files after the hyphen fix (6 × `guard` from route guards,
// 2 × `class` from React/HTML attr leakage).
//
// Source: https://docs.swift.org/swift-book/documentation/the-swift-programming-language/lexicalstructure/#Keywords-and-Punctuation
//
// Subset chosen to cover: declarations + statements + expressions +
// type names. Excludes `#`-prefixed compiler directives (they carry
// the `#` so they can't collide with bare identifiers) and pattern
// keywords (`_`) that aren't user-emittable identifiers.
const SWIFT_KEYWORDS = new Set([
  // Declarations
  'associatedtype', 'class', 'deinit', 'enum', 'extension', 'fileprivate',
  'func', 'import', 'init', 'inout', 'internal', 'let', 'open', 'operator',
  'private', 'protocol', 'public', 'rethrows', 'static', 'struct', 'subscript',
  'typealias', 'var',
  // Statements
  'break', 'case', 'continue', 'default', 'defer', 'do', 'else', 'fallthrough',
  'for', 'guard', 'if', 'in', 'repeat', 'return', 'switch', 'where', 'while',
  // Expressions + types
  'as', 'Any', 'catch', 'false', 'is', 'nil', 'super', 'self', 'Self', 'throw',
  'throws', 'true', 'try',
  // Found by probing swiftc itself (every word below fails as an unescaped
  // identifier): `precedencegroup` is a declaration keyword, and `await`
  // fails as a local/parameter name (it parses as an expression prefix).
  // Both are legal TS/JSON/OpenAPI names. `async` parses as a closure EFFECT
  // in `{ async in … }` (so a `<For>` item or lambda parameter named `async`
  // loses its name), though it is an ordinary identifier everywhere else;
  // `unsafe` (Swift 6.2) is the same effect-keyword shape, and `willSet`/`didSet`
  // break a closure parameter inside a result-builder body (`ForEach { didSet in … }`).
  'precedencegroup', 'await', 'async', 'unsafe', 'willSet', 'didSet',
  // Not keywords, but a TYPE MEMBER may not take them unescaped: "type member must not be named 'Type', since it would
  // conflict with the 'foo.Type' expression" (and `Protocol` likewise). An OpenAPI property / schema key can be
  // either. Backticked, they are legal in every position (member, local, label, type name), verified with swiftc 6.
  'Type', 'Protocol',
])

// Kotlin reserved (hard) keywords — same backtick-escape mechanism:
// `fun \`fun\`() { ... }`, `val \`class\` = ...`. Kotlin reserves some
// words Swift doesn't (`fun`, `val`, `object`, `when`) and vice-versa.
//
// Source: https://kotlinlang.org/docs/keyword-reference.html
//
// Excludes soft keywords (`set`/`get`/`field` etc.) — Kotlin permits
// them as identifiers in most positions, so emit only the hard set.
const KOTLIN_KEYWORDS = new Set([
  'as', 'break', 'class', 'continue', 'do', 'else', 'false', 'for', 'fun',
  'if', 'in', 'interface', 'is', 'null', 'object', 'package', 'return',
  'super', 'this', 'throw', 'true', 'try', 'typealias', 'typeof', 'val',
  'var', 'when', 'while',
])

/** Whether native code has a keyword where the compiled file has `name`: an own name of the app is written without its end (`own-names.ts`). */
const isKeyword = (keywords: ReadonlySet<string>, name: string): boolean => keywords.has(nativeNames(name))

/**
 * A LOCAL-variable base for a name that is derived from a user name
 * (`<field>Val`, `<field>Raw`): identifier-safe and never keyword-escaped,
 * because the emitter always appends a suffix — so `where` becomes
 * `whereVal`, a plain identifier on both targets — while a non-identifier
 * name (`'my-key'`) still yields something a declaration can carry.
 * Declarations/accesses of the NAME ITSELF use `swiftIdent`/`kotlinMember`,
 * never this.
 */
export function localBase(name: string): string {
  return PLAIN_IDENT.test(name) ? name : rewrittenIdent(name)
}

/**
 * A name that is not an identifier, made into one: hyphens camelCased, every other non-identifier character `_`, and
 * a leading digit prefixed with `_`. A JSON / OpenAPI key such as `2fa` is a legal object key but `var 2fa` is
 * "'f' is not a valid digit in integer literal" in Swift and an illegal Kotlin local.
 *
 * A key with no identifier character at all (the empty key `''`, `é`, `-`) would come out empty or all underscores:
 * `_` is "keyword '_' cannot be used as an identifier" in Swift and reserved in Kotlin (as is every all-underscore
 * name), and an empty name is no name. Those get `_empty` appended (`''` → `_empty`, `é` → `__empty`), which keeps
 * distinct all-underscore spellings distinct. The original key stays the JSON key (Swift `CodingKeys`, Kotlin
 * `@SerialName`), as for every other rewritten name.
 */
function rewrittenIdent(name: string): string {
  const ident = safeIdent(name).replace(/[^A-Za-z0-9_]/g, '_')
  if (/^_*$/.test(ident)) return `${ident}_empty`

  return /^[0-9]/.test(ident) ? `_${ident}` : ident
}

/**
 * Backtick-escape a Swift identifier if it collides with a reserved
 * keyword. Idempotent for non-keywords.
 *
 *   swiftIdent('Counter')   → 'Counter'
 *   swiftIdent('guard')     → '`guard`'
 *   swiftIdent('class')     → '`class`'
 *   swiftIdent('count')     → 'count'
 *
 * Apply at every identifier-position in the Swift emit: struct names,
 * let/var names, property accesses, function call labels, parameter
 * names. The escape is round-trippable — Swift accepts both
 * `` `guard` `` and the un-escaped form (when not a keyword), so the
 * emit stays human-readable for non-colliding names.
 */
export function swiftIdent(name: string): string {
  return swiftIdentIn(name, _observableMembers)
}

/**
 * A name in a CALL's argument-label position (`Point(x: 1)`, `Mark(repeat: true)`). Swift accepts every keyword
 * there except `inout`, `var` and `let` as a bare label and warns "keyword 'repeat' does not need to be escaped in
 * argument list" for the escaped form — a warning every app compiling the output would see. Everything else (the
 * non-identifier rewrite, the `@Observable` spelling) is `swiftIdent`'s, so a label always names the declaration it
 * labels.
 */
export function swiftArgLabel(name: string): string {
  const ident = swiftIdent(name)
  if (!ident.startsWith('`')) return ident
  const bare = ident.slice(1, -1)

  return bare === 'inout' || bare === 'var' || bare === 'let' ? ident : bare
}

function swiftIdentIn(name: string, observable: ReadonlySet<string> | null): string {
  // A name that is not an identifier at all (`my-key`, `has space` — a
  // quoted object key reaching a struct field / member access) is camelCased
  // and stripped of the rest; Swift has no way to quote those. Every reader
  // of the same name (declaration, memberwise init label, member access)
  // goes through this one function, so they agree.
  if (!PLAIN_IDENT.test(name)) name = rewrittenIdent(name)
  if (!isKeyword(SWIFT_KEYWORDS, name)) return name
  return observable?.has(name) === true ? name + '_' : '`' + name + '`'
}

// ── @Observable members ────────────────────────────────────────────────────
//
// Swift's `@Observable` macro cannot take a BACKTICKED property name: it
// expands each stored property into a `_<name>` backing store, which for
// `` `where` `` is the literal text `` _`where` `` — "consecutive declarations
// on a line must be separated by ';'" (verified with swiftc 6.4; reproduces
// with a hand-written `@Observable final class A { var `where`: Int = 1 }`).
// Every other position — struct fields, locals, parameters, member access —
// accepts the backtick form, so the keyword name has to be spelled
// differently ONLY on a store/model singleton: a trailing underscore
// (`where_`, which the macro backs with `_where_`).
//
// The spelling must be identical at the declaration, at every identifier
// inside the store's own computeds/methods, and at every component-side
// `useStore().store.where`. The first two ride a scoped set consulted by
// `swiftIdent` (so the 585 existing call sites need no change); the third
// calls `swiftObservableIdent` directly.

let _observableMembers: ReadonlySet<string> | null = null

/**
 * Run `fn` with `names` treated as @Observable-class members: `swiftIdent`
 * spells a keyword among them `name_` instead of backticking it. Saved and
 * RESTORED (never reset to null) so nested emits compose.
 */
export function withObservableMembers<T>(names: Iterable<string>, fn: () => T): T {
  const prev = _observableMembers
  _observableMembers = new Set(names)
  try {
    return fn()
  } finally {
    _observableMembers = prev
  }
}

/** The spelling of a store/model MEMBER from OUTSIDE its singleton. */
export function swiftObservableIdent(name: string): string {
  return isKeyword(SWIFT_KEYWORDS, name) ? name + '_' : swiftIdentIn(name, null)
}

/**
 * Backtick-escape a Kotlin identifier if it collides with a reserved
 * keyword. Same shape as `swiftIdent` but with the Kotlin keyword set.
 */
export function kotlinIdent(name: string): string {
  // A non-identifier name is backtick-quoted (see `kotlinMember`) — Kotlin
  // allows it, and the serialized name stays the original string.
  if (!PLAIN_IDENT.test(name)) return kotlinMember(name)
  return isKeyword(KOTLIN_KEYWORDS, name) ? '`' + name + '`' : name
}

/**
 * A Kotlin MEMBER name — enum entry, data-class property, named-argument
 * label — for a JS-side name that may be a keyword OR not an identifier at
 * all (`'my-key'`, `'has space'`; string-literal-union enum cases and
 * quoted object keys both produce these). Kotlin backtick-quotes any such
 * name and the serialized name stays the ORIGINAL string, so a `top-left`
 * enum entry or a `my-key` field round-trips through kotlinx JSON with no
 * `@SerialName`. A name Kotlin cannot quote even in backticks (or the
 * empty name) falls back to the camelCase `safeIdent` form; a `@Serializable`
 * struct then keeps the JSON key with `@SerialName` (`kotlinSerialName`).
 */
export function kotlinMember(name: string): string {
  if (PLAIN_IDENT.test(name)) return isKeyword(KOTLIN_KEYWORDS, name) ? '`' + name + '`' : name
  // An empty name is no name, even backticked (`` var ``: String `` is "Parameter name expected"): it rewrites.
  if (name !== '' && !KOTLIN_UNQUOTABLE.test(name)) return '`' + name + '`'
  const fallback = rewrittenIdent(name)

  return isKeyword(KOTLIN_KEYWORDS, fallback) ? '`' + fallback + '`' : fallback
}

/**
 * The JSON key a Kotlin `@Serializable` property must declare with `@SerialName`, or `undefined` when its spelling
 * (`kotlinMember`) already IS the key — a plain name, a keyword or a quotable name in backticks. Only a REWRITTEN
 * name (the empty key, a name Kotlin cannot quote) needs it; without it kotlinx reads and writes the rewritten
 * spelling instead of the key the web sends.
 */
export function kotlinSerialName(name: string): string | undefined {
  const member = kotlinMember(name)

  return (member.startsWith('`') ? member.slice(1, -1) : member) === name ? undefined : name
}

/**
 * The groups of `names` that one target spells as ONE member (`spell` gives the target's member key): `'x-m'` and
 * `xM` are both the Swift property `xM`; `a` and `A` are both the JVM getter `getA` in Kotlin. A struct declaring
 * both does not compile ("invalid redeclaration" / "platform declaration clash"). Each group is in field order.
 */
export function memberCollisions(names: readonly string[], spell: (name: string) => string): string[][] {
  const groups = new Map<string, string[]>()
  for (const n of names) {
    const key = spell(n)
    const group = groups.get(key)
    if (group) group.push(n)
    else groups.set(key, [n])
  }

  return [...groups.values()].filter((g) => g.length > 1)
}

/** The bare Swift member a field name becomes (`swiftIdent` without its backticks). */
export function swiftMemberKey(name: string): string {
  const ident = swiftIdent(name)

  return ident.startsWith('`') ? ident.slice(1, -1) : ident
}

/** The JVM getter a Kotlin property named `name` compiles to, the identity two properties must not share. */
export function kotlinGetterKey(name: string): string {
  const member = kotlinMember(name)
  const bare = member.startsWith('`') ? member.slice(1, -1) : member

  return `get${bare.charAt(0).toUpperCase()}${bare.slice(1)}`
}

/**
 * A Kotlin enum ENTRY as DECLARED: always backticked (`` `open`("open") ``). An entry opens a member position, where
 * a soft or modifier keyword (`init`, `constructor`, `open`, `data`, `value`, `context`, …) parses as the start of a
 * declaration once the entry takes its constructor argument; backticks make any identifier an identifier there, so
 * no keyword list has to be kept in step with the language (`native-enum-entry-names.test.ts` compiles every keyword
 * kotlinc knows as a union with real kotlinc). `name` is a plain identifier (`enumCaseNames`), so the backticked form
 * is always legal, also for D8.
 */
export function kotlinEnumEntryDeclaration(name: string): string {
  return '`' + name.replace(/`/g, '') + '`'
}

/**
 * The name a union value had as a Kotlin entry before the entries declared their raw value (0.55 and earlier): the
 * value itself when Kotlin can backtick it, else the mangled fallback (`text/plain` → `text_plain`). kotlinx wrote
 * that name into JSON and storage, so it stays readable as an alternative name (`emitKotlinEnum`).
 *
 * This is 0.55's `kotlinMember` frozen, NOT today's: today's rewrites the empty name and an all-underscore or
 * leading-digit fallback (`_empty`, `_1_0`) for struct properties, names 0.55 never wrote (those entries did not
 * compile), so reading them as "legacy" would claim data that cannot exist.
 */
export function kotlinLegacyEntryName(value: string): string {
  if (PLAIN_IDENT.test(value) || !KOTLIN_UNQUOTABLE.test(value)) return value

  return safeIdent(value).replace(/[^A-Za-z0-9_]/g, '_')
}

/**
 * Names an enum declares itself, which no case / entry may take: Kotlin's `Enum` members `name` and `ordinal`, the
 * static `entries` (KT-48872), the `rawValue` property both targets declare (Swift's `RawRepresentable`), and Swift's
 * metatype members `Type` / `Protocol`. Each is a "conflicting declarations" / "invalid redeclaration" / "type member
 * must not be named" error otherwise (kotlinc 2.3, swiftc 6; `native-enum-entry-names.test.ts` compiles every one
 * plus every keyword of both languages); such a value gets a `_` suffix, and its raw value is unchanged.
 */
const ENUM_OWN_MEMBERS: Record<'swift' | 'kotlin', ReadonlySet<string>> = {
  kotlin: new Set(['name', 'ordinal', 'entries', 'rawValue']),
  swift: new Set(['rawValue', 'Type', 'Protocol']),
}

/**
 * A plain identifier for a union value that is not one: camelCased across hyphens (`top-left` → `topLeft`), every
 * other character `_` (`text/plain` → `text_plain`), `_` before a leading digit. A value with no letter or digit left
 * (`''`, `'-'`) gets `empty` appended: `_` alone is not a name on either target.
 */
function enumIdentBase(value: string): string {
  let ident = safeIdent(value).replace(/[^A-Za-z0-9_]/g, '_')
  if (/^_*$/.test(ident)) ident = `${ident}empty`
  if (/^[0-9]/.test(ident)) ident = `_${ident}`

  return ident
}

/**
 * The native case (Swift) / entry (Kotlin) name of every value of ONE string-literal union, unique within it.
 *
 * The name is only a name: the declaration keeps the original string as the raw value (`case textPlain =
 * "text/plain"` / `textPlain("text/plain")`), and everything that reads the value as a string reads that. So a name
 * never has to round-trip, and is never a backticked string that a toolchain may reject (D8 refuses a space in a
 * name below API 30). A value that is already a plain identifier keeps its spelling (a keyword is backticked); every
 * other value is `enumIdentBase`'s. Two values that come out alike (`'a.b' | 'a_b'`) are told apart by a suffix
 * (`a_b`, `a_b_2`); a value that is its own name keeps it, so the suffix always lands on a mangled one.
 */
export function enumCaseNames(cases: readonly string[], target: 'swift' | 'kotlin'): Map<string, string> {
  const spell = (ident: string): string => (target === 'swift' ? swiftIdent(ident) : kotlinMember(ident))
  const own = ENUM_OWN_MEMBERS[target]
  const base = (v: string): string =>
    own.has(v) ? `${v}_` : PLAIN_IDENT.test(v) && !/^_+$/.test(v) ? v : enumIdentBase(v)
  const out = new Map<string, string>()
  const taken = new Set<string>()
  for (const v of cases) {
    if (base(v) !== v || out.has(v)) continue
    out.set(v, spell(v))
    taken.add(v)
  }
  for (const v of cases) {
    if (out.has(v)) continue
    let ident = base(v)
    for (let n = 2; taken.has(ident); n++) ident = `${base(v)}_${n}`
    out.set(v, spell(ident))
    taken.add(ident)
  }

  return out
}
