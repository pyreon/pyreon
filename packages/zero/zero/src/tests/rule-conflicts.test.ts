/**
 * Two keys of `routeRules` that share addresses while each has some of its own.
 */
import { createLogger, resolveConfig } from 'vite'
import { describe, expect, it } from 'vitest'
import pyreon from '@pyreon/vite-plugin'
import { validateZeroConfig } from '../config-validation'
import { createServer } from '../entry-server'
import { ruleConflicts, ruleProblems, ruleWarnings } from '../rule-conflicts'
import { matchesRouteGlob, matchRouteRule, type RouteRules } from '../route-modes'
import { zeroPlugin } from '../vite-plugin'

const PARTNER = 'https://partner.example'
const EMBED: RouteRules = { '/embed/*': { frame: [PARTNER] }, '/**/admin/**': { frame: 'deny' } }
const EMBED_PROBLEM =
  '`routeRules["/embed/*"]` and `routeRules["/**/admin/**"]` have a different `frame`, and both are for /embed/admin. ' +
  'Say which one is right for the pages they share: add `"/embed/admin": { frame: … }`.'
const MODES: RouteRules = { '/docs/**': { renderMode: 'ssg' }, '/**/edit': { renderMode: 'ssr' } }
const MODES_WARNING =
  '`routeRules["/docs/**"]` and `routeRules["/**/edit"]` have a different `renderMode`, and both are for /docs/edit. ' +
  'The first one decides there. Add `"/docs/**/edit": { renderMode: … }` to say it yourself.'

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
    expect(ruleProblems({ ...deep, '/docs/admin': { frame: 'deny' } })).toEqual([expect.stringContaining('both are for /docs/page/admin/page.')])
  })

  it('nothing to say: the same value, one inside the other, more names in the same place, an exact key, no page in common, no `frame`', () => {
    const tables: RouteRules[] = [
      { '/embed/*': { frame: ["'self'", PARTNER] }, '/**/admin/**': { frame: [PARTNER, "'self'"] } },
      { '/embed/**': { frame: [PARTNER] }, '/embed/admin/**': { frame: 'deny' }, '/**': { frame: 'same-origin' } },
      { '/embed/*': { frame: [PARTNER] }, '/embed/admin/**': { frame: 'deny' } },
      { '/*/*': { frame: [PARTNER] }, '/*/admin/**': { frame: 'deny' } },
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

it('random rules: every page that two of them decide differently is found, and with the lines that are asked for none is left', () => {
  // Of its own (mulberry32), so that a failure comes back.
  let seed = 4
  const random = (): number => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T
  const paths = ['/']
  for (const path of paths) if (path.split('/').length < 6) paths.push(...['a', 'b', 'page'].map((name) => `${path === '/' ? '' : path}/${name}`))
  const wrong: object[] = []
  let found = 0
  for (let run = 0; run < 1500; run++) {
    const glob = (): string => `/${Array.from({ length: 1 + Math.floor(random() * 3) }, () => pick(['a', 'b', '*', '**'])).join('/')}`
    const rules: RouteRules = Object.fromEntries(Array.from({ length: 2 + Math.floor(random() * 3) }, () => [glob(), { renderMode: pick(['ssr', 'spa', 'isr'] as const) }]))
    const pages = Object.fromEntries(Object.keys(rules).map((key) => [key, new Set(paths.filter((path) => matchesRouteGlob(key, path)))]))
    // Whether all pages of one key are pages of the other, or below them.
    const isBelow = (inner: string, outer: string): boolean => [...(pages[inner] ?? [])].every((page) => matchesRouteGlob(`${outer}/**`, page))
    const undecided = new Set(Object.keys(rules).flatMap((one) => Object.keys(rules).filter((other) => !isBelow(one, other)).map((other) => `${one} ${other}`)))
    const wanted = new Set<string>()
    for (const path of paths) {
      const winner = matchRouteRule(rules, path, 'renderMode')
      if (winner === undefined) continue
      for (const [key, its] of Object.entries(pages)) {
        const pair = `${winner.glob} ${key}`
        if (its.has(path) && rules[key]?.renderMode !== winner.value && undecided.has(pair)) wanted.add(pair)
      }
    }
    const conflicts = ruleConflicts(rules, 'renderMode')
    const names = conflicts.map(({ winner, other }) => `${winner} ${other}`)
    found += wanted.size
    if ([...wanted].some((name) => !names.includes(name))) wrong.push({ rules, wanted: [...wanted], names })
    for (const { winner, other, shared, page } of conflicts) {
      const isShared = [winner, other].every((key) => matchesRouteGlob(key, page)) && shared.some((key) => matchesRouteGlob(key, page))
      if (!isShared || rules[winner]?.renderMode === rules[other]?.renderMode) wrong.push({ rules, winner, other, page })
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
}, 60_000)
