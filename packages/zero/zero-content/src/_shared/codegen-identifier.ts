/**
 * Names and strings for GENERATED module source (`virtual:zero-content/*`).
 *
 * A copy of `@pyreon/zero`'s `codegen-literal.ts` mangler. zero-content keeps
 * its own instead of importing `@pyreon/zero/internal`: an internal-subpath
 * import requires an EXACT `@pyreon/zero` peer (`check-stability-tier` rule
 * 10), and that pin makes an app that upgrades `@pyreon/zero` alone fail to
 * install. `codegen-identifier-parity.test.ts` runs both on the same inputs
 * and fails when they diverge, so change both together.
 */

/**
 * Serialize a string as a JavaScript string literal: `JSON.stringify`, plus
 * U+2028 / U+2029 (line terminators to older tooling) and `<` / `>` (in case
 * the code is inlined where HTML parses it) as `\u` escapes. Every escape
 * parses back to the original character.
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
 * Turn a user-controlled name (a collection name) into a binding name:
 * always a valid identifier (a leading digit or an empty name gets a `_`
 * prefix), never a reserved word (`_` suffix), and unique within `taken`
 * (one more `_` until free; the result is added to `taken`). A name that is
 * already a valid, free identifier comes back unchanged. The name a user
 * looks things up by stays the ORIGINAL string (emit it with
 * `jsStringLiteral`).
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
