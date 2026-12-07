/**
 * @pyreon/sized-map vs lru-cache, quick-lru and mnemonist's LRUCache: a bounded map at its cap.
 *
 * Run: `bun run bench` (JavaScriptCore) or `bun run bench:v8` (node). Measurement contract:
 * `scripts/bench/rivals-harness.ts` (fresh process per op x arm x round, rotated order, CI95 over processes,
 * correctness gate before timing, NODE_ENV=production, no forced GC). Never run concurrently with another bench.
 *
 * Every arm holds string keys and number values, capacity 1,000, LRU on read (`new SizedMap({ maxEntries, lru: true })`).
 * The gate replays one seeded workload on every exact-LRU arm and requires the same surviving keys in the same order of
 * recency, so all ranking arms do the same eviction work. quick-lru keeps two generations of up to `maxSize` each and
 * evicts a whole generation at once: an approximate LRU with different survivors, shown but not ranked. Pyreon's
 * default FIFO mode (a read does not refresh the entry) is shown as a non-ranking diagnostic.
 */
import { LRUCache } from 'lru-cache'
import QuickLRU from 'quick-lru'
import { LRUCache as MnemonistLRU } from 'mnemonist'
import { runRivalBench, type Arm } from '../../../../scripts/bench/rivals-harness'
import { SizedMap } from '../src/index'

type Id = 'pyreon' | 'pyreon-fifo' | 'lru-cache' | 'mnemonist' | 'quick-lru'

const ARMS: readonly Arm<Id>[] = [
  { id: 'pyreon', label: '@pyreon/sized-map (lru: true)' },
  { id: 'pyreon-fifo', label: '@pyreon/sized-map (FIFO default)', ranking: false },
  { id: 'lru-cache', label: 'lru-cache', pkg: 'lru-cache' },
  { id: 'mnemonist', label: 'mnemonist LRUCache', pkg: 'mnemonist' },
  { id: 'quick-lru', label: 'quick-lru (two-generation, approximate)', pkg: 'quick-lru', ranking: false },
]

const CAP = 1000
const KEYS = Array.from({ length: CAP * 4 }, (_, i) => `key-${i}`)
let sink = 0

interface Cache {
  get(key: string): number | undefined
  set(key: string, value: number): void
  keys(): string[]
}

function make(id: Id): Cache {
  switch (id) {
    case 'pyreon':
    case 'pyreon-fifo': {
      const m = new SizedMap<string, number>({ maxEntries: CAP, lru: id === 'pyreon' })

      return { get: (k) => m.get(k), set: (k, v) => m.set(k, v), keys: () => [...m.keys()] }
    }
    case 'lru-cache': {
      const m = new LRUCache<string, number>({ max: CAP })

      return { get: (k) => m.get(k), set: (k, v) => void m.set(k, v), keys: () => [...m.rkeys()] }
    }
    case 'mnemonist': {
      const m = new MnemonistLRU<string, number>(CAP)

      return { get: (k) => m.get(k), set: (k, v) => m.set(k, v), keys: () => [...m.keys()].reverse() }
    }
    case 'quick-lru': {
      const m = new QuickLRU<string, number>({ maxSize: CAP })

      return { get: (k) => m.get(k), set: (k, v) => void m.set(k, v), keys: () => [...m.keys()] }
    }
  }
}

/** A seeded 80% read / 20% write sequence over twice the capacity: hits, misses and evictions all happen. */
function workload(length: number): Array<[read: boolean, key: number]> {
  let seed = 0x9e3779b9
  const next = (): number => {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5

    return (seed >>> 0) / 4294967296
  }

  return Array.from({ length }, () => [next() < 0.8, Math.floor(next() * CAP * 2)])
}

const MIXED = workload(1 << 16)

function prefilled(id: Id): Cache {
  const c = make(id)

  for (let i = 0; i < CAP; i++) c.set(KEYS[i] as string, i)

  return c
}

await runRivalBench<Id>({
  title: '@pyreon/sized-map vs lru-cache, mnemonist LRUCache and quick-lru (capacity 1,000)',
  file: import.meta.path,
  pyreon: 'pyreon',
  arms: ARMS,
  sink: () => sink,
  gate: () => {
    const survivors = (id: Id): string => {
      const c = make(id)

      for (const [read, k] of MIXED) {
        const key = KEYS[k] as string

        if (read) {
          const got = c.get(key)

          if (got !== undefined && got !== k) throw new Error(`[Pyreon] bench correctness: ${id} returned ${got} for ${key}`)
        } else c.set(key, k)
      }

      return c.keys().join(',')
    }
    const want = survivors('pyreon')

    for (const id of ['lru-cache', 'mnemonist'] as const) {
      const got = survivors(id)

      if (got !== want) throw new Error(`[Pyreon] bench correctness: ${id} keeps different keys than an exact LRU after the workload`)
    }
    survivors('pyreon-fifo')
    survivors('quick-lru')
  },
  footnotes: [
    'Ranking arms are exact LRU: the gate replays the same 65,536-step workload on each and requires identical survivors in identical recency order.',
    'quick-lru is a two-generation cache: it may hold up to 2 x maxSize entries and evicts a generation at once, so it does less bookkeeping per call and answers a different question. Not ranked.',
    'Pyreon FIFO is the package default (a read does not refresh recency). Shown as a diagnostic, not ranked.',
  ],
  ops: {
    'get, hit (refreshes recency)': {
      make: (id) => {
        const c = prefilled(id)
        let i = 0

        return () => {
          sink += c.get(KEYS[i++ % CAP] as string) as number
        }
      },
    },
    'get, miss': {
      make: (id) => {
        const c = prefilled(id)
        let i = CAP

        return () => {
          sink += c.get(KEYS[CAP + (i++ % CAP)] as string) === undefined ? 1 : 0
        }
      },
    },
    'set a new key at capacity (evicts one)': {
      make: (id) => {
        const c = prefilled(id)
        let i = CAP

        return () => {
          c.set(KEYS[i++ % KEYS.length] as string, i)
        }
      },
    },
    'mixed 80% get / 20% set over 2x capacity': {
      make: (id) => {
        const c = prefilled(id)
        let i = 0

        return () => {
          const [read, k] = MIXED[i++ & (MIXED.length - 1)] as [boolean, number]

          if (read) sink += c.get(KEYS[k] as string) ?? 0
          else c.set(KEYS[k] as string, k)
        }
      },
    },
  },
})
