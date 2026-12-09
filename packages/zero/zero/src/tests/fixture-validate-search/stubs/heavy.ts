// Stands in for a heavy page-only library; the split copy must not import it.
export const HEAVY_MARKER = 'HEAVY_LIB_MARKER'

export function heavySort(rows: string[]): string[] {
  return [...rows].sort()
}
