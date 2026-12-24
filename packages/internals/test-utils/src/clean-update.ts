interface ErrorBridge {
  __pyreon_report_error__?: ((err: unknown, phase: 'effect') => void) | undefined
}

const bridge = globalThis as ErrorBridge

/**
 * Runs an update and throws the first error that something on the page had in it.
 *
 * `expect(() => count.set(1)).not.toThrow()` proves nothing about the page: an error in
 * a DOM binding, a listener or an effect goes to the error handler, and the write
 * returns. This looks at both. It covers the update itself, not what runs later in a
 * promise or a timer.
 *
 * It listens next to the error handler of the test (`setErrorHandler`), which it does
 * not replace.
 *
 * @example
 *   expectCleanUpdate(() => rows.set([{ id: 2 }]))
 */
export function expectCleanUpdate(update: () => void): void {
  const before = bridge.__pyreon_report_error__
  const errors: unknown[] = []
  bridge.__pyreon_report_error__ = (err, phase) => {
    errors.push(err)
    before?.(err, phase)
  }
  try {
    update()
  } finally {
    bridge.__pyreon_report_error__ = before
  }
  if (errors.length > 0) throw errors[0]
}
