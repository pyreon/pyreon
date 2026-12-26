/**
 * Count the steps a backtracking regular expression takes: a load-immune proof
 * that a pattern runs in linear time.
 *
 * `countStringOps` says WHICH patterns ran; it cannot say what one execution
 * cost, because a JavaScript engine does not expose that. This module runs the
 * pattern on a small backtracking matcher with the same search order as
 * irregexp (leftmost alternative first, greedy before lazy) and counts every
 * instruction. The count is a pure function of the pattern and the input, so a
 * test compares two input sizes without a clock.
 *
 * Every counted execution is checked against the engine's own verdict, so the
 * matcher cannot drift from the real semantics unnoticed. Syntax it does not
 * model (lookbehind, backreferences, the `v` flag) throws.
 */

type CharTest = (char: string) => boolean

/** What must hold at a position without consuming a character: `^`, `$`, `\b`, `\B`. */
type Assertion = { op: 'start' } | { op: 'end' } | { op: 'boundary'; negated: boolean }

type Instruction =
  | { op: 'char'; test: CharTest }
  | { op: 'split'; first: number; second: number }
  | { op: 'jump'; to: number }
  | Assertion
  | { op: 'look'; negated: boolean; program: Instruction[] }
  | { op: 'mark'; slot: number }
  | { op: 'progress'; slot: number }
  | { op: 'match' }

type Emit = (out: Instruction[]) => void

interface Compiled {
  program: Instruction[]
  /** One test per distinct single-character atom of the pattern. */
  atoms: Map<string, CharTest>
  /** See `representatives`, which fills it. */
  representatives?: string[]
}

const LINE_END = /[\n\r\u2028\u2029]/
const WORD = /\w/

/** Least and most repeats of the one-character quantifiers. */
const SIGNS: Record<string, readonly [min: number, max: number]> = {
  '*': [0, Infinity],
  '+': [1, Infinity],
  '?': [0, 1],
}

/** Least and most repeats of `{low}`, `{low,}` and `{low,high}`. */
function braceBounds(low: string, comma: string, high: string): readonly [min: number, max: number] {
  if (comma === '') return [Number(low), Number(low)]

  return [Number(low), high === '' ? Infinity : Number(high)]
}

function unsupported(source: string, what: string): Error {
  return new Error(`[Pyreon] countRegexSteps does not model ${what} (in /${source}/).`)
}

/** Verdicts one atom keeps. An input under test has a few distinct characters; past the bound the cache starts over. */
const VERDICTS_MAX = 1024

/** Whether one character matches the atom `text`, asked of the engine and remembered for the characters in use. */
function charTest(text: string, flags: string): CharTest {
  const single = new RegExp(`^(?:${text})$`, flags)
  const verdicts = new Map<string, boolean>()

  return (char) => {
    let verdict = verdicts.get(char)

    if (verdict === undefined) {
      verdict = nativeExec.call(single, char) !== null
      if (verdicts.size >= VERDICTS_MAX) verdicts.clear()
      verdicts.set(char, verdict)
    }

    return verdict
  }
}

/** `first|rest`, leftmost first. */
function either(first: Emit, rest: Emit): Emit {
  return (out) => {
    const split = { op: 'split' as const, first: out.length + 1, second: 0 }

    out.push(split)
    first(out)

    const jump = { op: 'jump' as const, to: 0 }

    out.push(jump)
    split.second = out.length
    rest(out)
    jump.to = out.length
  }
}

/** `split` into a loop body and its exit, trying the body first unless `lazy`. */
function branch(out: Instruction[], lazy: boolean): (exit: number) => void {
  const split = { op: 'split' as const, first: 0, second: 0 }
  const enter = out.push(split)

  return (exit) => {
    split.first = lazy ? exit : enter
    split.second = lazy ? enter : exit
  }
}

/** `body{min,max}`. An unbounded loop stops when a round consumes nothing. */
function repeated(body: Emit, min: number, max: number, lazy: boolean, slot: number): Emit {
  return (out) => {
    for (let i = 0; i < min; i++) body(out)

    if (max === Infinity) {
      const loop = out.length
      const close = branch(out, lazy)

      out.push({ op: 'mark', slot })
      body(out)
      out.push({ op: 'progress', slot }, { op: 'jump', to: loop })
      close(out.length)

      return
    }

    const open: Array<(exit: number) => void> = []

    for (let i = min; i < max; i++) {
      open.push(branch(out, lazy))
      body(out)
    }
    for (const close of open) close(out.length)
  }
}

