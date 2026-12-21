/**
 * @pyreon/time vs native Date, Temporal, date-fns (+ @date-fns/tz), Day.js (utc + timezone plugins) and Luxon.
 *
 * Run: `bun run bench:rivals` (from packages/fundamentals/time). Harness and measurement contract:
 * `scripts/bench/rivals-harness.ts` (one fresh bun process per op × arm × round, cluster-bootstrap CI95 over processes,
 * correctness gate before any timing, no forced GC, NODE_ENV=production). Engine: Bun / JavaScriptCore. Intl-backed rows
 * (zone conversion) depend on the engine's Intl; V8 numbers are not measured here.
 *
 * FRAMING. Two sets of plain-date rows, each labelled in its name:
 *  - "(ISO in, ISO out)": an ISO string arrives and an ISO string leaves (props, JSON, URLs). This is @pyreon/time's own
 *    model. Temporal, Luxon, Day.js and date-fns pay parse and format on every call here.
 *  - "(object in, object out)": each library keeps its own value between calls (Temporal `PlainDate`, Luxon
 *    `DateTime`, Day.js `Dayjs`, date-fns and the Date floor a `Date`), built outside the timed region, and the op returns
 *    the same kind of value; the result is used through one field read (day of month), never serialised. Pyreon's value
 *    type is the ISO string, so its arm does the same calls as in the ISO rows. Code that holds library objects across
 *    many operations pays this, not the ISO row.
 *
 * ZONE ROWS USE A NEW INSTANT ON EVERY CALL. @pyreon/time keeps a small per-zone table of recently computed offsets keyed
 * by the exact second (`src/zone.ts`); other libraries cache too. Cycling a handful of fixed instants measured those
 * caches (the 2026-12 fairness audit found the old 8-instant rows were a 100% hit for Pyreon). The zone streams below hold
 * about 64,000 distinct whole-second instants (and wall times) spread over 2026 by a stride, visited in a permuted order,
 * and a process never makes more calls than the stream holds, so no call in any arm repeats an earlier input.
 *
 * GROUND TRUTH. The gate compares every arm's output, for every input, with `Temporal` (the platform reference) before
 * timing; an arm that skips work or gets a month-end wrong fails it. Inputs are chosen away from DST transitions for the
 * zone rows (the libraries resolve a gap or overlap differently, and that is a correctness comparison, not a speed one).
 *
 * ARMS, each used the way its docs recommend:
 *  - Pyreon: `@pyreon/time/core` functions on strings and numbers.
 *  - Date (floor, non-ranking): hand-written UTC `Date` code, the cheapest thing a developer would write. Zone rows use
 *    one cached `Intl.DateTimeFormat` and the standard offset-guess loop.
 *  - Temporal: native `Temporal.PlainDate` / `Instant.toZonedDateTimeISO`.
 *  - date-fns 4: `parseISO`, `addDays`, `addMonths`, `differenceInCalendarDays`, `startOfWeek`, `eachDayOfInterval`;
 *    zones through the official companion `@date-fns/tz` (`TZDate`).
 *  - Day.js: `dayjs(...)` with the `utc`, `timezone` and `isoWeek` plugins; zones through `dayjs.tz`.
 *  - Luxon 3: `DateTime.fromISO`, `plus`, `diff`, `startOf`; zones through a reused `IANAZone` instance.
 * date-fns, Day.js and Luxon run in the machine's local zone for the plain-date rows (their documented default).
 */
import { ensureFolded } from '../../../../scripts/bench/ensure-folded'
import { runRivalBench, type Arm } from '../../../../scripts/bench/rivals-harness'
import { dateApi, dateObjApi } from './arms/date'
import { dateFnsApi, dateFnsObjApi } from './arms/date-fns'
import { dayjsApi, dayjsObjApi } from './arms/dayjs'
import { luxonApi, luxonObjApi } from './arms/luxon'
import { pyreonApi, pyreonObjApi } from './arms/pyreon'
import { temporalApi, temporalObjApi } from './arms/temporal'
import {
  type Api,
  DATES,
  INSTANTS,
  MONTH_ENDS,
  MONTHS,
  type ObjApi,
  PAIRS,
  WALLS,
  ZONE,
} from './arms/common'

// The Pyreon arm imports SOURCE, whose dev gates read `process.env.NODE_ENV` on every call, while the rivals are published
// builds. Always run from a production bundle (`scripts/bench/folded.ts` folds NODE_ENV to a constant, as an app's
// bundler does); a direct `bun bench/time-rivals.ts` re-launches itself through it.
ensureFolded(process.argv[1] as string)

type Id = 'pyreon' | 'date' | 'temporal' | 'date-fns' | 'dayjs' | 'luxon'

