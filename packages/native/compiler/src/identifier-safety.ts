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
  return PLAIN_IDENT.test(name) ? name : safeIdent(name).replace(/[^A-Za-z0-9_]/g, '_')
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
  if (!PLAIN_IDENT.test(name)) name = safeIdent(name).replace(/[^A-Za-z0-9_]/g, '_')
  if (!SWIFT_KEYWORDS.has(name)) return name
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
  return SWIFT_KEYWORDS.has(name) ? name + '_' : swiftIdentIn(name, null)
}

/**
 * Backtick-escape a Kotlin identifier if it collides with a reserved
 * keyword. Same shape as `swiftIdent` but with the Kotlin keyword set.
 */
export function kotlinIdent(name: string): string {
  // A non-identifier name is backtick-quoted (see `kotlinMember`) — Kotlin
  // allows it, and the serialized name stays the original string.
  if (!PLAIN_IDENT.test(name)) return kotlinMember(name)
  return KOTLIN_KEYWORDS.has(name) ? '`' + name + '`' : name
}

/**
 * A Kotlin MEMBER name — enum entry, data-class property, named-argument
 * label — for a JS-side name that may be a keyword OR not an identifier at
 * all (`'my-key'`, `'has space'`; string-literal-union enum cases and
 * quoted object keys both produce these). Kotlin backtick-quotes any such
 * name and the serialized name stays the ORIGINAL string, so a `top-left`
 * enum entry or a `my-key` field round-trips through kotlinx JSON with no
 * `@SerialName`. A name Kotlin cannot quote even in backticks falls back to
 * the camelCase `safeIdent` form (the JSON key then diverges — rare, and
 * a compile beats a silent nothing).
 */
export function kotlinMember(name: string): string {
  if (PLAIN_IDENT.test(name)) return KOTLIN_KEYWORDS.has(name) ? '`' + name + '`' : name
  if (!KOTLIN_UNQUOTABLE.test(name)) return '`' + name + '`'
  const fallback = safeIdent(name).replace(/[^A-Za-z0-9_]/g, '_')

  return KOTLIN_KEYWORDS.has(fallback) ? '`' + fallback + '`' : fallback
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
 */
export function kotlinLegacyEntryName(value: string): string {
  return kotlinMember(value).replace(/`/g, '')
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
