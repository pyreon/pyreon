import { loadTs } from '../typescript'
import { UpgradeStopped } from './stop'
import { syntaxErrors } from './syntax'
import type { ByHand, Codemod, ProjectCodemod, ProjectFile } from './types'

/** What a codemod does to one file. */
export interface Applied {
  /** The new source; `null` when the file stays as it is. */
  next: string | null
  /** What is left for the author, with the lines of the source as it was. */
  byHand: readonly ByHand[]
}

/**
 * Run `codemod` over one file. These rules hold here for every codemod, so none has to repeat them:
 *
 * - **Line endings.** A file that ends its lines with CRLF is rewritten as LF and turned back, so inserted lines get
 *   the ending the file uses. A file that already mixes them is passed as it is.
 * - **Comments.** A rewrite that would delete a comment is not applied.
 * - **Syntax.** A rewrite that adds a parse error is not applied. A file that has one already is left alone: with a merge
 *   conflict in it, only one side would be migrated.
 *
 * - **Failures.** An exception is about one codemod and one file, so it does not stop the others.
 *
 * A file whose rewrite is not applied is listed under `byHand` with the reason.
 */
export function applyCodemod(codemod: Codemod, source: string, path: string): Applied {
  try {
    return rewrite(codemod, source, path)
  } catch (err) {
    return { next: null, byHand: [{ line: 1, message: failure(err) }] }
  }
}

/** Why a codemod failed, in one line. An `UpgradeStopped` is about the whole project, so that one is thrown again. */
export function failure(err: unknown): string {
  if (err instanceof UpgradeStopped) throw new UpgradeStopped(`${err.message} Nothing was changed.`, err.command)
  const message = err instanceof Error ? err.message : String(err)

  return `the codemod failed: ${message.split('\n')[0]}`
}

function rewrite(codemod: Codemod, source: string, path: string): Applied {
  const crlf = source.includes('\r\n') && !/(?<!\r)\n/.test(source)
  const input = crlf ? source.replaceAll('\r\n', '\n') : source
  const next = codemod.transform(input, path)
  const byHand = codemod.byHand?.(input, path) ?? []
  const isConcerned = (next !== null && next !== input) || byHand.length > 0 || conflictSides(input).some((side) => (codemod.transform(side, path) ?? side) !== side)
  if (!isConcerned) return { next: null, byHand }
  const error = brokenAt(codemod, input, path)
  if (error !== undefined) return { next: null, byHand: [error] }
  if (next === null || next === input) return { next: null, byHand }
  const deleted = deletedComment(input, next, path, codemod.id)
  const refuse = (line: number, reason: string): Applied => ({ next: null, byHand: [{ line, message: `${reason}. ${codemod.description}` }, ...byHand] })
  if (deleted !== undefined) return refuse(lineOf(input, input.indexOf(deleted)), `the rewrite would delete the comment \`${deleted}\``)
  const ts = loadTs(codemod.id)
  if (syntaxErrors(ts, path, next).length > 0) return refuse(1, 'the rewritten file would not parse')

  return { next: crlf ? next.replaceAll('\n', '\r\n') : next, byHand }
}

/** Why `source` is not a file to migrate: it does not parse as it is. */
function brokenAt({ id, description }: Pick<Codemod, 'id' | 'description'>, source: string, path: string): ByHand | undefined {
  if (!/\.[mc]?[jt]sx?$/.test(path)) return undefined
  const [error] = syntaxErrors(loadTs(id), path, source)

  return error && { line: error.line, message: `the file does not parse (${error.message.replace(/\.$/, '')}), so it stays as it is. Repair it, then do this by hand: ${description}` }
}

/** `found` without the files that did not parse before: those are listed instead. */
export function leaveBroken(codemod: ProjectCodemod, files: readonly ProjectFile[], found: ReturnType<ProjectCodemod['transformProject']>): ReturnType<ProjectCodemod['transformProject']> {
  const touched = new Set([...found.files, ...found.byHand].map(({ path }) => path))
  const broken = new Map(files.flatMap(({ path, source }) => (touched.has(path) ? [[path, brokenAt(codemod, source, path)] as const] : [])).filter(([, place]) => place !== undefined))

  return {
    files: found.files.filter(({ path }) => !broken.has(path)),
    byHand: [...found.byHand.filter(({ path }) => !broken.has(path)), ...[...broken].map(([path, place]) => ({ path, ...place! }))],
  }
}

/** The two files that `source`, with merge conflicts in it, can become. None when it has no conflict. */
function conflictSides(source: string): string[] {
  const conflict = /^<{7}[^\n]*\n([^]*?)(?:^\|{7}[^\n]*\n[^]*?)?^={7}\n([^]*?)^>{7}[^\n]*(?:\n|$)/gm
  if (!source.includes('\n=======\n')) return []

  return ['$1', '$2'].map((side) => source.replace(conflict, side))
}

const lineOf = (source: string, at: number): number => source.slice(0, at).split('\n').length

/** The line of `target` that is `line` of `source`, a version of the same file with other changes: an unchanged line, or as far below one. */
export function sameLine(source: string, line: number, target: string): number {
  if (source === target) return line
  const from = source.split(/\r?\n/)
  const to = target.split(/\r?\n/)
  for (let above = line - 1; above >= 0; above--) {
    const text = from[above]!
    // `}` and blank lines are everywhere: only as many of them as before the change tell a place.
    const nth = from.slice(0, above).filter((t) => t === text).length
    const places = to.flatMap((t, i) => (t === text ? [i] : []))
    if (places.length === from.filter((t) => t === text).length) return Math.min(places[nth]! + (line - above), to.length)
  }

  return Math.min(line, to.length)
}

const count = (text: string, part: string): number => text.split(part).length - 1

/** The first comment line of `before` that `after` has fewer copies of. */
function deletedComment(before: string, after: string, path: string, id: string): string | undefined {
  if (!before.includes('//') && !before.includes('/*')) return undefined
  const ts = loadTs(id)
  const kind = /\.[mc]?tsx$|\.jsx$/.test(path) ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const sf = ts.createSourceFile(path, before, ts.ScriptTarget.ESNext, true, kind)
  const comments = new Map<number, string>()
  const read = (ranges: readonly import('typescript').CommentRange[] | undefined): void => {
    for (const r of ranges ?? []) comments.set(r.pos, before.slice(r.pos, r.end))
  }
  const visit = (node: import('typescript').Node): void => {
    // The text of a JSX child can hold `//`; it is not trivia.
    if (node.kind === ts.SyntaxKind.JsxText) return
    const children = node.getChildren(sf)
    if (children.length === 0) {
      read(ts.getLeadingCommentRanges(before, node.getFullStart()))
      read(ts.getTrailingCommentRanges(before, node.getFullStart()))
    }
    for (const child of children) visit(child)
  }
  visit(sf)
  for (const comment of comments.values()) {
    for (const line of comment.split('\n').map((l) => l.trim())) {
      // A line of only `/` and `*` is a frame, not text.
      if (/[^\s/*]/.test(line) && count(after, line) < count(before, line)) return line
    }
  }

  return undefined
}
