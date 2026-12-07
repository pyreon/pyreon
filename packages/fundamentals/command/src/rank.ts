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
  cacheSize?: number
}

export interface Ranker<T> {
  rank(query: string, items: readonly T[], options?: RankOptions<T>): Ranked<T>[]
  /** Forget the previous query: the next call scans every item. Call it when the texts of the items changed. */
  reset(): void
  /** How many items the last call looked at (an observable of narrowing). */
  readonly lastScanned: number
  /** How many prepared texts are cached (never more than `cacheSize`). */
  readonly cached: number
}

const DEFAULT_WEIGHT = 0.6
/** Up to this many wanted results, the best are selected by insertion; beyond it a full sort is cheaper. */
const TOP_SELECT_LIMIT = 64

function scoreOf(score: number, field: number, weight: number): number {
  return field === 0 ? score : Math.floor(score * weight)
}

/**
 * A ranker keeps what is worth keeping between keystrokes: the prepared (split and folded) texts, so a text is processed
 * once, and the previous candidates, so a query that extends the previous one only looks at the items that matched it.
 * The narrowing is exact: a longer query can only match what its prefix matched.
 */
export function createRanker<T>(getText: (item: T) => string | readonly string[], rankerOptions?: RankerOptions): Ranker<T> {
  const cacheSize = rankerOptions?.cacheSize ?? 20000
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
    const q: PreparedQuery = prepareQuery(query, options)
    const pool = reusable(items, anyOrder, q.key)
    const next: number[] = []
    const count = pool === null ? items.length : pool.length
    // One entry per MATCH, in parallel arrays: only the results that are returned become objects with ranges.
    const matchIndex: number[] = []
    const matchScore: number[] = []
    const matchField: number[] = []
    const matchText: PreparedText[] = []
    scanned = count
    if (slotItems !== items) {
      slotItems = items
      slotTexts = []
      slotPrepared = []
    }
    for (let k = 0; k < count; k++) {
      const index = pool === null ? k : (pool[k] as number)
      const item = items[index] as T
      const raw = getText(item)
      let bestScore = 0
      let bestField = -1
      let bestText: PreparedText | undefined
      if (typeof raw === 'string') {
        const text = preparedAt(index, 0, raw)
        const score = scorePrepared(q, text)
        if (score !== null) {
          bestScore = score
          bestField = 0
          bestText = text
        }
      } else {
        for (let f = 0; f < raw.length; f++) {
          const text = preparedAt(index, f, raw[f] as string)
          const score = scorePrepared(q, text)
          if (score === null) continue
          const weighted = scoreOf(score, f, weight)
          if (bestField === -1 || weighted > bestScore) {
            bestScore = weighted
            bestField = f
            bestText = text
          }
        }
      }
      if (bestText === undefined) continue
      next.push(index)
      matchIndex.push(index)
      matchScore.push(options?.boost !== undefined ? bestScore + options.boost(item, index) : bestScore)
      matchField.push(bestField)
      matchText.push(bestText)
    }
    // Remember this query as the base of the next one. An empty query matches everything: keep nothing to narrow.
    lastItems = items
    lastAnyOrder = anyOrder
    lastKey = q.key
    candidates = q.key === '' ? null : next

    const priority = options?.priority
    /** Negative when match `a` ranks before match `b`: score, then priority, then registration order. A total order. */
    const before = (a: number, b: number): number => {
      const byScore = (matchScore[b] as number) - (matchScore[a] as number)
      if (byScore !== 0) return byScore
      const ia = matchIndex[a] as number
      const ib = matchIndex[b] as number
      if (priority !== undefined) {
        const d = priority(items[ib] as T, ib) - priority(items[ia] as T, ia)
        if (d !== 0) return d
      }

      return ia - ib
    }
    const total = matchIndex.length
    const limit = options?.limit
    const kept = limit !== undefined && limit >= 0 && total > limit ? limit : total
    let order: number[]
    if (kept === total || kept > TOP_SELECT_LIMIT) {
      order = matchIndex.map((_, at) => at)
      order.sort(before)
    } else {
      // A few results out of many matches: keep the best `kept` in a small sorted array instead of sorting them all.
      // The order is total, so the result is the same prefix a full sort gives.
      order = []
      for (let at = 0; at < total; at++) {
        if (order.length === kept && before(at, order[kept - 1] as number) >= 0) continue
        let slot = order.length < kept ? order.length : kept - 1
        while (slot > 0 && before(at, order[slot - 1] as number) < 0) {
          order[slot] = order[slot - 1] as number
          slot--
        }
        order[slot] = at
      }
    }
    const out: Ranked<T>[] = new Array(kept)
    for (let r = 0; r < kept; r++) {
      const at = order[r] as number
      const index = matchIndex[at] as number

      out[r] = {
        item: items[index] as T,
        index,
        score: matchScore[at] as number,
        field: matchField[at] as number,
        // The ranges of the kept results only: the same match again, this time recorded.
        ranges: (matchPrepared(q, matchText[at] as PreparedText) as FuzzyMatch).ranges,
      }
    }

    return out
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
