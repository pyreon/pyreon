// Referenced by `validateSearch`: belongs with it in the entry graph.
export function clampPage(raw: string | undefined): number {
  if (raw === 'SEARCH_SCHEMA_MARKER') return 1
  const n = Number(raw ?? '1')
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 1
}
