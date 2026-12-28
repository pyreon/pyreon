import type { ZeroConfig } from './types'

/**
 * `base` without its trailing slashes. A loop, not `/\/+$/`: that regex backtracks
 * quadratically on a long run of `/`, and a linear strip costs nothing.
 */
export function trimTrailingSlashes(value: string): string {
  let end = value.length
  while (end > 0 && value.charCodeAt(end - 1) === 47) end--
  return value.slice(0, end)
}

/** `config.base` without its trailing slashes, `''` for the root. */
export function normalizedBase(config: Pick<ZeroConfig, 'base'>): string {
  return config.base && config.base !== '/' ? trimTrailingSlashes(config.base) : ''
}

/** `pathname` with `config.base` removed when it is under it (else unchanged). */
export function stripBase(pathname: string, config: Pick<ZeroConfig, 'base'>): string {
  const base = normalizedBase(config)
  if (!base) return pathname
  if (pathname === base) return '/'

  return pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : pathname
}
