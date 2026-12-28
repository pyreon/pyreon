/**
 * The one owner of an error in a promise that nothing waits for (`void send()`,
 * a forgotten `await`) in every process that zero starts: the node, bun and deno
 * runners (`zero preview` runs those) and the dev server. It is reported once,
 * and the server goes on.
 *
 * - **After a second.** A promise can fail before the code that waits for it gets
 *   there (`const user = load(); await other(); await user`); the runtime says so
 *   later with `rejectionHandled`, and then there is nothing to report. One that
 *   is heard after that second is reported here and, when it fails a request,
 *   there too.
 * - **Bounded.** At most 100 errors wait; the next ones are reported at once. The
 *   app's hook hears at most 100 a minute, the log has all of them: a hook that
 *   sends the error over the network can fail in the same way, and the two would
 *   call each other for ever.
 * - **The app comes first.** With a listener of its own (also a monitoring
 *   library's, also one added later) this does nothing. An app that listens for
 *   `uncaughtException` only gets the error there, as from Node itself.
 * - An uncaught exception still ends the process. What waits then is written on
 *   `exit`; a signal that nobody listens to ends a process without that event.
 *
 * Plain JavaScript, written into the runners; {@link reportUnheardErrors} runs
 * the same text here.
 */
export const UNHEARD_ERRORS_RUNTIME = `function __pyreonReportUnheard(tellApp, write) {
  const OURS = Symbol.for("pyreon.unheard-errors")
  const MOST = 100
  const waiting = new Map()
  let told = 0
  let minute = 0
  const report = (error) => {
    try {
      write(error)
    } catch {}
    const now = Math.floor(Date.now() / 60000)
    if (now !== minute) told = 0
    minute = now
    if (tellApp !== undefined && ++told <= MOST) tellApp(error)
  }
  const onUnheard = (error, promise) => {
    const listeners = process.listeners("unhandledRejection")
    if (listeners.some((listener) => !listener[OURS])) return
    // Two dev servers in one process: the first one reports.
    if (listeners[0] !== onUnheard) return
    if (process.listenerCount("uncaughtException") > 0) {
      process.emit("uncaughtException", error, "unhandledRejection")
      return
    }
    if (waiting.size >= MOST) return report(error)
    const timer = setTimeout(() => {
      waiting.delete(promise)
      report(error)
    }, 1000)
    timer.unref()
    waiting.set(promise, { error, timer })
  }
  onUnheard[OURS] = true
  // Deno gives the error first.
  const onHeard = (first, promise = first) => {
    clearTimeout(waiting.get(promise)?.timer)
    waiting.delete(promise)
  }
  const reportAll = () => {
    const errors = [...waiting.values()]
    waiting.clear()
    for (const { error, timer } of errors) {
      clearTimeout(timer)
      report(error)
    }
  }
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

/** The runner's own line: the app's server (`handler`) says where its errors go. */
export const REPORT_UNHEARD_ERRORS = `${UNHEARD_ERRORS_RUNTIME}__pyreonReportUnheard(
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
