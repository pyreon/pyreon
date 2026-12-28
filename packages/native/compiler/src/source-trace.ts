// Where a position of the parsed text stands in the file as written.
//
// Before the parse a file is rewritten as text: reserved names are renamed, component forms and props get one spelling,
// hooks and imported types are copied in. A line counted in that text is not the author's line. Each step goes through
// `applyEdits`, which notes the edits for the compile that runs, and `writtenAt` follows them back.

/** One replacement in a source text; `start === end` inserts. */
export interface Edit {
  readonly start: number
  readonly end: number
  readonly text: string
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

/** `source` with each edit applied. Of two edits that overlap, the one that starts later is applied. */
export function applyEdits(source: string, edits: readonly Edit[]): string {
  const applied: Edit[] = []
  let floor = Number.POSITIVE_INFINITY
  for (const e of [...edits].sort((a, b) => b.start - a.start)) {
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

/** The offset in `step.from` of `offset` in `text`, which the step wrote. Inside a replacement it is where the replaced text starts. */
function before(step: Step, text: string, offset: number): number {
  if (step.edits === undefined) return sameLine(step.from, text, offset)
  let shift = 0
  for (const e of step.edits) {
    const start = e.start + shift
    if (offset < start) break
    if (offset < start + e.text.length) return e.start
    shift += e.text.length - (e.end - e.start)
  }

  return offset - shift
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
  if (trace === undefined) return [text, offset]
  let [current, at] = [text, offset]
  const seen = new Set<string>()
  while (current !== trace.original) {
    const step = trace.steps.get(current)
    if (step === undefined || seen.has(current)) return [text, offset]
    seen.add(current)
    at = before(step, current, at)
    current = step.from
  }

  return [current, at]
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
