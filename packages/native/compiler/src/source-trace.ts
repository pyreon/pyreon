// Where a position of the parsed text stands in the file as written.
//
// Before the parse a file is rewritten as text: reserved names are renamed, component forms and props get one spelling,
// hooks and imported types are copied in. A line counted in that text is not the author's line. Each step goes through
// `applyEdits`, which notes the edits for the compile that runs, and `writtenAt` follows them back.

import type { WrittenNames } from './written-names'

/** One replacement in a source text; `start === end` inserts. */
export interface Edit {
  readonly start: number
  readonly end: number
  readonly text: string
  /** The names in `text` that the step made up, by what the author calls each. One written in place of a single name needs no entry. */
  readonly names?: ReadonlyMap<string, string> | undefined
  /** The path the author imports from, when `text` imports from another one. */
  readonly module?: string | undefined
}

/** A rewriting step: the text it read, and its edits in the order of the text. Without edits, it kept every line in its place. */
interface Step {
  readonly from: string
  readonly edits?: readonly Edit[]
}

interface Trace {
  /** The file as written. */
  readonly original: string
  /** By the text a step wrote. */
  readonly steps: Map<string, Step>
  /** What the file calls the names that the parsed program has. */
  written?: WrittenNames
}

/** The running compile's trace. It is set for the call of `withSourceTrace` and holds nothing after it. */
let trace: Trace | undefined

/** Run one compile of `original`, with its rewriting steps noted. A compile can start another one (a guard in another file). */
export function withSourceTrace<T>(original: string, compile: () => T): T {
  const outer = trace
  trace = { original, steps: new Map() }
  try {
    return compile()
  } finally {
    trace = outer
  }
}

/** `source` with each edit applied. Of two edits that overlap, the one that starts later is applied. Texts inserted at one place keep their order, before what replaces the text there. */
export function applyEdits(source: string, edits: readonly Edit[]): string {
  const applied: Edit[] = []
  let floor = Number.POSITIVE_INFINITY
  for (const e of [...edits].reverse().sort((a, b) => b.start - a.start || b.end - a.end)) {
    if (e.end > floor) continue
    applied.push(e)
    floor = e.start
  }
  applied.reverse()
  let out = ''
  let at = 0
  for (const e of applied) {
    out += source.slice(at, e.start) + e.text
    at = e.end
  }
  out += source.slice(at)
  note(out, { from: source, edits: applied })

  return out
}

/** Note a step that is not made of edits: `to` is `from` with every line in its place (the Plain Mode pass). */
export function noteSameLines(from: string, to: string): void {
  note(to, { from })
}

function note(to: string, step: Step): void {
  if (trace !== undefined && to !== step.from && !trace.steps.has(to)) trace.steps.set(to, step)
}

/** Note what the file as written calls the names in the program parsed from `text`. Another file that the compile reads has its own. */
export function noteWrittenNames(text: string, written: WrittenNames): void {
  if (trace !== undefined && writtenAt(text, 0)[0] === trace.original) trace.written = written
}

/** `message` of the running compile with the names that the file has. */
export const inWrittenNames = (message: string): string => trace?.written?.inMessage(message) ?? message

/** What the file calls the export that the parsed program has as `name`, in each way it does. */
export const writtenAs = (name: string): readonly string[] => trace?.written?.of(name) ?? [name]

/** The offset in `step.from` of `offset` in `text`, which the step wrote. Inside a replacement it is where the replaced text starts. */
function before(step: Step, text: string, offset: number): number {
  if (step.edits === undefined) return sameLine(step.from, text, offset)
  const { edit, shift } = editAt(step.edits, offset)

  return edit === undefined ? offset - shift : edit.start
}

/** The edit that wrote the place `offset`, and how far the edits above it moved the text. */
function editAt(edits: readonly Edit[], offset: number): { readonly edit: Edit | undefined; readonly shift: number } {
  let shift = 0
  for (const edit of edits) {
    const start = edit.start + shift
    if (offset < start) break
    if (offset < start + edit.text.length) return { edit, shift }
    shift += edit.text.length - (edit.end - edit.start)
  }

  return { edit: undefined, shift }
}

