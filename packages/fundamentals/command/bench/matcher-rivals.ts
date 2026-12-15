/**
 * @pyreon/command's matcher vs the fuzzy matchers people put behind a command palette: command-score (what cmdk
 * uses), fuse.js, match-sorter, fuzzysort, fzf for JavaScript and uFuzzy.
 *
 * Run: `bun run bench` (JavaScriptCore) or `bun run bench:v8` (node). Measurement contract:
 * `scripts/bench/rivals-harness.ts` (fresh process per op x arm x round, rotated order, CI95 over processes,
 * correctness gate before timing, NODE_ENV=production, no forced GC). Never run concurrently with another bench.
 *
 * The list: 5,000 command titles built from word lists, plus the commands the queries look for. Each library is used
 * the way its docs recommend for a list that does not change: its index or prepared targets are built ONCE, outside
 * the timed region (fuse.js index, fuzzysort.prepare, an Fzf instance, uFuzzy's haystack); Pyreon's `createRanker`
 * keeps its prepared texts the same way.
 *
 * Rankings differ by design (each library scores differently, fuse.js tolerates typos), so outputs cannot be equal.
 * The gate instead requires, for every query, the intended command in each library's top 5. Every arm returns its top
 * 20 matches, best first.
 */
import commandScore from 'command-score'
import Fuse from 'fuse.js'
import { matchSorter } from 'match-sorter'
import fuzzysort from 'fuzzysort'
import { Fzf } from 'fzf'
import uFuzzy from '@leeoniya/ufuzzy'
import { runRivalBench, type Arm } from '../../../../scripts/bench/rivals-harness'
import { createRanker } from '../src/core'

type Id = 'pyreon' | 'command-score' | 'fuse' | 'match-sorter' | 'fuzzysort' | 'fzf' | 'ufuzzy'

const ARMS: readonly Arm<Id>[] = [
  { id: 'pyreon', label: '@pyreon/command (createRanker)' },
  { id: 'command-score', label: 'command-score (cmdk)', pkg: 'command-score' },
  { id: 'fuse', label: 'fuse.js', pkg: 'fuse.js' },
  { id: 'match-sorter', label: 'match-sorter', pkg: 'match-sorter' },
  { id: 'fuzzysort', label: 'fuzzysort', pkg: 'fuzzysort' },
  { id: 'fzf', label: 'fzf for JavaScript', pkg: 'fzf' },
  { id: 'ufuzzy', label: 'uFuzzy', pkg: '@leeoniya/ufuzzy' },
]

const VERBS = ['Open', 'Close', 'Toggle', 'Create', 'Delete', 'Rename', 'Duplicate', 'Export', 'Import', 'Show', 'Hide', 'Move', 'Copy', 'Share', 'Archive', 'Restore', 'Sync', 'Reload', 'Pin', 'Unpin']
const NOUNS = ['File', 'Folder', 'Tab', 'Window', 'Panel', 'Terminal', 'Branch', 'Commit', 'Issue', 'Comment', 'Invoice', 'Customer', 'Report', 'Dashboard', 'Filter', 'Column', 'Layer', 'Theme', 'Snippet', 'Bookmark', 'Workspace', 'Template', 'Channel', 'Task', 'Note']
const TAILS = ['', 'to the Left', 'to the Right', 'in New Window', 'as PDF', 'as CSV', 'for Everyone', 'from Trash', 'History', 'Details', 'Permissions', 'Preview']
const TARGETS = ['New Project', 'Toggle Sidebar', 'Toggle Dark Mode', 'Go to Settings', 'Open Recent Project', 'Sign Out', 'Keyboard Shortcuts', 'Change Language']

function titles(): string[] {
  const out: string[] = []

  for (const t of TAILS) for (const n of NOUNS) for (const v of VERBS) if (out.length < 5000 - TARGETS.length) out.push(`${v} ${n}${t ? ` ${t}` : ''}`)
  // The targets sit at fixed, spread-out positions, not at the front.
  TARGETS.forEach((t, i) => out.splice(400 + i * 577, 0, t))

  return out
}

const LIST = titles()
/** Word-prefix queries every library supports, each with the command it must find. */
const PREFIX: ReadonlyArray<[string, string]> = [
  ['new proj', 'New Project'],
  ['tog side', 'Toggle Sidebar'],
  ['dark', 'Toggle Dark Mode'],
  ['settin', 'Go to Settings'],
  ['recent proj', 'Open Recent Project'],
  ['sign o', 'Sign Out'],
  ['keyboard sh', 'Keyboard Shortcuts'],
  ['lang', 'Change Language'],
]
/** Acronym and subsequence queries: what palette users type once they know a command. */
const ACRONYM: ReadonlyArray<[string, string]> = [
  ['np', 'New Project'],
  ['tdm', 'Toggle Dark Mode'],
  ['ks', 'Keyboard Shortcuts'],
]
/** Letters in order, not at word starts. Its own row: fuzzysort answers every acronym but not this, and one row would hide that. */
const SUBSEQ: ReadonlyArray<[string, string]> = [['tgsb', 'Toggle Sidebar']]
const LIMIT = 20
/** Libraries that do not find a command by its acronym: skipped for that op, with the reason printed. */
const ACRONYM_SKIP: Partial<Record<Id, string>> = {
  ufuzzy: 'default options match within one word; with intraIns, interIns and intraChars opened up it finds "New Project" for "np" but ranks "Unpin ..." above it',
  fuse: 'scores by approximate substring (Bitap), not by word starts; for "np" it ranks "Unpin ..." above "New Project"',
  'match-sorter': 'acronym matching needs word boundaries it does not see here; for "np" it ranks "Unpin ..." above "New Project"',
}
const SUBSEQ_SKIP: Partial<Record<Id, string>> = { ...ACRONYM_SKIP, fuzzysort: 'returns no match for "tgsb" (Toggle Sidebar)' }
let sink = 0

