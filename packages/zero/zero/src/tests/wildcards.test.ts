import { describe, expect, it } from 'vitest'
import { cacheMiddleware } from '../cache'
import { matchesRouteGlob } from '../route-modes'
import { matchGlob, matchWildcards } from '../wildcards'

/** Repeatable pseudo-random numbers in `[0, max)`. */
function randomInts(seed: number): (max: number) => number {
  let state = seed

  return (max) => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0

    return (state >>> 8) % max
  }
}

const randomOf = (int: (max: number) => number, alphabet: readonly string[], length: number): string[] =>
  Array.from({ length }, () => alphabet[int(alphabet.length)] as string)

/** What a glob means, spelled as a regular expression. */
const globRegExp = (pattern: string): RegExp =>
  new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`)

/** What a route glob means, spelled as "try every depth". */
function routeGlobByDepth(glob: readonly string[], path: readonly string[]): boolean {
  if (glob.length === 0) return path.length === 0
  const [first, ...rest] = glob
  if (first === '**') return path.some((_, depth) => routeGlobByDepth(rest, path.slice(depth))) || routeGlobByDepth(rest, [])

  return path.length > 0 && (first === '*' || first === path[0]) && routeGlobByDepth(rest, path.slice(1))
}

describe('wildcard matching', () => {
  it('matchGlob means what the equivalent regular expression means', () => {
    const int = randomInts(1)
    let matches = 0
    for (let n = 0; n < 20_000; n++) {
      const pattern = randomOf(int, ['a', 'b', '/', '.', '*', '*', '?'], int(8)).join('')
      const path = randomOf(int, ['a', 'b', '/', '.', '*'], int(9)).join('')
      const expected = globRegExp(pattern).test(path)
      if (expected) matches++
      expect(matchGlob(pattern, path), `${pattern} on ${path}`).toBe(expected)
    }
    // Both answers were exercised.
    expect(matches).toBeGreaterThan(1000)
    expect(matches).toBeLessThan(19_000)
  })

  it('matchesRouteGlob means "a ** is any depth", for any number of them', () => {
    const int = randomInts(2)
    let matches = 0
    for (let n = 0; n < 20_000; n++) {
      const glob = randomOf(int, ['a', 'b', '*', '**', '**'], int(6))
      const path = randomOf(int, ['a', 'b', ':id'], int(7))
      const expected = routeGlobByDepth(glob, path)
      if (expected) matches++
      expect(matchesRouteGlob(`/${glob.join('/')}`, `/${path.join('/')}`), `${glob} on ${path}`).toBe(expected)
    }
    expect(matches).toBeGreaterThan(1000)
    expect(matches).toBeLessThan(19_000)
  })

  it('reads the path a bounded number of times, however many wildcards there are', () => {
    const reads = (wildcards: number, length: number): number => {
      let count = 0
      const path = new Proxy('a'.repeat(length).split(''), {
        get(target, key) {
          if (typeof key === 'string' && key !== 'length') count++

          return Reflect.get(target, key) as unknown
        },
      })
      const pattern = `${'*a'.repeat(wildcards)}*z`
      expect(matchWildcards(pattern, path, '*', (wanted, char) => wanted === char)).toBe(false)
      // The bound the module promises.
      expect(count).toBeLessThanOrEqual(pattern.length * length)

      return count
    }
    // Twice the path is twice the work, with two wildcards as with thirty.
    for (const wildcards of [2, 30]) {
      expect(reads(wildcards, 2000) / reads(wildcards, 1000)).toBeLessThan(2.2)
    }
  })

  it('a cache rule with several wildcards answers a long path at once', async () => {
    const mw = cacheMiddleware({ rules: [{ match: '/*a*a*a*a*a*z', control: 'no-store' }] })
    const url = new URL(`http://localhost/${'a'.repeat(120)}`)
    const headers = new Headers()
    const started = performance.now()
    await mw({ req: new Request(url), url, path: url.pathname, headers, locals: {} })
    // Takes microseconds; the limit leaves room for a slow machine.
    expect(performance.now() - started).toBeLessThan(2000)
    expect(headers.get('Cache-Control')).toBeNull()
  })

  it('a route rule with several ** answers a deep path at once', () => {
    const started = performance.now()
    expect(matchesRouteGlob(`${'/**/a'.repeat(7)}/z`, '/a'.repeat(60))).toBe(false)
    // Takes microseconds; the limit leaves room for a slow machine.
    expect(performance.now() - started).toBeLessThan(2000)
  })
})