/** Parse `re` into a backtracking program. Single characters are tested by the engine itself. */
function compile(re: RegExp): Compiled {
  const { source } = re

  if (re.flags.includes('v')) throw unsupported(source, 'the v flag')

  const atoms = new Map<string, CharTest>()
  const atomFlags = re.flags.replace(/[^isu]/g, '')
  let at = 0
  let slots = 0

  function atom(text: string): Emit {
    const test = atoms.get(text) ?? charTest(text, atomFlags)

    atoms.set(text, test)

    return (out) => out.push({ op: 'char', test })
  }

  function alternation(): Emit {
    const branches = [sequence()]

    while (source[at] === '|') {
      at++
      branches.push(sequence())
    }

    return branches.reduceRight((rest, first) => either(first, rest))
  }

  function sequence(): Emit {
    const parts: Emit[] = []

    while (at < source.length && source[at] !== '|' && source[at] !== ')') parts.push(term())

    return (out) => {
      for (const part of parts) part(out)
    }
  }

  function term(): Emit {
    const char = source[at] as string

    if (char === '^') {
      at++

      return (out) => out.push({ op: 'start' })
    }

    if (char === '$') {
      at++

      return (out) => out.push({ op: 'end' })
    }

    if (char === '\\' && /[bB]/.test(source[at + 1] ?? '')) {
      const negated = source[at + 1] === 'B'

      at += 2

      return (out) => out.push({ op: 'boundary', negated })
    }

    return quantified(char === '(' ? group() : atom(atomSource()))
  }

  function group(): Emit {
    const opening = /^\((?:\?(?:[:=!]|<[^=!>][^>]*>|(<[=!])))?/.exec(source.slice(at))

    if (opening === null || opening[1] !== undefined) throw unsupported(source, 'this group')

    at += opening[0].length

    const body = alternation()

    at++

    if (opening[0] !== '(?=' && opening[0] !== '(?!') return body

    const program: Instruction[] = []

    body(program)
    program.push({ op: 'match' })

    return (out) => out.push({ op: 'look', negated: opening[0] === '(?!', program })
  }

  /** The source text of one single-character atom: a class, an escape or a literal. */
  function atomSource(): string {
    const from = at

    if (source[at] === '[') {
      while (source[at] !== ']') at += source[at] === '\\' ? 2 : 1
      at++
    } else if (source[at] === '\\') {
      const escape = /^\\(?:[pPu]\{[^}]*\}|u[\da-fA-F]{4}|x[\da-fA-F]{2}|c[A-Za-z]|[^1-9k])/.exec(source.slice(at))

      if (escape === null) throw unsupported(source, 'a backreference')

      at += escape[0].length
    } else {
      at += re.unicode ? String.fromCodePoint(source.codePointAt(at) as number).length : 1
    }

    return source.slice(from, at)
  }

  function quantified(body: Emit): Emit {
    // The digits of `high` need the comma in front of them, so each digit is read once.
    const quantifier = /^(?:([*+?])|\{(\d+)(?:(,)(\d*))?\})(\??)/.exec(source.slice(at))

    if (quantifier === null) return body

    at += quantifier[0].length

    const [, sign, low, comma, high, lazy] = quantifier
    const [min, max] = SIGNS[sign ?? ''] ?? braceBounds(low ?? '', comma ?? '', high ?? '')

    return repeated(body, min, max, lazy === '?', slots++)
  }

  const program: Instruction[] = []

  alternation()(program)

  if (at < source.length) throw unsupported(source, `the syntax at ${at}`)

  program.push({ op: 'match' })

  return { program, atoms }
}

const nativeExec = RegExp.prototype.exec
/** Programs by pattern text. A test runs a few dozen patterns; past the bound the cache starts over. */
const compiledCache = new Map<string, Compiled>()
const COMPILED_MAX = 256

function compiled(re: RegExp): Compiled {
  const key = String(re)
  let entry = compiledCache.get(key)

  if (entry === undefined) {
    entry = compile(re)
    if (compiledCache.size >= COMPILED_MAX) compiledCache.clear()
    compiledCache.set(key, entry)
  }

  return entry
}

interface Budget {
  steps: number
  limit: number
}

interface Thread {
  pc: number
  pos: number
  /** Loop entry positions, one per quantifier; copied on write. */
  marks: readonly number[]
}

