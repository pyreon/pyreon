/**
 * Two keys of `routeRules` that share addresses while each has some of its own.
 */
import { createLogger, resolveConfig } from 'vite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import pyreon from '@pyreon/vite-plugin'
import { validateZeroConfig } from '../config-validation'
import { createServer } from '../entry-server'
import { doubledKeys, ruleConflicts, ruleProblems, ruleWarnings } from '../rule-conflicts'
import { matchesRouteGlob, matchRouteRule, type RouteRules } from '../route-modes'
import { zeroPlugin } from '../vite-plugin'
import { seeded } from './random'

const PARTNER = 'https://partner.example'

const EMBED: RouteRules = { '/embed/*': { frame: [PARTNER] }, '/**/admin/**': { frame: 'deny' } }

const EMBED_PROBLEM =
  '`routeRules["/embed/*"]` and `routeRules["/**/admin/**"]` have a different `frame`, and both are for /embed/admin. ' +
  'Say which one is right for the pages they share: add `"/embed/admin": { frame: … }`.'

const MODES: RouteRules = { '/docs/**': { renderMode: 'ssg' }, '/**/edit': { renderMode: 'ssr' } }

const MODES_WARNING =
  '`routeRules["/docs/**"]` and `routeRules["/**/edit"]` have a different `renderMode`, and both are for /docs/edit. ' +
  'The first one decides there. Add `"/docs/**/edit": { renderMode: … }` to say it yourself.'

afterEach(() => void vi.unstubAllGlobals())

describe('two keys with a different `frame` that share pages', () => {
  it('the config is refused, with the key to write', () => {
    expect(ruleProblems(EMBED)).toEqual([EMBED_PROBLEM])
    expect(() => validateZeroConfig({ routeRules: EMBED })).toThrow(EMBED_PROBLEM)
    expect(() => zeroPlugin({ routeRules: EMBED })).toThrow(EMBED_PROBLEM)
  })

  it('a key for the pages they share settles it', () => {
    for (const frame of ['deny', [PARTNER], false] as const) {
      const routeRules = { ...EMBED, '/embed/admin': { frame } }
      expect(ruleProblems(routeRules as RouteRules)).toEqual([])
      expect(() => validateZeroConfig({ routeRules })).not.toThrow()
    }
    const deep: RouteRules = { '/docs/**': { frame: [PARTNER] }, '/**/admin/**': { frame: 'deny' } }
    expect(ruleConflicts(deep, 'frame')[0]?.shared).toEqual(['/docs/**/admin/**'])
    expect(ruleProblems({ ...deep, '/docs/**/admin/**': { frame: 'deny' } })).toEqual([])
    // One for some of them leaves the rest, and the address in the message is one of the rest.
    expect(ruleProblems({ ...deep, '/docs/admin': { frame: 'deny' } })).toEqual([expect.stringContaining('both are for /docs/page/admin.')])
  })

  it('two names in different places of one address', () => {
    const frames = (one: string, other: string): RouteRules => ({ [one]: { frame: 'deny' }, [other]: { frame: [PARTNER] } })
    // The keys, the pages they share, and the first of these.
    const tables: [string, string, string, string][] = [
      ['/docs/*', '/**/docs', '/docs/docs', '/docs/docs'],
      ['/*/docs/**', '/**/docs', '/*/docs/**/docs', '/page/docs/docs'],
      ['/*/*/a', '/**/b/**', '/b/*/a', '/b/page/a'],
    ]
    for (const [one, other, shared, page] of tables) {
      for (const rules of [frames(one, other), frames(other, one)]) {
        expect([one, other, ruleConflicts(rules, 'frame').map((conflict) => [conflict.winner, conflict.other, conflict.shared[0], conflict.page])]).toEqual([one, other, [[one, other, shared, page]]])
      }
    }
  })

  it('nothing to say: the same value, one inside the other, a name in every place where the other has one, an exact key, no page in common, no `frame`', () => {
    const tables: RouteRules[] = [
      { '/embed/*': { frame: ["'self'", PARTNER] }, '/**/admin/**': { frame: [PARTNER, "'self'"] } },
      { '/embed/**': { frame: [PARTNER] }, '/embed/admin/**': { frame: 'deny' }, '/**': { frame: 'same-origin' } },
      { '/embed/*': { frame: [PARTNER] }, '/embed/admin/**': { frame: 'deny' } },
      { '/*/*': { frame: [PARTNER] }, '/*/admin/**': { frame: 'deny' } },
      { '/a/*': { frame: [PARTNER] }, '/**/a/b': { frame: 'deny' } },
      { '/**/admin': { frame: 'deny' }, '/embed/admin': { frame: [PARTNER] } },
      { '/embed/*': { frame: [PARTNER] }, '/docs/*': { frame: 'deny' }, '/*/a/b': { frame: false } },
      { '/embed/*': { frame: [PARTNER] }, '/**/admin/**': { renderMode: 'ssr' } },
    ]
    for (const table of tables) expect(ruleProblems(table)).toEqual([])
  })

  it('rules of the server entry: the server says it when it is made', () => {
    expect(() => createServer({ routes: [], config: { routeRules: EMBED } })).toThrow(`[Pyreon] ${EMBED_PROBLEM}`)
    expect(() => createServer({ routes: [], config: { routeRules: { ...EMBED, '/embed/admin': { frame: 'deny' } } } })).not.toThrow()
  })

  it('a built server takes the rules of its build as they are, and looks at others', () => {
    vi.stubGlobal('__ZERO_SERVER_CONFIG__', { routeRules: EMBED })
    expect(() => createServer({ routes: [] })).not.toThrow()
    expect(() => createServer({ routes: [], config: { routeRules: { ...EMBED } } })).not.toThrow()
    expect(() => createServer({ routes: [], config: { routeRules: { ...EMBED, '/docs': { frame: false } } } })).toThrow(`[Pyreon] ${EMBED_PROBLEM}`)
  })
})

