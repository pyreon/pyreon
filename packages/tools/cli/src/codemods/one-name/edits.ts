/** A replacement of `[start, end)`; an insertion when both are the same. */
export interface Edit {
  start: number
  end: number
  text: string
}

/** `source` with all edits applied. Text outside them stays byte for byte: comments, blank lines, CRLF. */
export function edited(source: string, edits: readonly Edit[]): string {
  const sorted = edits.map((edit, i) => ({ ...edit, i })).sort((a, b) => a.start - b.start || a.end - b.end || a.i - b.i)
  let out = ''
  let at = 0
  for (const edit of sorted) {
    // Two rules saw the same place: the first one wins.
    if (edit.start < at) continue
    out += source.slice(at, edit.start) + edit.text
    at = edit.end
  }

  return out + source.slice(at)
}