/** The character at `pos` as `re` reads it (a code point with the `u` flag), empty at the end. */
function charAt(re: RegExp, input: string, pos: number): string {
  if (pos >= input.length) return ''

  return re.unicode ? String.fromCodePoint(input.codePointAt(pos) as number) : (input[pos] as string)
}

/** Whether the assertion `^`, `$`, `\b` or `\B` holds at `pos`. */
function holds(re: RegExp, step: Assertion, input: string, pos: number): boolean {
  if (step.op === 'boundary') return (WORD.test(input[pos - 1] ?? '') !== WORD.test(input[pos] ?? '')) !== step.negated

  const [edge, beyond] = step.op === 'start' ? [0, pos - 1] : [input.length, pos]

  return pos === edge || (re.multiline && LINE_END.test(input[beyond] as string))
}

/** Run `program` at `from`; the end of the match, or -1. Stops when the budget is spent. */
function runAt(re: RegExp, program: Instruction[], input: string, from: number, budget: Budget): number {
  const pending: Thread[] = [{ pc: 0, pos: from, marks: [] }]

  while (pending.length > 0) {
    let { pc, pos, marks } = pending.pop() as Thread
    let alive = true

    while (alive) {
      if (++budget.steps > budget.limit) return -1

      const step = program[pc] as Instruction

      pc++

      switch (step.op) {
        case 'char': {
          const char = charAt(re, input, pos)

          alive = char !== '' && step.test(char)
          pos += char.length
          break
        }
        case 'split':
          pending.push({ pc: step.second, pos, marks })
          pc = step.first
          break
        case 'jump':
          pc = step.to
          break
        case 'start':
        case 'end':
        case 'boundary':
          alive = holds(re, step, input, pos)
          break
        case 'look':
          alive = (runAt(re, step.program, input, pos, budget) !== -1) !== step.negated
          break
        case 'mark': {
          const next = [...marks]

          next[step.slot] = pos
          marks = next
          break
        }
        case 'progress':
          alive = marks[step.slot] !== pos
          break
        case 'match':
          return pos
      }
    }
  }

  return -1
}

export interface RegexStepsTrace<T> {
  result: T
  /** Matcher steps over every regex execution of the call. */
  steps: number
  /** The patterns that ran, one entry per distinct pattern. */
  regexes: RegExp[]
  /** The pattern that spent the step limit, or `null`. Its execution reported "no match". */
  exceeded: RegExp | null
}

/**
 * Run the SYNCHRONOUS `fn` and count the matcher steps of every regular
 * expression it executes (`test`, `match`, `replace`, `split`, …: all of them
 * reach `RegExp.prototype.exec` once it is patched).
 */
export function countRegexSteps<T>(fn: () => T, limit = 5_000_000): RegexStepsTrace<T> {
  const proto = RegExp.prototype as { exec: (this: RegExp, input: string) => RegExpExecArray | null }
  const budget: Budget = { steps: 0, limit }
  const regexes = new Map<string, RegExp>()
  let exceeded: RegExp | null = null

  function counted(this: RegExp, value: string): RegExpExecArray | null {
    // The matcher's own patterns run on the engine, uncounted.
    proto.exec = nativeExec
    try {
      const input = String(value)
      const { program } = compiled(this)
      const from = this.global || this.sticky ? this.lastIndex : 0
      const lastStart = this.sticky ? from : input.length
      let end = -1
      let start = from

      regexes.set(String(this), this)
      for (; start <= lastStart && end === -1 && budget.steps <= limit; start++) {
        end = runAt(this, program, input, start, budget)
      }

      if (budget.steps > limit) {
        exceeded ??= this
        this.lastIndex = 0

        return null
      }

      const native = nativeExec.call(this, input)
      const nativeEnd = native === null ? -1 : native.index + native[0].length

      if (nativeEnd !== end) {
        throw new Error(`[Pyreon] countRegexSteps disagrees with the engine on ${String(this)} and ${JSON.stringify(input.slice(0, 80))}: ${end} instead of ${nativeEnd}.`)
      }

      return native
    } finally {
      proto.exec = counted
    }
  }

  proto.exec = counted
  try {
    const result = fn()

    return { result, steps: budget.steps, regexes: [...regexes.values()], exceeded }
  } finally {
    proto.exec = nativeExec
  }
}

