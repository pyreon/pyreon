/**
 * @pyreon/schedule vs rrule and rrule-temporal: parsing and expanding RFC 5545 recurrence rules.
 *
 * Run: `bun run bench` (JavaScriptCore) or `bun run bench:v8` (node). Measurement contract:
 * `scripts/bench/rivals-harness.ts` (fresh process per op x arm x round, rotated order, CI95 over processes,
 * correctness gate before timing, NODE_ENV=production, no forced GC). Never run concurrently with another bench.
 *
 * Every rule is a floating wall-clock rule (no zone conversion): Pyreon reads plain ISO date-times, rrule reads UTC
 * `Date`s as floating times (its documented convention), rrule-temporal reads `TZID=UTC`. Outputs are normalised to
 * `YYYY-MM-DDTHH:MM` and must be identical for every arm before any timing.
 *
 * rrule caches the results of `all()` / `after()` per rule object by default, which would time a cache lookup on
 * every call after the first; it runs with caching off (`new RRule(options, true)`). Rules are parsed once, outside
 * the timed region, except in the parse op.
 */
import { RRule, rrulestr } from 'rrule'
import { RRuleTemporal } from 'rrule-temporal'
import { runRivalBench, type Arm } from '../../../../scripts/bench/rivals-harness'
import { nextOccurrence, occurrences, parseRRule } from '../src/core'

type Id = 'pyreon' | 'rrule' | 'rrule-temporal'

const ARMS: readonly Arm<Id>[] = [
  { id: 'pyreon', label: '@pyreon/schedule' },
  { id: 'rrule', label: 'rrule', pkg: 'rrule' },
  { id: 'rrule-temporal', label: 'rrule-temporal', pkg: 'rrule-temporal' },
]

const RULES = {
  weekly: 'FREQ=WEEKLY;BYDAY=MO,WE,FR;COUNT=156',
  lastFriday: 'FREQ=MONTHLY;BYDAY=-1FR;COUNT=120',
  businessDays: 'FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR;COUNT=260',
  open: 'FREQ=WEEKLY;BYDAY=TU,TH',
} as const
type RuleName = keyof typeof RULES
const START = '20260105T090000'
const text = (rule: RuleName, utc: boolean): string => `DTSTART${utc ? ';TZID=UTC' : ''}:${START}\nRRULE:${RULES[rule]}`
/** Dates the next-occurrence op asks from, spread over three years. */
const AFTERS = Array.from({ length: 64 }, (_, i) => {
  const d = new Date(Date.UTC(2026, 0, 6) + i * 17 * 86_400_000 + (i % 5) * 3_600_000)

  return d.toISOString().slice(0, 16)
})

let sink = 0
const wall = (iso: string): string => iso.slice(0, 16)

interface Api {
  parse: (rule: RuleName) => unknown
  all: (rule: RuleName) => string[]
  next: (after: string) => string | null
}

function build(id: Id): Api {
  switch (id) {
    case 'pyreon': {
      const rules = Object.fromEntries((Object.keys(RULES) as RuleName[]).map((k) => [k, parseRRule(text(k, false))]))

      return {
        parse: (rule) => parseRRule(text(rule, false)),
        all: (rule) => [...occurrences(rules[rule]!)].map(String),
        next: (after) => {
          const n = nextOccurrence(rules.open!, after)

          return n === null ? null : String(n)
        },
      }
    }
    case 'rrule': {
      const fresh = (rule: RuleName): RRule => new RRule((rrulestr(`DTSTART:${START}Z\nRRULE:${RULES[rule]}`) as RRule).origOptions, true)
      const rules = Object.fromEntries((Object.keys(RULES) as RuleName[]).map((k) => [k, fresh(k)]))
      const asDate = (iso: string): Date => new Date(`${iso}:00Z`)

      return {
        parse: (rule) => rrulestr(`DTSTART:${START}Z\nRRULE:${RULES[rule]}`, { cache: false }),
        all: (rule) => rules[rule]!.all().map((d) => d.toISOString()),
        next: (after) => rules.open!.after(asDate(after))?.toISOString() ?? null,
      }
    }
    case 'rrule-temporal': {
      const rules = Object.fromEntries((Object.keys(RULES) as RuleName[]).map((k) => [k, new RRuleTemporal({ rruleString: text(k, true) })]))

      return {
        parse: (rule) => new RRuleTemporal({ rruleString: text(rule, true) }),
        all: (rule) => rules[rule]!.all().map((z) => z.toPlainDateTime().toString()),
        next: (after) => rules.open!.next(new Date(`${after}:00Z`))?.toPlainDateTime().toString() ?? null,
      }
    }
  }
}

await runRivalBench<Id>({
  title: '@pyreon/schedule vs rrule and rrule-temporal (RFC 5545 recurrence)',
  pyreon: 'pyreon',
  arms: ARMS,
  sink: () => sink,
  gate: () => {
    const truth = build('pyreon')

    for (const arm of ARMS) {
      const api = build(arm.id)

      for (const rule of ['weekly', 'lastFriday', 'businessDays'] as const) {
        const want = truth.all(rule).map(wall)
        const got = api.all(rule).map(wall)

        if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`[Pyreon] bench correctness: ${arm.label} expands ${rule} differently (${got.length} vs ${want.length} occurrences; first difference at ${got.findIndex((g, i) => g !== want[i])})`)
      }
      for (const after of AFTERS) {
        const want = truth.next(after)
        const got = api.next(after)

        if ((got === null ? null : wall(got)) !== (want === null ? null : wall(want))) throw new Error(`[Pyreon] bench correctness: ${arm.label} next after ${after} is ${got}, Pyreon says ${want}`)
      }
    }
  },
  footnotes: [
    'Every arm produces identical occurrences (gate above, compared as YYYY-MM-DDTHH:MM wall times).',
    'rrule runs with its result cache off; with it on, every call after the first returns the cached array.',
    'Rules are parsed once outside the timed region, except in the parse op, which parses all four rule strings per call.',
  ],
  ops: {
    'parse an RRULE string (per rule)': {
      iters: 300,
      warmup: 100,
      runs: 7,
      divide: 4,
      make: (id) => {
        const api = build(id)

        return () => {
          for (const rule of Object.keys(RULES) as RuleName[]) sink += api.parse(rule) === null ? 0 : 1
        }
      },
    },
    'expand weekly Mon/Wed/Fri, 156 occurrences': {
      iters: 40,
      warmup: 20,
      runs: 7,
      make: (id) => {
        const api = build(id)

        return () => {
          sink += api.all('weekly').length
        }
      },
    },
    'expand last Friday of the month, 120 occurrences': {
      iters: 40,
      warmup: 20,
      runs: 7,
      make: (id) => {
        const api = build(id)

        return () => {
          sink += api.all('lastFriday').length
        }
      },
    },
    'expand business days, 260 occurrences': {
      iters: 40,
      warmup: 20,
      runs: 7,
      make: (id) => {
        const api = build(id)

        return () => {
          sink += api.all('businessDays').length
        }
      },
    },
    'next occurrence after a date (open-ended rule)': {
      // One call is 64 queries, and rrule walks from the rule's start for each: few calls per window.
      iters: 5,
      warmup: 3,
      runs: 7,
      divide: AFTERS.length,
      make: (id) => {
        const api = build(id)

        return () => {
          for (const after of AFTERS) sink += api.next(after)?.length ?? 0
        }
      },
    },
  },
})
