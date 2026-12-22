import { AuthError } from './oidc'

/**
 * A numeric option, checked when it is set. A comparison with `NaN` is always false, so a check
 * that reads one (`Number(process.env.X)` with `X` unset) would never fire: the option throws
 * instead. `max` is the largest finite number unless given; pass `Infinity` where "no limit" is a
 * meaningful setting. `whole` refuses fractions (and `Infinity`).
 */
export function numberOption(value: unknown, name: string, limits: { min?: number; max?: number; whole?: boolean } = {}): number {
  const { min = 0, max = Number.MAX_VALUE, whole = false } = limits
  if (typeof value !== 'number' || !(value >= min && value <= max) || (whole && !Number.isInteger(value))) {
    const range = max < Number.MAX_VALUE ? `from ${min} to ${max}` : `≥ ${min}`
    throw new AuthError('invalid_option', `${name} must be a ${whole ? 'whole ' : ''}number ${range}, got ${typeof value === 'number' ? String(value) : typeof value}`)
  }

  return value
}

/**
 * A counter the app stored and passes back (`lastUsedStep`, `signCount`). Absent or null: none
 * stored yet. A database may return a 64-bit integer as a string or a bigint: both are read.
 */
export function storedCount(value: unknown, name: string): number | undefined {
  if (value === undefined || value === null) return undefined
  const digits = typeof value === 'bigint' || (typeof value === 'string' && /^\d+$/.test(value))

  return numberOption(digits ? Number(value) : value, name, { whole: true })
}