const ARMS: readonly Arm<Id>[] = [
  { id: 'pyreon', label: 'Pyreon' },
  { id: 'date', label: 'Date (hand-written UTC code)', ranking: false },
  { id: 'temporal', label: 'Temporal (native)' },
  { id: 'date-fns', label: 'date-fns (+ @date-fns/tz)', pkg: 'date-fns' },
  { id: 'dayjs', label: 'Day.js (utc, timezone, isoWeek)', pkg: 'dayjs' },
  { id: 'luxon', label: 'Luxon', pkg: 'luxon' },
]

let sink = 0

/** Timed calls per process in the zone rows: warm-up + windows × calls. The streams below must be longer. */
const ZONE_WARMUP = 2_000
const ZONE_RUNS = 11
const ZONE_ITERS = 5_000

/**
 * The zone-row streams: 65,536 whole-second instants 481 s apart cover 2026 (364.8 days); entry j is instant
 * `(j × 40,503) mod 65,536` of that grid, so consecutive calls jump across the year instead of walking it. 40,503 is odd,
 * so the mapping is a permutation and every instant is distinct. Days within two of a Prague transition are left out,
 * because the libraries resolve a gap or an overlap differently. Seconds only: no arm has to print milliseconds.
 */
const YEAR_START = Date.UTC(2026, 0, 1)
const TRANSITIONS = [Date.UTC(2026, 2, 29, 1), Date.UTC(2026, 9, 25, 1)]
const GRID = 65_536
const STREAM_INSTANTS: readonly number[] = Array.from(
  { length: GRID },
  (_, j) => YEAR_START + ((j * 40_503) % GRID) * 481_000,
).filter((t) => TRANSITIONS.every((x) => Math.abs(t - x) > 2 * 86_400_000))
/** The same instants' UTC fields read as Prague wall times (distinct strings, also away from the transitions). */
const STREAM_WALLS: readonly string[] = STREAM_INSTANTS.map((t) =>
  new Date(t).toISOString().slice(0, 19),
)

if (
  new Set(STREAM_INSTANTS).size !== STREAM_INSTANTS.length ||
  new Set(STREAM_WALLS).size !== STREAM_WALLS.length
) {
  throw new Error('[Pyreon] bench setup: the zone streams must hold distinct inputs')
}
if (ZONE_WARMUP + ZONE_RUNS * ZONE_ITERS > STREAM_INSTANTS.length) {
  throw new Error(
    `[Pyreon] bench setup: a zone row makes ${ZONE_WARMUP + ZONE_RUNS * ZONE_ITERS} calls but the stream holds ${STREAM_INSTANTS.length}; inputs would repeat`,
  )
}

/** Every input once, in order; throws instead of wrapping, so no zone-row call can repeat an earlier input. */
function stream<T>(items: readonly T[]): () => T {
  let i = 0

  return () => {
    if (i === items.length) {
      throw new Error('[Pyreon] bench: zone stream exhausted; an input would repeat')
    }

    return items[i++] as T
  }
}

function build(id: Id): Api {
  switch (id) {
    case 'pyreon':
      return pyreonApi()
    case 'date':
      return dateApi()
    case 'temporal':
      return temporalApi()
    case 'date-fns':
      return dateFnsApi()
    case 'dayjs':
      return dayjsApi()
    case 'luxon':
      return luxonApi()
  }
}

function buildObj(id: Id): ObjApi<unknown> {
  switch (id) {
    case 'pyreon':
      return pyreonObjApi() as ObjApi<unknown>
    case 'date':
      return dateObjApi() as ObjApi<unknown>
    case 'temporal':
      return temporalObjApi() as ObjApi<unknown>
    case 'date-fns':
      return dateFnsObjApi() as ObjApi<unknown>
    case 'dayjs':
      return dayjsObjApi() as ObjApi<unknown>
    case 'luxon':
      return luxonObjApi() as ObjApi<unknown>
  }
}

