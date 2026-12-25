import type { FuzzyMatch, FuzzyMatchOptions, MatchRange, PreparedQuery, PreparedText } from './match'
import { matchPrepared, prepareQuery, prepareText, scorePrepared } from './match'

/** One ranked item. */
export interface Ranked<T> {
  item: T
  /** Position of the item in the list that was ranked (its registration order). */
  index: number
  /** The match score plus the boost. Higher is better. */
  score: number
  /** Which of the item's texts matched best: 0 is the first text returned by `getText`. */
  field: number
  /** Ranges inside the matched text. */
  ranges: readonly MatchRange[]
}

export interface RankOptions<T> extends FuzzyMatchOptions {
  /** Keep only the best `limit` results. */
  limit?: number
  /** The score of the texts after the first is multiplied by this (default 0.6): a keyword match ranks below a title match. */
  secondaryWeight?: number
  /** Added to the score of every match (a bounded recency boost). Must be finite. */
  boost?: (item: T, index: number) => number
  /** Breaks ties between equal scores: higher first. Then registration order decides. */
  priority?: (item: T, index: number) => number
}

export interface RankerOptions {
  /** How many prepared texts the ranker keeps. Default 20000; the cache is cleared when it is full. */
  maxCacheSize?: number
}

export interface Ranker<T> {
  rank(query: string, items: readonly T[], options?: RankOptions<T>): Ranked<T>[]
  /** Forget the previous query: the next call scans every item. Call it when the texts of the items changed. */
  reset(): void
  /** How many items the last call looked at (an observable of narrowing). */
  readonly lastScanned: number
  /** How many prepared texts are cached (never more than `maxCacheSize`). */
  readonly cached: number
}

const DEFAULT_WEIGHT = 0.6
/** Up to this many wanted results, the best are selected by insertion; beyond it a full sort is cheaper. */
const TOP_SELECT_LIMIT = 64

function scoreOf(score: number, field: number, weight: number): number {
  return field === 0 ? score : Math.floor(score * weight)
}

/** The best-scoring text of one item, written by `scoreItem`. `text` is `undefined` when no text matched. */
interface Best {
  score: number
  field: number
  text: PreparedText | undefined
}

/** One entry per match, in parallel arrays. */
interface Matches {
  index: number[]
  score: number[]
  field: number[]
  text: PreparedText[]
}

type PreparedAt = (index: number, field: number, text: string) => PreparedText

/** Shared scratch: `search` reads it right after each `scoreItem` call and clears `text` when it is done. */
const BEST: Best = { score: 0, field: -1, text: undefined }

/** Score every text of one item and leave the best in `BEST`: the first text at full score, the others weighted. */
function scoreItem(q: PreparedQuery, raw: string | readonly string[], index: number, weight: number, preparedAt: PreparedAt): void {
  const best = BEST
  best.text = undefined
  best.field = -1
  best.score = 0
  if (typeof raw === 'string') {
    const text = preparedAt(index, 0, raw)
    const score = scorePrepared(q, text)
    if (score === null) return
    best.score = score
    best.field = 0
    best.text = text

    return
  }
  for (let f = 0; f < raw.length; f++) {
    const text = preparedAt(index, f, raw[f] as string)
    const score = scorePrepared(q, text)
    if (score === null) continue
    const weighted = scoreOf(score, f, weight)
    if (best.field === -1 || weighted > best.score) {
      best.score = weighted
      best.field = f
      best.text = text
    }
  }
}

/** The positions (into `found`) of the best `kept` matches, best first. */
function bestOrder<T>(found: Matches, items: readonly T[], kept: number, priority: ((item: T, index: number) => number) | undefined): number[] {
  /** Negative when match `a` ranks before match `b`: score, then priority, then registration order. A total order. */
  const before = (a: number, b: number): number => {
    const byScore = (found.score[b] as number) - (found.score[a] as number)
    if (byScore !== 0) return byScore
    const ia = found.index[a] as number
    const ib = found.index[b] as number
    if (priority !== undefined) {
      const d = priority(items[ib] as T, ib) - priority(items[ia] as T, ia)
      if (d !== 0) return d
    }

    return ia - ib
  }
  const total = found.index.length
  if (kept === total || kept > TOP_SELECT_LIMIT) return found.index.map((_, at) => at).sort(before)
  // A few results out of many matches: keep the best `kept` in a small sorted array instead of sorting them all.
  // The order is total, so the result is the same prefix a full sort gives.
  const order: number[] = []
  for (let at = 0; at < total; at++) {
    if (order.length === kept && before(at, order[kept - 1] as number) >= 0) continue
    let slot = order.length < kept ? order.length : kept - 1
    while (slot > 0 && before(at, order[slot - 1] as number) < 0) {
      order[slot] = order[slot - 1] as number
      slot--
    }
    order[slot] = at
  }

  return order
}

