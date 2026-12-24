/**
 * The names in text: comments, test titles, the strings of a manifest and Markdown outside its code. Nothing declares
 * them, so a word is changed only where its package is known:
 *
 * - a name nobody uses for something else (`isSubmitting`) in the files and the documentation page of its package, and in
 *   a file whose code had it changed;
 * - any other (`timeout`) only as code between backticks, and only in a file (or a section of a page) whose code had it
 *   changed, or next to another option that changed.
 */
import { relative } from 'node:path'
import ts from 'typescript'
import type { Edit } from '../packages/tools/cli/src/codemods/one-name/edits'
import { NAME_CHANGES } from '../packages/tools/cli/src/codemods/one-name/names'

/** A part of a file that is text for a person, by its position. */
interface Region {
  start: number
  end: number
}

/** Lines whose text means something else by the word. */
const LEFT: readonly [path: RegExp, word: string, line: RegExp, why: string][] = [
  [/table\.md$|\/table\/(?:README\.md|src\/(?:manifest|flex-render)\.ts)$/, 'rowId', /flexRenderCell|visibleCells|columnId|rowId`?\(row|rowId: string|current row model/i, 'the id of a row: a parameter, or the method of a table state'],
  [/hooks\.md$|\/hooks\/(?:README\.md|src\/)/, 'active', /useWakeLock|useDeviceMotion|useAppState|`supported`/, 'what the device or the app does'],
  [/\/hooks\/src\/useAuth\.ts$/, 'isSigningIn', /native `isSigningIn`/, 'the name in Swift and Kotlin'],
  [/feature\.md$|\/feature\/(?:README\.md|src\/)/, 'isLoading', /UseQueryResult|useList|useById/, 'a query result keeps the name'],
  [/\/zero\/src\/(?:theme|color-mode)\.tsx$/, 'theme', /\.initRef/, 'the name of a counter'],
  [/\/upload\/src\//, 'timeout', /`timeout` error/, 'a kind of upload error'],
]

/** Packages whose objects are those of another package. */
const HANDS_OUT = new Map([['@pyreon/feature', ['@pyreon/form']]])

/** Objects of the platform: their members keep their names. */
const PLATFORM = /\b(?:AbortSignal|dataset|window|document|navigator)\.$/

const WORDS = new Map<string, Map<string, string>>()
for (const c of NAME_CHANGES) {
  if ((c.op !== 'export' && c.op !== 'member' && c.op !== 'call') || c.from === c.to) continue
  const words = WORDS.get(c.pkg) ?? new Map<string, string>()
  WORDS.set(c.pkg, words.set(c.from, c.to))
}

const MODULES = NAME_CHANGES.flatMap((c) => (c.op === 'module' ? [c] : []))

const LISTED = new Set([...WORDS.values()].flatMap((words) => [...words.keys()]))

/** `isSubmitting` is one name; `timeout` is also a word. */
const isDistinct = (word: string): boolean => /^(?:is|[a-z]+)[A-Z]|^[A-Z][a-z]+[A-Z]|serializer$/.test(word)

function markdown(text: string): Region[] {
  const out: Region[] = []
  let start = 0
  for (const fence of text.matchAll(/^([ \t]*)```[\s\S]*?^\1```/gm)) {
    out.push({ start, end: fence.index })
    start = fence.index + fence[0].length
  }

  return [...out, { start, end: text.length }]
}

const TITLES = new Set(['it', 'test', 'describe'])

function source(path: string, text: string): Region[] {
  const out = new Map<number, Region>()
  const sf = ts.createSourceFile(path, text, ts.ScriptTarget.ESNext, true)
  const isManifest = path.endsWith('/src/manifest.ts')
  const comments = (ranges: readonly ts.CommentRange[] | undefined): void => {
    for (const r of ranges ?? []) out.set(r.pos, { start: r.pos, end: r.end })
  }
  /** `it`, `it.each([…])`, `describe.skipIf(x)` */
  const calls = (e: ts.Expression): string => (ts.isIdentifier(e) ? e.text : ts.isPropertyAccessExpression(e) || ts.isCallExpression(e) ? calls(e.expression) : '')
  const visit = (n: ts.Node): void => {
    if (n.kind === ts.SyntaxKind.JsxText) return
    comments(ts.getLeadingCommentRanges(text, n.getFullStart()))
    comments(ts.getTrailingCommentRanges(text, n.getEnd()))
    if (ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n)) {
      const { parent } = n
      const isTitle = ts.isCallExpression(parent) && parent.arguments[0] === n && TITLES.has(calls(parent.expression))
      const isExample = ts.isPropertyAssignment(parent) && parent.name.getText() === 'example'
      if (isTitle || (isManifest && !isExample)) out.set(n.getStart(), { start: n.getStart(), end: n.getEnd() })
    }
    n.forEachChild(visit)
  }
  visit(sf)
  comments(ts.getLeadingCommentRanges(text, sf.endOfFileToken.getFullStart()))

  return [...out.values()]
}

/** The parts of a page that one heading covers. */
function sections(text: string): Region[] {
  const starts = [0, ...[...text.matchAll(/^#{1,4} /gm)].map((m) => m.index)]

  return starts.map((start, i) => ({ start, end: starts[i + 1] ?? text.length }))
}

const within = (r: Region, at: number): boolean => at >= r.start && at < r.end

/** The import paths of the list in a part of the text. */
function modulePaths(text: string, region: Region): Edit[] {
  const out: Edit[] = []
  for (const { from, to } of MODULES) {
    for (let at = text.indexOf(from, region.start); at !== -1 && at < region.end; at = text.indexOf(from, at + 1)) {
      if (!/[\w-]/.test(text[at + from.length] ?? '')) out.push({ start: at, end: at + from.length, text: to })
    }
  }

  return out
}

/** What the code of this part of the text renamed `word` to. */
function renamedInCode(text: string, word: string, part: Region, made: readonly Edit[]): string | undefined {
  // `{ isSubmitting }` became `{ pending: isSubmitting }`: the word itself is not the new name there.
  const edit = made.find((e) => within(part, e.start) && text.slice(e.start, e.end) === word && /^[\w.]+(?:\(\))?$/.test(e.text) && e.text !== word)

  return edit?.text.replace(/\(\)$/, '')
}

/** The words of a package and of the packages whose types it hands out, with their new names. */
function wordsOf(pkg: string): ReadonlyMap<string, string> {
  return new Map([...(HANDS_OUT.get(pkg) ?? []), pkg].flatMap((p) => [...(WORDS.get(p) ?? [])]))
}

/** Most files name nothing of the list: no need to read them. */
function namesAny(text: string, own: ReadonlyMap<string, string>): boolean {
  return MODULES.some(({ from }) => text.includes(from)) || [...own.keys()].some((word) => isDistinct(word) && text.includes(word))
}

/**
 * The edits for the text of one file. `about` is the package it belongs to or documents, `made` the edits its code had, in
 * the same positions.
 */
export function renameText(path: string, text: string, about: string | undefined, made: readonly Edit[]): Edit[] {
  const isPage = /\.mdx?$/.test(path)
  const parts = isPage && about === undefined ? sections(text) : [{ start: 0, end: text.length }]
  const own = wordsOf(about ?? '')
  if (made.length === 0 && !namesAny(text, own)) return []
  const out: Edit[] = []
  for (const region of isPage ? markdown(text) : source(path, text)) {
    /** Simple words the code of this file says nothing about, by the line they are in. */
    const open: { line: number; edit: Edit }[] = []
    const changed = new Set<number>()
    out.push(...modulePaths(text, region))
    for (const m of text.slice(region.start, region.end).matchAll(/(?<![\w$-])[A-Za-z][\w$]*(?![\w$-])/g)) {
      const word = m[0]
      const start = region.start + m.index
      if (!LISTED.has(word) || staysAt(path, text, start, word)) continue
      const before = renamedInCode(text, word, parts.find((p) => within(p, start))!, made)
      const to = before ?? own.get(word)
      const code = isCode(text, region, start)
      if (to === undefined || to === word || !(code || isDistinct(word))) continue
      const line = text.lastIndexOf('\n', start)
      const edit = { start, end: start + word.length, text: code ? to : inProse(text, start, word, to) }
      if (before !== undefined || isDistinct(word)) {
        out.push(edit)
        changed.add(line)
      } else open.push({ line, edit })
    }
    // `{ delay: 1000, maxDelay: 5000 }`: one renamed option says whose options these are.
    out.push(...open.filter(({ line }) => changed.has(line)).map(({ edit }) => edit))
  }

  return out
}

/** `reports selection by rowId` → ``reports selection by `by` ``: the new name can be a word of the sentence. */
function inProse(text: string, at: number, word: string, to: string): string {
  const alone = !/[.<{/`]/.test(text[at - 1] ?? '') && !/^[:=?(./`]/.test(text.slice(at + word.length))

  return alone && /^[a-z]+$/.test(to) ? `\`${to}\`` : to
}

function staysAt(path: string, text: string, at: number, word: string): boolean {
  if (!isDistinct(word) && (PLATFORM.test(text.slice(at - 20, at)) || /['"/]/.test(text[at - 1] ?? '') || /^\.[jt]sx?\b/.test(text.slice(at + word.length)))) return true
  const line = text.slice(text.lastIndexOf('\n', at - 1) + 1, (text.indexOf('\n', at) + 1 || text.length + 1) - 1)

  return LEFT.some(([file, left, says]) => left === word && file.test(path) && says.test(line))
}

/** Whether a position is between backticks on its line. */
function isCode(text: string, region: Region, at: number): boolean {
  const line = Math.max(region.start, text.lastIndexOf('\n', at) + 1)

  return (text.slice(line, at).split('`').length - 1) % 2 === 1
}

/** The package whose folder holds the file, or that a documentation page is about. */
export function packageAt(root: string, path: string, packages: ReadonlyMap<string, { dir: string }>): string | undefined {
  const page = /^docs\/src\/content\/docs\/([\w-]+)\.md$/.exec(path)?.[1]
  if (page !== undefined) return packages.has(`@pyreon/${page}`) ? `@pyreon/${page}` : undefined

  return [...packages].find(([, { dir }]) => path.startsWith(`${relative(root, dir)}/`))?.[0]
}