describe('two keys with a different `renderMode` or `hydrate` that share pages', () => {
  it('one warning names the one that decides, and the key to write', () => {
    expect(ruleWarnings(MODES)).toEqual([MODES_WARNING])
    expect(ruleWarnings({ '/docs/**': { hydrate: 'islands' }, '/**/edit': { hydrate: 'app' } })).toEqual([MODES_WARNING.replaceAll('renderMode', 'hydrate')])
    expect(ruleWarnings({ ...MODES, '/docs/**/edit': { renderMode: 'ssr' } })).toEqual([])
    expect(ruleWarnings(EMBED)).toEqual([])
    expect(ruleProblems(MODES)).toEqual([])
  })

  it.each(['serve', 'build'] as const)('`vite %s` prints it once', async (command) => {
    const lines: string[] = []
    const customLogger = createLogger('silent')
    customLogger.warn = customLogger.warnOnce = (line) => void lines.push(line)
    await resolveConfig({ configFile: false, customLogger, plugins: [pyreon(), zeroPlugin({ mode: 'ssr', routeRules: MODES })] }, command)
    expect(lines.filter((line) => line.includes('routeRules'))).toEqual([`[Pyreon] ${MODES_WARNING}`])
  })
})

describe('two keys for the same pages', () => {
  const SAME = [
    ['/docs', '/docs/'],
    ['/docs/index.html', '/docs'],
    ['/café/*', '/caf%C3%A9/*'],
    ['/caf\u00e9', '/cafe\u0301'],
    ['/a/**', '/a/**/**'],
    ['/a/**/*', '/a/*/**'],
  ] as const

  it('with a different `frame` the config is refused, with another setting there is a warning', () => {
    for (const [one, other] of SAME) {
      const keys = `\`routeRules["${one}"]\` and \`routeRules["${other}"]\` are for the same pages and have a different`
      expect(ruleProblems({ [one]: { frame: 'deny' }, [other]: { frame: false } })).toEqual([`${keys} \`frame\`. Keep one of them.`])
      expect(ruleWarnings({ [one]: { renderMode: 'ssr' }, [other]: { renderMode: 'spa' } })).toEqual([`${keys} \`renderMode\`. The first one decides. Keep one of them.`])
    }
  })

  it('nothing to say: the same value, another setting, other pages', () => {
    for (const [one, other] of SAME) {
      expect(ruleProblems({ [one]: { frame: 'deny' }, [other]: { frame: 'deny', renderMode: 'ssr' } })).toEqual([])
      expect(ruleProblems({ [one]: { frame: 'deny' }, [other]: { renderMode: 'ssr' } })).toEqual([])
      expect(ruleProblems({ [one]: { frame: 'deny' }, [`/more${other}`]: { frame: false } })).toEqual([])
    }
  })

  it('a key for the pages that two others share settles it in each form of its name', () => {
    for (const name of ['café', 'caf%C3%A9', 'cafe\u0301']) {
      expect(ruleProblems({ '/café/*': { frame: [PARTNER] }, '/**/admin/**': { frame: 'deny' }, [`/${name}/admin`]: { frame: 'deny' } })).toEqual([])
    }
  })
})