/** The kept matches as results. Ranges are built here, for the kept results only: the same match again, this time recorded. */
function resultsOf<T>(q: PreparedQuery, found: Matches, items: readonly T[], order: readonly number[], kept: number): Ranked<T>[] {
  const out: Ranked<T>[] = new Array(kept)
  for (let r = 0; r < kept; r++) {
    const at = order[r] as number
    const index = found.index[at] as number

    out[r] = {
      item: items[index] as T,
      index,
      score: found.score[at] as number,
      field: found.field[at] as number,
      ranges: (matchPrepared(q, found.text[at] as PreparedText) as FuzzyMatch).ranges,
    }
  }

  return out
}

/**
 * A ranker keeps what is worth keeping between keystrokes: the prepared (split and folded) texts, so a text is processed
 * once, and the previous candidates, so a query that extends the previous one only looks at the items that matched it.
 * The narrowing is exact: a longer query can only match what its prefix matched.
 */
export function createRanker<T>(getText: (item: T) => string | readonly string[], rankerOptions?: RankerOptions): Ranker<T> {
  const cacheSize = rankerOptions?.maxCacheSize ?? 20000
  let cache = new Map<string, PreparedText>()
  let lastItems: readonly T[] | null = null
  let lastKey = ''
  let lastAnyOrder = true
  let candidates: number[] | null = null
  let scanned = 0

  // Per position of the last `items` array and per text field, the text seen there and its prepared form. A palette
  // searches the same array on every keystroke, so the usual lookup is one string comparison (an identity check when
  // the title is the same string) instead of hashing the title into `cache`. A changed title simply misses.
  let slotItems: readonly unknown[] | null = null
  let slotTexts: (string | undefined)[][] = []
  let slotPrepared: PreparedText[][] = []

  function preparedAt(index: number, field: number, text: string): PreparedText {
    const texts = (slotTexts[field] ??= [])
    const prepareds = (slotPrepared[field] ??= [])
    if (texts[index] === text) return prepareds[index] as PreparedText
    const p = prepared(text)
    texts[index] = text
    prepareds[index] = p

    return p
  }

  function prepared(text: string): PreparedText {
    let p = cache.get(text)
    if (p === undefined) {
      if (cache.size >= cacheSize) {
        cache = new Map()
        slotTexts = []
        slotPrepared = []
      }
      p = prepareText(text)
      cache.set(text, p)
    }

    return p
  }

  function reset(): void {
    lastItems = null
    lastKey = ''
    candidates = null
  }

  /** The previous candidates when this query can only match what the previous one matched, else `null` (scan everything). */
  function reusable(items: readonly T[], anyOrder: boolean, key: string): readonly number[] | null {
    const same = lastItems === items && lastAnyOrder === anyOrder && lastKey !== ''

    return same && key.startsWith(lastKey) ? candidates : null
  }

  function search(query: string, items: readonly T[], options?: RankOptions<T>): Ranked<T>[] {
    const weight = options?.secondaryWeight ?? DEFAULT_WEIGHT
    const anyOrder = options?.anyOrder !== false
    const boost = options?.boost
    const best = BEST
    const q: PreparedQuery = prepareQuery(query, options)
    const pool = reusable(items, anyOrder, q.key)
    const next: number[] = []
    const count = pool === null ? items.length : pool.length
    // One entry per MATCH, in parallel arrays: only the results that are returned become objects with ranges.
    const found: Matches = { index: [], score: [], field: [], text: [] }
    scanned = count
    if (slotItems !== items) {
      slotItems = items
      slotTexts = []
      slotPrepared = []
    }
    for (let k = 0; k < count; k++) {
      const index = pool === null ? k : (pool[k] as number)
      const item = items[index] as T
      scoreItem(q, getText(item), index, weight, preparedAt)
      if (best.text === undefined) continue
      next.push(index)
      found.index.push(index)
      found.score.push(boost !== undefined ? best.score + boost(item, index) : best.score)
      found.field.push(best.field)
      found.text.push(best.text)
    }
    best.text = undefined
    // Remember this query as the base of the next one. An empty query matches everything: keep nothing to narrow.
    lastItems = items
    lastAnyOrder = anyOrder
    lastKey = q.key
    candidates = q.key === '' ? null : next

    const total = found.index.length
    const limit = options?.limit
    const kept = limit !== undefined && limit >= 0 && total > limit ? limit : total

    return resultsOf(q, found, items, bestOrder(found, items, kept, options?.priority), kept)
  }

  return {
    rank: search,
    reset,
    get lastScanned() {
      return scanned
    },
    get cached() {
      return cache.size
    },
  }
}

/**
 * Rank `items` against `query`: the matches, best first. Equal scores keep the order of `items`. Use `createRanker` when
 * the same list is searched again and again (as a palette does): it narrows and caches.
 */
export function rank<T>(query: string, items: readonly T[], getText: (item: T) => string | readonly string[], options?: RankOptions<T>): Ranked<T>[] {
  return createRanker(getText).rank(query, items, options)
}
