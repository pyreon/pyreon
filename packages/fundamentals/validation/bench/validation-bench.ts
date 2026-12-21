/**
 * @pyreon/validation wrapper tax: adapter and bridge overhead over the RAW library call.
 *
 * Run: `bun run bench:validation` (from packages/fundamentals/validation). Harness and measurement contract:
 * `scripts/bench/rivals-harness.ts` (one fresh process per op × path × round, path order rotated per round and per op,
 * cluster-bootstrap CI95 over processes, correctness gate before any timing, a printed sink, no forced GC,
 * NODE_ENV=production in every child). The Pyreon code is imported from SOURCE, so the file always runs from a production
 * bundle (`scripts/bench/folded.ts`), which folds the dev gates as an app's bundler does; a direct
 * `bun bench/validation-bench.ts` re-launches itself through it.
 *
 * WHAT IT MEASURES. @pyreon/validation validates nothing itself: it adapts zod / valibot / arktype (and any Standard
 * Schema) into the shapes Pyreon consumers use. The question is what the wrapper COSTS on top of the library:
 *  - `raw` (baseline): the library's own call (`safeParse` / `v.safeParse` / the arktype type called), its result then
 *    CONSUMED the way the adapter consumes it: on success the parsed value is read; on failure every issue's path and
 *    message are read. Libraries build issue messages lazily (arktype's `message` is a getter, zod formats on demand), and
 *    the adapters read them, so a raw arm that never touched its issues charged the library's own error materialisation
 *    to the wrapper (2026-12 fairness audit).
 *  - `adapter` (the ranked Pyreon arm): `zodSchema(s).parse` / `valibotSchema(s, v.safeParse).parse` /
 *    `arktypeSchema(s).parse`, or `zodSchema(s).validator` in the validator rows.
 *  - `bridge` (Pyreon, diagnostic, non-ranking): the Standard-Schema path, `extractParseFn(rawSchema)` or
 *    `standardSchemaToValidator(rawSchema)`.
 * Every path's result goes through the same consumer for its shape (value field read, or each issue's path and message),
 * so all three do the same observable work.
 *
 * READING THE OUTPUT. The raw library is the baseline, so the adapter can only tie it or be slower: "Pyreon N× SLOWER"
 * against `raw` IS the wrapper tax, and the absolute difference of the medians is the portable number. A win or a loss
 * needs disjoint CI95s; overlap is a tie; one run is first-pass.
 *
 * Correctness gate (before timing): on 8 valid and 8 invalid inputs per library, every path returns the raw library's
 * verdict, the same parsed value on success and the same issues (path joined with ".", message) on failure; the
 * validator rows return the same per-field record from the adapter, the bridge and a record built from the raw issues.
 * A no-op path fails it.
 */
import { ensureFolded } from '../../../../scripts/bench/ensure-folded'
import { type } from 'arktype'
import * as v from 'valibot'
import { z } from 'zod'
import { runRivalBench, type Arm } from '../../../../scripts/bench/rivals-harness'
import { arktypeSchema } from '../src/arktype'
import { extractParseFn, standardSchemaToValidator } from '../src/schema'
import { valibotSchema } from '../src/valibot'
import { zodSchema } from '../src/zod'

ensureFolded(process.argv[1] as string)

// ─── schemas (same logical shape per library) ────────────────────────────────

const zodS = z.object({
  name: z.string().min(1),
  age: z.number().int().nonnegative(),
  email: z.string().email(),
  tags: z.array(z.string()),
})
const valibotS = v.object({
  name: v.pipe(v.string(), v.minLength(1)),
  age: v.pipe(v.number(), v.integer(), v.minValue(0)),
  email: v.pipe(v.string(), v.email()),
  tags: v.array(v.string()),
})
const arktypeS = type({
  name: 'string > 0',
  age: 'number.integer >= 0',
  email: 'string.email',
  tags: 'string[]',
})

interface User {
  name: string
  age: number
  email: string
  tags: string[]
}

// 8 rotating valid inputs + 8 invalid (bad email + negative age)
const VALID: User[] = Array.from({ length: 8 }, (_, i) => ({
  name: `user${i}`,
  age: 20 + i,
  email: `user${i}@example.com`,
  tags: ['a', `t${i}`],
}))
const INVALID: User[] = Array.from({ length: 8 }, (_, i) => ({
  name: `user${i}`,
  age: -1,
  email: 'not-an-email',
  tags: ['a'],
}))

let sink = 0

// ─── consumers: the same observable work for every path ──────────────────────

type Path = readonly (PropertyKey | { key: PropertyKey })[] | undefined
interface RawIssue {
  path?: Path
  message: string
}