/** What tells `char` apart for `re`: the atoms it satisfies, and what `^`, `$` and `\b` see in it. */
function signature(re: RegExp, char: string): { atoms: string; text: string } {
  let atoms = ''

  for (const test of compiled(re).atoms.values()) atoms += test(char) ? '1' : '0'

  return { atoms, text: `${atoms}${LINE_END.test(char) ? '1' : '0'}${WORD.test(char) ? '1' : '0'}` }
}

/**
 * One character for every distinct signature that satisfies an atom, over the
 * first two Unicode planes (Latin-1 without the `u` flag), so every way in which
 * the atoms of a pattern can overlap is represented.
 */
function representatives(re: RegExp): string[] {
  const entry = compiled(re)

  if (entry.representatives !== undefined) return entry.representatives

  const seen = new Map<string, string>()
  const last = re.unicode ? 0x1ffff : 0xff

  for (let code = 0; code <= last; code++) {
    if (code >= 0xd800 && code <= 0xdfff) continue

    const char = String.fromCodePoint(code)
    const { atoms, text } = signature(re, char)

    if (atoms.includes('1') && !seen.has(text)) seen.set(text, char)
  }

  entry.representatives = [...seen.values()]

  return entry.representatives
}

export interface PumpOptions {
  /** Repetitions of the unit in the small run (default 64); the large run has four times as many. */
  size?: number
}

/**
 * Look for an input on which the regular expressions behind `run` cost more
 * than linear time, and describe it; `null` when none is found.
 *
 * `samples` are inputs `run` accepts. After every prefix of a sample, one unit
 * is repeated: each stretch of up to three characters of the samples, and one
 * character for every distinct combination of the atoms in the patterns that
 * ran (a line break and a word character count as different from others). The
 * input ends there, or goes on with U+0001 or with the rest of the sample. At
 * four times the size, a linear cost is at most four times the cost plus a
 * constant; anything above that is reported.
 */
export function superLinearInput(
  run: (input: string) => unknown,
  samples: readonly string[],
  options: PumpOptions = {},
): string | null {
  if (samples.length === 0) throw new Error('[Pyreon] superLinearInput needs a sample: an input `run` accepts, to start from.')

  const size = options.size ?? 64
  const regexes = samples.flatMap((sample) => countRegexSteps(() => run(sample)).regexes)
  // Texts whose characters have the same signatures take the same steps: one of them is enough.
  const keyOf = (text: string) => [...text].map((char) => regexes.map((re) => signature(re, char).text).join('')).join()
  const units = new Map<string, string>()
  const add = (text: string) => {
    const key = keyOf(text)

    if (!units.has(key)) units.set(key, text)
  }
  /** By the key of the prefix: the prefix, and what may follow the repeated unit. */
  const places = new Map<string, { prefix: string; suffixes: Map<string, string> }>()
  const addPlace = (prefix: string, rest: string) => {
    const key = keyOf(prefix)
    // U+0001 is in no format's alphabet: it makes the match fail at the very end.
    const place = places.get(key) ?? { prefix, suffixes: new Map([['', ''], [keyOf('\u0001'), '\u0001']]) }

    // A function may drop U+0001 before its patterns run; it keeps the rest of a sample.
    if (!place.suffixes.has(keyOf(rest))) place.suffixes.set(keyOf(rest), rest)
    places.set(key, place)
  }

  for (const sample of samples) {
    const chars = [...sample]

    for (let i = 0; i <= chars.length; i++) addPlace(chars.slice(0, i).join(''), chars.slice(i).join(''))
    for (let i = 0; i < chars.length; i++) {
      for (let width = 1; width <= 3; width++) add(chars.slice(i, i + width).join(''))
    }
  }
  for (const re of regexes) for (const char of representatives(re)) add(char)

  for (const { prefix, suffixes } of places.values()) {
    for (const unit of units.values()) {
      for (const suffix of suffixes.values()) {
        const shape = `${JSON.stringify(prefix)} + ${JSON.stringify(unit)}.repeat(n) + ${JSON.stringify(suffix)}`
        const measure = (n: number) => {
          const input = prefix + unit.repeat(n) + suffix

          return countRegexSteps(() => run(input), 10_000 + 1000 * input.length)
        }
        const small = measure(size)
        const large = small.exceeded === null ? measure(size * 4) : small

        if (large.exceeded !== null) return `${String(large.exceeded)} on ${shape}: more than 1000 steps per character`

        if (large.steps > 4 * (small.steps + size)) return `${shape}: ${small.steps} steps for n = ${size}, ${large.steps} for n = ${size * 4}`
      }
    }
  }

  return null
}