type Search = (query: string) => string[]

function build(id: Id): { search: Search; fresh: () => void } {
  switch (id) {
    case 'pyreon': {
      const ranker = createRanker<string>((t) => t)

      return { search: (q) => ranker.rank(q, LIST, { limit: LIMIT }).map((r) => r.item), fresh: () => ranker.reset() }
    }
    case 'command-score':
      return {
        search: (q) => {
          const scored: Array<[number, string]> = []

          for (const t of LIST) {
            const s = commandScore(t, q)

            if (s > 0) scored.push([s, t])
          }

          return scored
            .sort((a, b) => b[0] - a[0])
            .slice(0, LIMIT)
            .map((x) => x[1])
        },
        fresh: () => {},
      }
    case 'fuse': {
      const fuse = new Fuse(LIST)

      return { search: (q) => fuse.search(q, { limit: LIMIT }).map((r) => r.item), fresh: () => {} }
    }
    case 'match-sorter':
      return { search: (q) => matchSorter(LIST, q).slice(0, LIMIT), fresh: () => {} }
    case 'fuzzysort': {
      const prepared = LIST.map((t) => fuzzysort.prepare(t))

      return { search: (q) => fuzzysort.go(q, prepared, { limit: LIMIT }).map((r) => r.target), fresh: () => {} }
    }
    case 'fzf': {
      const fzf = new Fzf(LIST, { limit: LIMIT })

      return { search: (q) => fzf.find(q).map((e) => e.item), fresh: () => {} }
    }
    case 'ufuzzy': {
      const u = new uFuzzy()

      return {
        search: (q) => {
          const [idxs, info, order] = u.search(LIST, q)

          if (!idxs) return []
          if (!info || !order) return idxs.slice(0, LIMIT).map((i) => LIST[i] as string)

          return order.slice(0, LIMIT).map((o) => LIST[info.idx[o] as number] as string)
        },
        fresh: () => {},
      }
    }
  }
}

/** Every prefix of a query, as typed: "n", "ne", "new", ... */
const keystrokes = (q: string): string[] => Array.from({ length: q.length }, (_, i) => q.slice(0, i + 1))
const TYPED = PREFIX.flatMap(([q]) => keystrokes(q))

await runRivalBench<Id>({
  title: '@pyreon/command matcher vs command-score (cmdk), fuse.js, match-sorter, fuzzysort, fzf and uFuzzy (5,000 commands)',
  pyreon: 'pyreon',
  arms: ARMS,
  sink: () => sink,
  gate: () => {
    const failures: string[] = []

    for (const arm of ARMS) {
      const sets = [
        { set: PREFIX, skip: {} as Partial<Record<Id, string>> },
        { set: ACRONYM, skip: ACRONYM_SKIP },
        { set: SUBSEQ, skip: SUBSEQ_SKIP },
      ]

      for (const { set, skip } of sets) {
        if (skip[arm.id] !== undefined) continue
        const { search } = build(arm.id)

        for (const [q, want] of set) {
          const top = search(q).slice(0, 5)

          if (!top.includes(want)) failures.push(`${arm.label} does not rank "${want}" in its top 5 for "${q}": ${JSON.stringify(top)}`)
        }
      }
    }
    if (failures.length > 0) throw new Error(`[Pyreon] bench correctness:\n  ${failures.join('\n  ')}`)
  },
  footnotes: [
    'Rankings differ by design; the gate requires the intended command in every library\'s top 5 for every query, not identical lists.',
    'Indexes and prepared targets are built once, outside the timed region, for every library that offers them.',
    'Typing: the 69 keystroke prefixes of 8 queries, in order; per keystroke. Pyreon\'s ranker narrows from the previous query when the new one extends it; the others search the full list each time (none of them offers narrowing).',
    'Cold: each query searched once on a ranker whose narrowing was reset, per query.',
    'Skipped for acronym and subsequence queries, each with the measured reason in the table: uFuzzy, fuse.js and match-sorter on both, fuzzysort on the subsequence only.',
  ],
  ops: {
    'typing a query (per keystroke)': {
      // One call is all 69 keystrokes over 5,000 commands, milliseconds for the slower libraries: few calls per window.
      iters: 4,
      warmup: 2,
      runs: 7,
      divide: TYPED.length,
      make: (id) => {
        const { search, fresh } = build(id)

        return () => {
          fresh()
          for (const q of TYPED) sink += search(q).length
        }
      },
    },
    'one word-prefix query, cold': {
      iters: 30,
      warmup: 5,
      runs: 7,
      divide: PREFIX.length,
      make: (id) => {
        const { search, fresh } = build(id)

        return () => {
          for (const [q] of PREFIX) {
            fresh()
            sink += search(q).length
          }
        }
      },
    },
    'one acronym query, cold': {
      iters: 30,
      warmup: 5,
      runs: 7,
      divide: ACRONYM.length,
      skip: ACRONYM_SKIP,
      make: (id) => {
        const { search, fresh } = build(id)

        return () => {
          for (const [q] of ACRONYM) {
            fresh()
            sink += search(q).length
          }
        }
      },
    },
    'one subsequence query, cold': {
      iters: 30,
      warmup: 5,
      runs: 7,
      divide: SUBSEQ.length,
      skip: SUBSEQ_SKIP,
      make: (id) => {
        const { search, fresh } = build(id)

        return () => {
          for (const [q] of SUBSEQ) {
            fresh()
            sink += search(q).length
          }
        }
      },
    },
  },
})
