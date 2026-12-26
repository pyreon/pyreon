import { resolveAdapter } from './adapters'
import type { ZeroConfig } from './types'

/**
 * Does a server answer requests once this app is deployed? Not with
 * `mode: 'ssg'` or `'spa'`, and not with an adapter that deploys files only.
 *
 * Without one, a page exists only as a file: a page that was not prerendered
 * is missing, and nothing answers an API route.
 */
export function hasServer(config: ZeroConfig): boolean {
  const mode = config.mode ?? 'ssr'

  return (mode === 'ssr' || mode === 'isr') && resolveAdapter(config).filesOnly !== true
}