const segmentsOf = (path: string): string[] => path.split('/').filter(Boolean)

/** The names that a key has in the places of an address, and `other` in the places it leaves open: one list for each way to read it. */
function namesIn([first, ...rest]: readonly string[], path: readonly string[]): string[][] {
  if (first === undefined) return path.length === 0 ? [[]] : []
  const isOpen = first === '*' || first === '**'
  const here = path.length > 0 && (isOpen || first === path[0]) ? namesIn(first === '**' ? [first, ...rest] : rest, path.slice(1)) : []

  return [...(first === '**' ? namesIn(rest, path) : []), ...here.map((names) => [isOpen ? 'other' : first, ...names])]
}

/** Whether `winner` has a name in every place of `path` where `other` has one. */
const isClear = (winner: string, other: string, path: string): boolean =>
  namesIn(segmentsOf(winner), segmentsOf(path)).some((names) => matchesRouteGlob(other, `/${names.join('/')}`))

/** The pairs of keys of which the first decides on one of `paths` where the second says something else. */
function crossingPairs(rules: RouteRules, paths: readonly string[]): string[] {
  const pairs = new Set<string>()
  for (const path of paths) {
    const winner = matchRouteRule(rules, path, 'renderMode')
    const others = Object.keys(rules).filter((key) => winner !== undefined && rules[key]?.renderMode !== winner.value && matchesRouteGlob(key, path))
    for (const key of others) if (!isClear(winner?.glob ?? '', key, path)) pairs.add(`${winner?.glob} ${key}`)
  }

  return [...pairs]
}

it('random rules: every pair that does not agree on a page is found, no other, and with the lines that are asked for none is left', () => {
  const { random, pick } = seeded(4)
  const upTo = (most: number): number => 1 + Math.floor(random() * most)
  const glob = (): string => `/${Array.from({ length: upTo(3) }, () => pick(['a', 'b', '*', '**'])).join('/')}`
  const paths = ['/']
  for (const path of paths) if (path.split('/').length < 6) paths.push(...['a', 'b', 'page'].map((name) => `${path === '/' ? '' : path}/${name}`))
  const wrong: object[] = []
  let found = 0
  let doubled = 0
  for (let run = 0; run < 1500; run++) {
    const rules: RouteRules = Object.fromEntries(Array.from({ length: 1 + upTo(3) }, () => [glob(), { renderMode: pick(['ssr', 'spa', 'isr'] as const) }]))
    const wanted = crossingPairs(rules, paths)
    const pagesOf = (key: string): string => paths.filter((path) => matchesRouteGlob(key, path)).join()
    const same = Object.keys(rules).flatMap((one, i, keys) => keys.slice(i + 1).filter((other) => rules[one]?.renderMode !== rules[other]?.renderMode && pagesOf(one) === pagesOf(other)).map((other) => [one, other].sort().join(' ')))
    const twice = doubledKeys(rules, 'renderMode').map((pair) => pair.sort().join(' '))
    doubled += same.length
    if (same.sort().join() !== twice.sort().join()) wrong.push({ rules, same, twice })
    const conflicts = ruleConflicts(rules, 'renderMode')
    const names = conflicts.map(({ winner, other }) => `${winner} ${other}`)
    found += wanted.length
    if (wanted.some((name) => !names.includes(name))) wrong.push({ rules, wanted, names })
    for (const { winner, other, shared, page } of conflicts) {
      if (!crossingPairs(rules, [page]).includes(`${winner} ${other}`) || !shared.some((key) => matchesRouteGlob(key, page))) wrong.push({ rules, winner, other, page })
    }
    const more: RouteRules = { ...rules }
    for (let round = 0; round < 10; round++) {
      for (const { shared } of ruleConflicts(more, 'renderMode')) for (const key of shared) more[key] = { renderMode: 'ssg' }
    }
    const left = ruleConflicts(more, 'renderMode')
    if (left.length > 0) wrong.push({ rules, left })
  }
  expect(wrong.slice(0, 3)).toEqual([])
  expect(found).toBeGreaterThan(200)
  expect(doubled).toBeGreaterThan(5)
}, 60_000)
