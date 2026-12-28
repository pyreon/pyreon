/** Offsets in a module's text as line and column, both counted from 1. */

/**
 * Compute the 0-indexed character offset for the start of each line.
 * `lineStarts[i]` is the offset of the FIRST character on line i+1
 * (1-based, so `lineStarts[0]` = offset 0 = line 1).
 *
 * @internal — exported for tests.
 */
export function _computeLineStarts(code: string): number[] {
  const starts: number[] = [0]
  for (let i = 0; i < code.length; i++) {
    if (code.charCodeAt(i) === 10) starts.push(i + 1) // \n
  }

  return starts
}

/**
 * Convert a 0-indexed offset to `{ line: 1-based, col: 1-based }` using a
 * pre-computed line-starts array. Binary search → O(log N) per lookup.
 *
 * @internal — exported for tests.
 */
export function _offsetToLineCol(
  offset: number,
  lineStarts: number[],
): { line: number; col: number } {
  // Binary search for the largest lineStarts[i] <= offset.
  let lo = 0
  let hi = lineStarts.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1
    const v = lineStarts[mid]
    if (v !== undefined && v <= offset) lo = mid
    else hi = mid - 1
  }
  const lineStart = lineStarts[lo] ?? 0

  return { line: lo + 1, col: offset - lineStart + 1 }
}