/** Every arm must equal Temporal on every input of every op, in both the ISO and the object rows. */
function gate(): void {
  const truth = temporalApi()

  for (const id of ARMS.map((a) => a.id)) {
    const api = build(id)
    const bad = (op: string, input: unknown, got: unknown, want: unknown): never => {
      throw new Error(
        `[Pyreon] bench correctness: ${id} ${op}(${JSON.stringify(input)}): got ${JSON.stringify(got)}, Temporal says ${JSON.stringify(want)}`,
      )
    }
    const check = <T>(op: string, input: unknown, got: T, want: T): void => {
      if (JSON.stringify(got) !== JSON.stringify(want)) bad(op, input, got, want)
    }

    for (const d of DATES) {
      check('addDays', d, api.addDays(d), truth.addDays(d))
      check('startOfWeek', d, api.startOfWeek(d), truth.startOfWeek(d))
      check('startOfMonth', d, api.startOfMonth(d), truth.startOfMonth(d))
      check('parse', d, api.parse(d), truth.parse(d))
    }
    for (const d of MONTH_ENDS) check('addMonths', d, api.addMonths(d), truth.addMonths(d))
    for (const [a, b] of PAIRS) {
      check('diffDays', [a, b], api.diffDays(a, b), truth.diffDays(a, b))
      check('isBefore', [a, b], api.isBefore(a, b), truth.isBefore(a, b))
    }
    for (const m of MONTHS) check('grid', m, api.grid(m), truth.grid(m))
    // A wall time is compared as a value: @pyreon/time prints the shortest exact ISO form (`T01:00`), the others always print seconds.
    const wall = (iso: string): string => (iso.length === 16 ? `${iso}:00` : iso)
    for (const t of [...INSTANTS, ...STREAM_INSTANTS]) {
      check('toWall', t, wall(api.toWall(t)), wall(truth.toWall(t)))
    }
    for (const w of [...WALLS, ...STREAM_WALLS]) {
      check('toInstant', w, api.toInstant(w), truth.toInstant(w))
    }

    // Object rows: the value an op returns, serialised here (outside any timed region), must match the ISO truth, and
    // `read` must return that value's day of month.
    const o = buildObj(id)
    const day = (iso: string): number => Number(iso.slice(8, 10))
    const checkObj = (op: string, input: unknown, got: unknown, want: string): void => {
      check(`${op} (object)`, input, o.iso(got), want)
      check(`${op} (object) read`, input, o.read(got), day(want))
    }

    for (const d of DATES) {
      checkObj('addDays', d, o.addDays(o.from(d)), truth.addDays(d))
      checkObj('startOfWeek', d, o.startOfWeek(o.from(d)), truth.startOfWeek(d))
      checkObj('startOfMonth', d, o.startOfMonth(o.from(d)), truth.startOfMonth(d))
    }
    for (const d of MONTH_ENDS) checkObj('addMonths', d, o.addMonths(o.from(d)), truth.addMonths(d))
    for (const [a, b] of PAIRS) {
      check('diffDays (object)', [a, b], o.diffDays(o.from(a), o.from(b)), truth.diffDays(a, b))
      check('isBefore (object)', [a, b], o.isBefore(o.from(a), o.from(b)), truth.isBefore(a, b))
    }
  }
}

/** Loads ICU's en-US and Prague data in this process, so a cold row measures a library's own initialisation and not who touched ICU first. */
function warmIcu(): void {
  sink += new Intl.DateTimeFormat('en-US', { timeZone: ZONE, year: 'numeric' }).format(0).length
}

function cycle<T>(items: readonly T[]): () => T {
  let i = 0

  return () => items[i++ % items.length] as T
}

/** The object rows' fixture: each input built once, untimed, as the arm's own value. */
function objects(o: ObjApi<unknown>, items: readonly string[]): () => unknown {
  return cycle(items.map((d) => o.from(d)))
}
function objectPairs(o: ObjApi<unknown>): () => readonly [unknown, unknown] {
  return cycle(PAIRS.map(([a, b]) => [o.from(a), o.from(b)] as const))
}

const ZONE_SPEC = { iters: ZONE_ITERS, runs: ZONE_RUNS, warmup: ZONE_WARMUP } as const

