import type { ApiEntry, SinceVersion } from '@pyreon/manifest'

/**
 * One manifest entry; every example line with `// =>` is executed by `tests/examples.test.ts`. `since` defaults to
 * 0.53.0, the package's first published version; an entry added later passes its own (`'next'` until it is released), which wins.
 */
export function entry(name: string, signature: string, summary: string, example: string, extra?: Partial<ApiEntry>): ApiEntry {
  return { name, kind: 'function', signature, summary, example, since: '0.53.0', ...extra, stability: 'experimental' }
}

export const typeEntry = (name: string, signature: string, summary: string, example: string, since: SinceVersion = '0.53.0'): ApiEntry =>
  ({ name, kind: 'type', signature, summary, example, stability: 'experimental', since })

