/**
 * How the JSX runtime knows a signal of this layer, without importing the
 * signals entry into every app. Registered, so the separately built entries
 * agree on it. A signal has the function that reads its value under it.
 */
export const SIGNAL_BRAND: unique symbol = Symbol.for('pyreon.preact-signal') as never

/** The function that reads a signal or a computed: always the same one. `undefined` for any other value. */
export function readerOf(value: unknown): (() => unknown) | undefined {
  return typeof value === 'object' && value !== null ? (value as { [SIGNAL_BRAND]?: () => unknown })[SIGNAL_BRAND] : undefined
}
