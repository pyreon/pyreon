/**
 * `text` (request-derived: a path, a query) made safe to put in ONE log line
 * as a `%s` argument: C0 and C1 control characters, DEL and the Unicode line
 * and paragraph separators become `?`, so a request cannot start a new line,
 * colour the output or forge a log entry. Never put request text in a format
 * string; pass it through this as an argument.
 */
export function _logSafe(text: string): string {
  // oxlint-disable-next-line no-control-regex -- control characters are what this removes
  return text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, '?')
}
