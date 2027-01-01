const REPORTED: unique symbol = /* @__PURE__ */ Symbol.for('pyreon.reportedErrors') as never

/**
 * Note an error that somebody has: it is in the log, or the app's `onError` got
 * it. One error can fail several promises, and one of them may be a promise
 * that nothing waits for (`p.finally(…)` beside `await p`): the servers that
 * `@pyreon/zero` writes do not report that one again. An error that nobody has
 * must not be noted, or it is lost. The set is on `globalThis`, because those
 * servers import nothing, and holds nothing (weak).
 */
export function _noteReported(error: unknown): void {
  if (Object(error) !== error) return
  const reported = ((globalThis as { [REPORTED]?: WeakSet<object> })[REPORTED] ??= new WeakSet())
  reported.add(error as object)
}

/** `console.error` for an error of a request, on a server. The error comes last, and is noted ({@link _noteReported}). */
export function _logFailure(...line: unknown[]): void {
  _noteReported(line.at(-1))
  // pyreon-lint-disable-next-line pyreon/dev-guard-warnings -- the only trace of the failure in the log of a production server
  console.error(...line)
}