/** Read a parsed value (one field). */
const useValue = (x: unknown): void => {
  sink += (x as User).name.length
}
/** Read every issue's path and message (the library's own issue objects). */
const useRawIssues = (issues: readonly RawIssue[]): void => {
  for (let k = 0; k < issues.length; k++) {
    const issue = issues[k] as RawIssue

    sink += issue.message.length + (issue.path?.length ?? 0)
  }
}
/** The adapter / bridge `ParseResult`. */
type Parsed =
  | { ok: true; value: unknown }
  | { ok: false; issues: readonly { path: string; message: string }[] }
const useParsed = (r: Parsed): void => {
  if (r.ok) return useValue(r.value)
  for (let k = 0; k < r.issues.length; k++) {
    const issue = r.issues[k] as { path: string; message: string }

    sink += issue.message.length + issue.path.length
  }
}
/** A per-field error record (validator rows): read every entry. */
const useRecord = (rec: Record<string, unknown>): void => {
  for (const key in rec) sink += key.length + String(rec[key]).length
}

// ─── raw calls, consumed ─────────────────────────────────────────────────────

const zodIssues = (r: ReturnType<typeof zodS.safeParse>): readonly RawIssue[] =>
  r.success ? [] : (r.error.issues as readonly RawIssue[])
const valibotIssues = (r: ReturnType<typeof v.safeParse<typeof valibotS>>): readonly RawIssue[] =>
  r.success ? [] : (r.issues as readonly RawIssue[])
const arkIssues = (r: unknown): readonly RawIssue[] => (r instanceof type.errors ? arkList(r) : [])

/** arktype's `ArkErrors`: an array in some versions, `{ issues }` in others (the adapter handles both the same way). */
const arkList = (r: unknown): readonly RawIssue[] =>
  Array.isArray(r) ? (r as readonly RawIssue[]) : (r as { issues: readonly RawIssue[] }).issues

type LibName = 'zod' | 'valibot' | 'arktype'

const RAW: Record<LibName, (x: unknown) => void> = {
  zod: (x) => {
    const r = zodS.safeParse(x)

    if (r.success) useValue(r.data)
    else useRawIssues(r.error.issues as readonly RawIssue[])
  },
  valibot: (x) => {
    const r = v.safeParse(valibotS, x)

    if (r.success) useValue(r.output)
    else useRawIssues(r.issues as readonly RawIssue[])
  },
  arktype: (x) => {
    const r = arktypeS(x)

    if (r instanceof type.errors) useRawIssues(arkList(r))
    else useValue(r)
  },
}

function adapterOf(lib: LibName): (x: unknown) => Parsed {
  if (lib === 'zod') {
    const a = zodSchema(zodS)

    return (x) => a.parse!(x) as Parsed
  }
  if (lib === 'valibot') {
    const a = valibotSchema(valibotS, v.safeParse)

    return (x) => a.parse!(x) as Parsed
  }
  const a = arktypeSchema(arktypeS as never)

  return (x) => a.parse!(x) as Parsed
}

function bridgeOf(lib: LibName): (x: unknown) => Parsed {
  return extractParseFn(lib === 'zod' ? zodS : lib === 'valibot' ? valibotS : arktypeS) as (
    x: unknown,
  ) => Parsed
}

// ─── arms and ops ────────────────────────────────────────────────────────────

type Id = 'raw' | 'adapter' | 'bridge'

const ARMS: readonly Arm<Id>[] = [
  { id: 'adapter', label: 'Pyreon typed adapter' },
  { id: 'raw', label: 'raw library call (baseline)' },
  { id: 'bridge', label: 'Pyreon Standard-Schema bridge', ranking: false },
]

function rotating(inputs: readonly User[]): () => User {
  let i = 0

  return () => inputs[i++ & 7] as User
}

function parseOp(lib: LibName, kind: 'valid' | 'invalid'): (arm: Id) => () => void {
  return (arm) => {
    const next = rotating(kind === 'valid' ? VALID : INVALID)

    if (arm === 'raw') {
      const raw = RAW[lib]

      return () => raw(next())
    }
    const fn = arm === 'adapter' ? adapterOf(lib) : bridgeOf(lib)

    return () => useParsed(fn(next()))
  }
}

function validatorOp(kind: 'valid' | 'invalid'): (arm: Id) => () => void {
  return (arm) => {
    const next = rotating(kind === 'valid' ? VALID : INVALID)

    if (arm === 'raw') {
      // The Standard-Schema call the bridge makes, with its issues consumed.
      const std = zodS['~standard']

      return () => {
        const r = std.validate(next()) as { issues?: readonly RawIssue[] }

        if (r.issues) useRawIssues(r.issues)
      }
    }
    const fn =
      arm === 'adapter'
        ? zodSchema(zodS).validator
        : standardSchemaToValidator<Record<string, unknown>>(zodS)

    return () => useRecord(fn(next() as never) as Record<string, unknown>)
  }
}

