/**
 * Serialize a string as a JavaScript string literal for GENERATED module
 * source (virtual route / middleware / action-manifest modules).
 *
 * `JSON.stringify` alone is not a code sanitizer: it leaves U+2028 / U+2029
 * raw (legal inside a JSON string, line terminators in older JS engines and
 * tooling), and it leaves `<` / `>` raw, which matters the moment generated
 * code is inlined anywhere HTML parses it. `/` is deliberately NOT escaped:
 * these literals are import specifiers, and a readable `/abs/path` keeps
 * generated output byte-identical for every realistic path. Route file paths and
 * action ids come from the filesystem, so a path containing any of these
 * must still produce a literal that means exactly that path. Every escaped
 * form parses back to the original character, so the value is unchanged.
 * @internal
 */
export function jsStringLiteral(value: string): string {
  return JSON.stringify(value).replace(
    /[<>\u2028\u2029]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  )
}

/**
 * Words that cannot be a binding name in an ES module (strict mode, where
 * `await`, `yield`, `let`, `static` and the future-reserved words are
 * reserved too, and `eval` / `arguments` cannot be bound).
 *
 * `@pyreon/zero-content` keeps a copy of this file's mangler
 * (`zero-content/src/_shared/codegen-identifier.ts`) so it needs no internal
 * import of zero (and no exact-version peer pin); its
 * `codegen-identifier-parity.test.ts` fails when the two diverge. Change both.
 * @internal
 */
export const RESERVED_BINDING_WORDS: ReadonlySet<string> = new Set([
  'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger',
  'default', 'delete', 'do', 'else', 'enum', 'export', 'extends', 'false',
  'finally', 'for', 'function', 'if', 'implements', 'import', 'in',
  'instanceof', 'interface', 'let', 'new', 'null', 'package', 'private',
  'protected', 'public', 'return', 'static', 'super', 'switch', 'this',
  'throw', 'true', 'try', 'typeof', 'var', 'void', 'while', 'with', 'yield',
  'arguments', 'eval',
])

/**
 * The identifier characters of `raw`: every character outside `[A-Za-z0-9_$]`
 * becomes `_` (`docs-en` → `docs_en`, `über` → `_ber`). The result may start
 * with a digit or be a reserved word, so it is only a PART: build the full
 * name around it and pass that through `jsIdentifier`.
 * @internal
 */
export function identifierPart(raw: string): string {
  return raw.replace(/[^A-Za-z0-9_$]/g, '_')
}

/**
 * Turn a user-controlled name (a collection name, a file name, a locale) into
 * a binding name for GENERATED module source. The one mangler every code
 * generator in `@pyreon/zero` uses (`@pyreon/zero-content` carries a copy, see
 * `RESERVED_BINDING_WORDS`).
 *
 *   - always a valid identifier: other characters become `_`, a leading digit
 *     (or an empty name) gets a `_` prefix;
 *   - never a reserved word (`default`, `class`, `new`, `eval` …): those get a
 *     `_` suffix;
 *   - unique within `taken`: a name that mangles onto one already handed out
 *     gets one more `_` until it is free (`docs_en`, `docs_en_`) — the order
 *     of the calls decides, so the same inputs in the same order always give
 *     the same names. The result is added to `taken`. Seed `taken` with the
 *     module's own fixed bindings (its imports, helpers and fixed exports).
 *
 * The name a user looks things up by stays the ORIGINAL string (emit it with
 * `jsStringLiteral`); the identifier is only the module's local binding.
 * A name that is already a valid, free identifier comes back unchanged.
 * @internal
 */
export function jsIdentifier(raw: string, taken: Set<string>): string {
  let base = identifierPart(raw)
  if (base === '' || /^[0-9]/.test(base)) base = `_${base}`
  if (RESERVED_BINDING_WORDS.has(base)) base = `${base}_`
  let name = base
  while (taken.has(name)) name = `${name}_`
  taken.add(name)

  return name
}

/**
 * A string literal for generated source that keeps the `'…'` form a generator
 * has always emitted when the value needs no escaping (so committed generated
 * files stay byte-identical), and falls back to `jsStringLiteral` otherwise —
 * a file name with a quote, backslash, line terminator or `<` / `>` can no
 * longer close the literal.
 * @internal
 */
export function singleQuotedLiteral(value: string): string {
  return /^[^'\\\n\r\u2028\u2029<>]*$/.test(value) ? `'${value}'` : jsStringLiteral(value)
}
