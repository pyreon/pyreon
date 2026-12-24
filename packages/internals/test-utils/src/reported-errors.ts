import { type MockInstance, vi } from 'vitest'

/**
 * A quiet spy that hears every error the framework reports.
 *
 * An error that nobody takes goes to `reportError()` where the platform has
 * one (browsers, Bun) and to `console.error` where it has none (Node). A spy on
 * `console.error` alone therefore misses errors on some platforms, and a test
 * that expects no error passes there although one was reported.
 *
 * `reportError()` is led to `console.error` and stays so for the rest of the
 * test file. `mockRestore()` or `vi.restoreAllMocks()` ends the spy.
 */
export function spyOnErrors(): MockInstance<typeof console.error> {
  // pyreon-lint-ignore pyreon/dev-guard-warnings
  globalThis.reportError = (error) => console.error(error)

  return vi.spyOn(console, 'error').mockImplementation(() => {})
}
