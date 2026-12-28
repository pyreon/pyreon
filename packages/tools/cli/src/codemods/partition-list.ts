type TS = typeof import('typescript')

/** One entry of a `{ … }` specifier list with the source text around it, comments and layout included. */
interface Entry {
  /** Everything between the previous entry and this one. */
  lead: string
  text: string
  /** Comments that follow the entry on its own line, before or after its comma. */
  trail: string
}

/** An import or export specifier list, split so that part of it can move to another declaration. */
export interface SpecifierList {
  /** The `{ … }` with only the entries at `indexes`. `withTail` keeps the comments before the closing brace. */
  print: (indexes: readonly number[], withTail: boolean) => string
}

/** The end of the line comment or block comments that follow `pos` on its line; `pos` when code follows them. */
export function endOfLineTrivia(ts: TS, source: string, pos: number): number {
  const comments = ts.getTrailingCommentRanges(source, pos)
  const end = comments?.at(-1)?.end ?? pos

  return /^[ \t]*(?:\r?\n|$)/.test(source.slice(end)) ? end : pos
}

/** Whether code follows `pos` on its line, so that a line break or a `//` comment put there would cut the line. */
export function codeFollows(ts: TS, source: string, pos: number): boolean {
  return !/^[ \t]*(?:\r?\n|$)/.test(source.slice(endOfLineTrivia(ts, source, pos)))
}

/** The comma after the entry that ends at `end`, if there is one. Only trivia can stand between the two. */
function commaAfter(ts: TS, source: string, end: number): { start: number; end: number } | undefined {
  const scanner = ts.createScanner(ts.ScriptTarget.ESNext, true, ts.LanguageVariant.Standard, source, undefined, end)

  return scanner.scan() === ts.SyntaxKind.CommaToken
    ? { start: scanner.getTokenStart(), end: scanner.getTokenEnd() }
    : undefined
}

/**
 * Where the comments of the last entry end, given the end of the entry or of its comma. Nothing but the closing brace
 * can follow them, so a comment on the entry's line is the entry's own even when the brace is on that line too.
 */
function lastEntryEnd(ts: TS, source: string, pos: number): number {
  return ts.getTrailingCommentRanges(source, pos)?.at(-1)?.end ?? pos
}

/** `source` with `names` added at the end of a non-empty specifier list, after the comments of its last entry. */
export function appendSpecifiers(
  ts: TS,
  source: string,
  braces: import('typescript').NamedImports,
  names: readonly string[],
): string {
  const end = braces.elements.at(-1)!.getEnd()
  const comma = commaAfter(ts, source, end)
  const next = lastEntryEnd(ts, source, comma?.end ?? end)
  const trail = source.slice(end, comma?.start ?? end) + source.slice(comma?.end ?? end, next)
  const added = names.join(', ')
  if (trail.trim() === '') return `${source.slice(0, end)}, ${added}${source.slice(end)}`
  const indent = /^[ \t]*/.exec(source.slice(source.lastIndexOf('\n', end) + 1))![0]
  const separator = codeFollows(ts, source, comma?.end ?? end) ? ' ' : `\n${indent}`

  return `${source.slice(0, end)},${trail}${separator}${added}${comma ? ',' : ''}${source.slice(next)}`
}

/**
 * Read a specifier list as entries that own their comments: the comments above an entry, or before it on its line, go
 * with it, and so do those that end its line. Nothing in the list is reprinted, so whatever does not move keeps its
 * exact text.
 */
export function readSpecifierList(
  ts: TS,
  source: string,
  sf: import('typescript').SourceFile,
  braces: import('typescript').NamedImports | import('typescript').NamedExports,
): SpecifierList {
  const entries: Entry[] = []
  const close = braces.getEnd() - 1
  let from = braces.getStart(sf) + 1
  let trailingComma = false
  braces.elements.forEach((el, index) => {
    const start = el.getStart(sf)
    const end = el.getEnd()
    const comma = commaAfter(ts, source, end)
    trailingComma = comma !== undefined
    const beforeComma = comma ? source.slice(end, comma.start) : ''
    const after = comma?.end ?? end
    const isLast = index === braces.elements.length - 1
    const next = isLast ? lastEntryEnd(ts, source, after) : endOfLineTrivia(ts, source, after)
    entries.push({
      lead: source.slice(from, start),
      text: source.slice(start, end),
      trail: (beforeComma.trim() === '' ? '' : beforeComma) + source.slice(after, next),
    })
    from = next
  })
  const tail = source.slice(from, close)

  return {
    print: (indexes, withTail) => {
      let out = '{'
      // A `//` comment needs the line break that stood after it, which can belong to an entry that is not printed.
      let openComment = false
      const add = (text: string): void => {
        out += openComment && !/^[ \t]*\r?\n/.test(text) ? `\n${text}` : text
      }
      indexes.forEach((index, i) => {
        const { lead, text, trail } = entries[index]!
        add(lead + text)
        // The comma goes straight after the entry, before the comments that end its line.
        out += (i < indexes.length - 1 || trailingComma ? ',' : '') + trail
        openComment = endsInLineComment(ts, trail)
      })
      add(`${withTail ? tail : /\s*$/.exec(tail)![0]}}`)

      return out
    },
  }
}

/** Whether `trail` (spaces and comments) ends inside a `//` comment. */
function endsInLineComment(ts: TS, trail: string): boolean {
  const scanner = ts.createScanner(ts.ScriptTarget.ESNext, false, ts.LanguageVariant.Standard, trail)
  let last = ts.SyntaxKind.EndOfFileToken
  for (let kind = scanner.scan(); kind !== ts.SyntaxKind.EndOfFileToken; kind = scanner.scan()) last = kind

  return last === ts.SyntaxKind.SingleLineCommentTrivia
}
