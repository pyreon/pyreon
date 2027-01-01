/**
 * The one owner of an error in a promise that nothing waits for (`void send()`,
 * a forgotten `await`) in every process that zero starts: the node, bun and deno
 * runners (`zero preview` runs those) and the dev server. It is reported once,
 * and the server goes on.
 *
 * - **Once a runner listens.** Until then such an error ends the process, as the
 *   runtime does it: whoever started a server that could not start can start it
 *   again. In dev from the beginning, because a restart has a moment without a
 *   listening server.
 * - **Once per error.** One error can fail several promises (`p.finally(…)`
 *   beside `await p`) and the request itself. The function that writes an error of
 *   a request to the log notes it in one set (`_logFailure` of `@pyreon/core/internal`,
 *   `__pyreonLogFailure` in the runners), an error that `onError` gets is in there
 *   too, and none of them is reported again.
 * - **After a second.** A promise can fail before the code that waits for it gets
 *   there (`const user = load(); await other(); await user`); the runtime says so
 *   later with `rejectionHandled`, and then there is nothing to report. One that
 *   is heard after that second is reported here and, when it fails a request,
 *   there too.
 * - **Before the process ends.** What waits then is written on `exit`, and on a
 *   stop signal that nobody else listens to: such a signal ends a process
 *   without that event. Not on Deno, where an app listens with
 *   `Deno.addSignalListener` and nothing says that it does.
 * - **Bounded.** At most 100 errors wait; the next ones are reported at once. The
 *   app's hook hears at most 100 a minute, the log has all of them: a hook that
 *   sends the error over the network can fail in the same way, and the two would
 *   call each other for ever.
 * - **The app comes first.** With a listener of its own (also a monitoring
 *   library's, also one added later) this does nothing. An app that listens for
 *   `uncaughtException` only gets the error there, as from Node itself. An
 *   uncaught exception still ends the process.
 *
 * Plain JavaScript, written into the runners; {@link reportUnheardErrors} runs
 * the same text here.
 */
export const UNHEARD_ERRORS_RUNTIME = `const __PYREON_REPORTED = (globalThis[Symbol.for("pyreon.reportedErrors")] ??= new WeakSet())
function __pyreonNoteReported(error) {
  if (Object(error) === error) __PYREON_REPORTED.add(error)
}
// The line of a request that failed. The error comes last.
function __pyreonLogFailure(...line) {
  __pyreonNoteReported(line.at(-1))
  console.error(...line)
}
function __pyreonReportUnheard(tellApp, write) {
  const OURS = Symbol.for("pyreon.unheard-errors")
  const MOST = 100
  const SIGNALS = globalThis.Deno ? [] : ["SIGTERM", "SIGINT"]
  const waiting = new Map()
  let told = 0
  let minute = 0
  const isOthers = (listener) => !listener[OURS]
  const report = (error) => {
    if (__PYREON_REPORTED.has(error)) return
    __pyreonNoteReported(error)
    try {
      write(error)
    } catch {}
    const now = Math.floor(Date.now() / 60000)
    if (now !== minute) told = 0
    minute = now
    if (tellApp !== undefined && ++told <= MOST) tellApp(error)
  }
  const forget = (promise) => {
    clearTimeout(waiting.get(promise)?.timer)
    waiting.delete(promise)
    if (waiting.size === 0) for (const signal of SIGNALS) process.off(signal, onSignal)
  }
  const reportAll = () => {
    for (const [promise, { error }] of waiting) {
      forget(promise)
      report(error)
    }
  }
  const onSignal = (signal) => {
    if (process.listeners(signal).some(isOthers)) return
    reportAll()
    // Nobody listens now: the signal ends the process as it would have.
    process.kill(process.pid, signal)
  }
  const onUnheard = (error, promise) => {
    const listeners = process.listeners("unhandledRejection")
    if (listeners.some(isOthers)) return
    // Two dev servers in one process: the first one reports.
    if (listeners[0] !== onUnheard) return
    if (process.listenerCount("uncaughtException") > 0) {
      process.emit("uncaughtException", error, "unhandledRejection")
      return
    }
    if (waiting.size >= MOST) return report(error)
    // In front of the others: a \`once\` listener is gone from the list when it has run.
    if (waiting.size === 0) for (const signal of SIGNALS) process.prependListener(signal, onSignal)
    const timer = setTimeout(() => {
      forget(promise)
      report(error)
    }, 1000)
    timer.unref()
    waiting.set(promise, { error, timer })
  }
  onUnheard[OURS] = true
  onSignal[OURS] = true
  // Deno gives the error first.
  const onHeard = (first, promise = first) => forget(promise)
  process.on("unhandledRejection", onUnheard)
  process.on("rejectionHandled", onHeard)
  process.on("exit", reportAll)
  return () => {
    process.off("unhandledRejection", onUnheard)
    process.off("rejectionHandled", onHeard)
    process.off("exit", reportAll)
    reportAll()
  }
}
`

/** The runner's own line, once it listens: the app's server (`handler`) says where its errors go. */
export const REPORT_UNHEARD_ERRORS = `__pyreonReportUnheard(
  handler[Symbol.for("pyreon.server.parts")]?.unhandled,
  (error) => console.error("[Pyreon] An error in a promise that nothing waited for:", error),
)
`

/** The same in this process, for dev. Returns the function that ends it, which reports what still waits. */
export function reportUnheardErrors(write: (error: unknown) => void): () => void {
  const start = new Function(`${UNHEARD_ERRORS_RUNTIME}return __pyreonReportUnheard`)() as (
    tellApp: undefined,
    write: (error: unknown) => void,
  ) => () => void

  return start(undefined, write)
}
