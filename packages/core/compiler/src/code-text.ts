/**
 * A string as the text of a double-quoted JavaScript string, for code that a build step writes.
 *
 * `JSON.stringify` alone writes `<`, `>`, U+2028 and U+2029 as they are. That is right in a `.js`
 * file, and wrong where the code ends up inside a `<script>` of an HTML page or in a tool that
 * takes the two separators for the end of a line. As escapes they mean the same everywhere.
 *
 * The Rust backend writes the same bytes (`escape_js_string`), and `@pyreon/zero` has the same
 * function for the modules that it writes (`codegen-literal.ts`).
 */
export function jsStringLiteral(text: string): string {
  return JSON.stringify(text).replace(/[<>\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
}