/** The offset in `from` of the line and column that `offset` has in `text`, within the line. */
function sameLine(from: string, text: string, offset: number): number {
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1
  const line = text.slice(0, lineStart).split('\n').length
  let start = 0
  for (let i = 1; i < line; i++) start = from.indexOf('\n', start) + 1
  const end = from.indexOf('\n', start)

  return Math.min(start + offset - lineStart, end === -1 ? from.length : end)
}

/** The text and the offset the author knows for `offset` of `text`: of the file as written, when the steps lead back to it. */
function writtenAt(text: string, offset: number): readonly [string, number] {
  let [current, at] = [text, offset]
  for (const step of stepsBack(text)) {
    at = before(step, current, at)
    current = step.from
  }

  return current === trace?.original ? [current, at] : [text, offset]
}

/** The steps that wrote `text`, the last one first. */
function* stepsBack(text: string): Generator<Step> {
  const seen = new Set<string>()
  for (let current = text; trace !== undefined && current !== trace.original && !seen.has(current); ) {
    const step = trace.steps.get(current)
    if (step === undefined) return
    seen.add(current)
    yield step
    current = step.from
  }
}

const NAME = /^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u

/** The places of `line` where the whole name `name` stands. */
const placesOf = (name: string, line: string): number[] => {
  const word = new RegExp(`(?<![\\p{ID_Continue}$])${name.replaceAll('$', '\\$')}(?![\\p{ID_Continue}$])`, 'gu')

  return [...line.matchAll(word)].map((m) => m.index)
}

/** The name the author wrote for `name`, which stands at `offset` of `text`. */
export function writtenName(text: string, offset: number, name: string): string {
  let [current, at, known] = [text, offset, name]
  for (const step of stepsBack(text)) {
    if (step.edits === undefined) at = samePlace(step.from, current, at, known)
    else {
      const { edit, shift } = editAt(step.edits, at)
      if (edit === undefined) at -= shift
      else {
        const replaced = step.from.slice(edit.start, edit.end)
        // `title` became `props.title`, `Date` became `Date_`: either way the author wrote one name.
        known = edit.names?.get(known) ?? (NAME.test(replaced) && placesOf(known, edit.text).length > 0 ? replaced : known)
        at = edit.start
      }
    }
    current = step.from
  }

  return known
}

/** As `sameLine`, for a name: the same one of its places in the line. The line can hold more or less in between. */
function samePlace(from: string, text: string, offset: number, name: string): number {
  const start = text.lastIndexOf('\n', offset - 1) + 1
  const number = placesOf(name, text.slice(start, offset)).length
  const lineAt = sameLine(from, text, start)
  const end = from.indexOf('\n', lineAt)
  const places = placesOf(name, from.slice(lineAt, end === -1 ? undefined : end))
  const place = places[number] ?? places.at(-1)

  return place === undefined ? sameLine(from, text, offset) : lineAt + place
}

/** The path the author imports from, for an import of `module` that stands at `offset` of `text`. */
export function writtenModule(text: string, offset: number, module: string): string {
  let [current, at] = [text, offset]
  for (const step of stepsBack(text)) {
    const edit = step.edits === undefined ? undefined : editAt(step.edits, at).edit
    if (edit?.module !== undefined) return edit.module
    at = before(step, current, at)
    current = step.from
  }

  return module
}

/** The 1-based `line:column` in the file as written of `offset` in `text`, a text the compile parsed. */
export function writtenLocation(text: string, offset: number): string {
  const [source, at] = writtenAt(text, offset)
  let line = 1
  let lastBreak = -1
  for (let i = source.indexOf('\n'); i !== -1 && i < at; i = source.indexOf('\n', i + 1)) {
    line++
    lastBreak = i
  }

  return `${line}:${at - lastBreak}`
}