// ─── correctness gate ────────────────────────────────────────────────────────

function fail(msg: string): never {
  throw new Error(`[Pyreon] bench correctness: ${msg}`)
}

const flatten = (p: Path): string =>
  (p ?? []).map((s) => String(typeof s === 'object' && s !== null ? s.key : s)).join('.')
const show = (x: unknown): string => JSON.stringify(x)

/** What the raw library itself says about `x`, in the shape the adapter and the bridge return. Untimed: gate only. */
function rawParsed(lib: 'zod' | 'valibot' | 'arktype', x: unknown): Parsed {
  const raw =
    lib === 'zod' ? zodS.safeParse(x) : lib === 'valibot' ? v.safeParse(valibotS, x) : arktypeS(x)
  const issues =
    lib === 'zod'
      ? zodIssues(raw as never)
      : lib === 'valibot'
        ? valibotIssues(raw as never)
        : arkIssues(raw)

  if (issues.length !== 0) {
    return { ok: false, issues: issues.map((i) => ({ path: flatten(i.path), message: i.message })) }
  }

  return {
    ok: true,
    value:
      lib === 'zod'
        ? (raw as { data: unknown }).data
        : lib === 'valibot'
          ? (raw as { output: unknown }).output
          : raw,
  }
}

function gateParse(): void {
  for (const lib of ['zod', 'valibot', 'arktype'] as const) {
    const adapter = adapterOf(lib)
    const bridge = bridgeOf(lib)

    for (const x of [...VALID, ...INVALID]) {
      const want = rawParsed(lib, x)
      const rawOk = want.ok

      if (rawOk !== VALID.includes(x)) fail(`${lib} raw verdict ${rawOk} for ${show(x)}`)
      for (const [name, fn] of [
        ['adapter', adapter],
        ['bridge', bridge],
      ] as const) {
        const got = fn(x)

        if (show(got) !== show(want)) {
          fail(`${lib} ${name} returned ${show(got)}, the raw library says ${show(want)}`)
        }
      }
    }
  }
}

function gateValidator(): void {
  const adapterV = zodSchema(zodS).validator
  const bridgeV = standardSchemaToValidator<Record<string, unknown>>(zodS)

  for (const x of [...VALID, ...INVALID]) {
    const a = adapterV(x as never)
    const b = bridgeV(x as never)

    if (a instanceof Promise || b instanceof Promise) {
      fail('validator: the sync path returned a Promise')
    }
    const fromRaw: Record<string, string> = {}

    for (const i of zodIssues(zodS.safeParse(x))) fromRaw[flatten(i.path)] ??= i.message
    if (show({ ...a }) !== show(fromRaw) || show({ ...b }) !== show(fromRaw)) {
      fail(
        `validator: adapter ${show({ ...a })} / bridge ${show({ ...b })} differ from the raw issues ${show(fromRaw)}`,
      )
    }
    const accepted = Object.keys(fromRaw).length === 0

    if (accepted !== VALID.includes(x)) fail(`validator: wrong verdict for ${show(x)}`)
  }
}

function gate(): void {
  gateParse()
  gateValidator()
}

await runRivalBench<Id>({
  title: '@pyreon/validation wrapper tax over the raw library (adapter, bridge)',
  pyreon: 'adapter',
  arms: ARMS,
  sink: () => sink,
  gate,
  footnotes: [
    'raw is the baseline the wrapper calls: the adapter can only tie it or be slower, and "Pyreon N× SLOWER" vs raw is the wrapper tax. bridge is a second Pyreon path (non-ranking).',
    "Every path consumes its result the same way (value field read, or every issue's path and message), so lazily built library issues are paid by every arm, raw included.",
  ],
  ops: {
    'zod valid': { make: parseOp('zod', 'valid') },
    'zod invalid (2 issues)': { make: parseOp('zod', 'invalid') },
    'valibot valid': { make: parseOp('valibot', 'valid') },
    'valibot invalid (2 issues)': { make: parseOp('valibot', 'invalid') },
    'arktype valid': { make: parseOp('arktype', 'valid') },
    'arktype invalid (2 issues)': { make: parseOp('arktype', 'invalid') },
    'validator record, zod valid': { make: validatorOp('valid') },
    'validator record, zod invalid': { make: validatorOp('invalid') },
  },
})