await runRivalBench<Id>({
  title: '@pyreon/time vs Date, Temporal, date-fns, Day.js and Luxon',
  pyreon: 'pyreon',
  arms: ARMS,
  sink: () => sink,
  gate,
  footnotes: [
    '"(ISO in, ISO out)" is @pyreon/time\'s own model: the object libraries parse and format on every call there. "(object in, object out)" rows hand each library its own pre-built value and read one field of the result; Pyreon\'s value is the ISO string, so its calls are the same in both sets.',
    'Every arm matches Temporal on every input of every row (gate above). Plain-date rows: date-fns, Day.js and Luxon run in the local zone (their default); Pyreon, Temporal and Date are zone-free.',
    'Zone rows: every call in every arm converts an instant (or wall time) no earlier call in that process used, so no per-instant offset cache can answer it.',
    'Date is a hand-written floor (non-ranking). Zone rows avoid DST transitions on purpose; the libraries differ in how they resolve a gap or overlap (only Pyreon and Temporal implement all four Temporal modes).',
    "Cold rows are the first call in a fresh process (one sample per round) after ICU en-US and Prague data were warmed for every arm: they include each library's own lazy initialisation (its formatter construction and caches).",
  ],
  ops: {
    'add 1 day (ISO in, ISO out)': {
      make: (id) => {
        const a = build(id)
        const n = cycle(DATES)
        return () => {
          sink += a.addDays(n()).length
        }
      },
    },
    'add 1 day (object in, object out)': {
      make: (id) => {
        const o = buildObj(id)
        const n = objects(o, DATES)
        return () => {
          sink += o.read(o.addDays(n()))
        }
      },
    },
    'add 1 month, clamps month ends (ISO in, ISO out)': {
      make: (id) => {
        const a = build(id)
        const n = cycle(MONTH_ENDS)
        return () => {
          sink += a.addMonths(n()).length
        }
      },
    },
    'add 1 month, clamps month ends (object in, object out)': {
      make: (id) => {
        const o = buildObj(id)
        const n = objects(o, MONTH_ENDS)
        return () => {
          sink += o.read(o.addMonths(n()))
        }
      },
    },
    'diff in days (ISO in)': {
      make: (id) => {
        const a = build(id)
        const n = cycle(PAIRS)
        return () => {
          const p = n()
          sink += a.diffDays(p[0], p[1])
        }
      },
    },
    'diff in days (object in)': {
      make: (id) => {
        const o = buildObj(id)
        const n = objectPairs(o)
        return () => {
          const p = n()
          sink += o.diffDays(p[0], p[1])
        }
      },
    },
    'compare, isBefore (ISO in)': {
      make: (id) => {
        const a = build(id)
        const n = cycle(PAIRS)
        return () => {
          const p = n()
          sink += a.isBefore(p[0], p[1]) ? 1 : 0
        }
      },
    },
    'compare, isBefore (object in)': {
      make: (id) => {
        const o = buildObj(id)
        const n = objectPairs(o)
        return () => {
          const p = n()
          sink += o.isBefore(p[0], p[1]) ? 1 : 0
        }
      },
    },
    'start of week, Monday (ISO in, ISO out)': {
      make: (id) => {
        const a = build(id)
        const n = cycle(DATES)
        return () => {
          sink += a.startOfWeek(n()).length
        }
      },
    },
    'start of week, Monday (object in, object out)': {
      make: (id) => {
        const o = buildObj(id)
        const n = objects(o, DATES)
        return () => {
          sink += o.read(o.startOfWeek(n()))
        }
      },
    },
    'start of month (ISO in, ISO out)': {
      make: (id) => {
        const a = build(id)
        const n = cycle(DATES)
        return () => {
          sink += a.startOfMonth(n()).length
        }
      },
    },
    'start of month (object in, object out)': {
      make: (id) => {
        const o = buildObj(id)
        const n = objects(o, DATES)
        return () => {
          sink += o.read(o.startOfMonth(n()))
        }
      },
    },
    'parse ISO date to y/m/d (ISO in)': {
      make: (id) => {
        const a = build(id)
        const n = cycle(DATES)
        return () => {
          sink += a.parse(n())
        }
      },
    },
    'month grid, 42 dates (ISO in, ISO out)': {
      iters: 2000,
      warmup: 200,
      note: 'six Monday-first weeks as ISO strings; divide=42 so the figure is per date',
      divide: 42,
      make: (id) => {
        const a = build(id)
        const n = cycle(MONTHS)
        return () => {
          sink += a.grid(n()).length
        }
      },
    },
    'instant to Prague wall time (a new instant every call)': {
      ...ZONE_SPEC,
      make: (id) => {
        const a = build(id)
        const n = stream(STREAM_INSTANTS)
        return () => {
          sink += a.toWall(n()).length
        }
      },
    },
    'Prague wall time to instant (a new wall time every call)': {
      ...ZONE_SPEC,
      make: (id) => {
        const a = build(id)
        const n = stream(STREAM_WALLS)
        return () => {
          sink += a.toInstant(n())
        }
      },
    },
    'instant to Prague wall time (cold, first call)': {
      iters: 1,
      runs: 1,
      warmup: 0,
      note: "ICU locale and zone data are warmed for every arm first (see footnote), so this is each library's own first-call work",
      make: (id) => {
        const a = build(id)
        warmIcu()
        return () => {
          sink += a.toWall(INSTANTS[0]).length
        }
      },
    },
    'Prague wall time to instant (cold, first call)': {
      iters: 1,
      runs: 1,
      warmup: 0,
      note: 'ICU locale and zone data are warmed for every arm first (see footnote)',
      make: (id) => {
        const a = build(id)
        warmIcu()
        return () => {
          sink += a.toInstant(WALLS[0])
        }
      },
    },
  },
})
