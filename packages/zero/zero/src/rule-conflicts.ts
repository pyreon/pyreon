/**
 * Two keys of `routeRules` can share addresses while each has some of its own: `/embed/*` and `/**\/admin/**` share
 * `/embed/admin`. One of them decides there (`ruleSpecificity`), but the config does not say that this is wanted. So for a
 * setting that protects, the build and the dev server stop and name the key to write; for the others they print a warning.
 *
 * Nothing is unclear where the one that decides has a name in every place of the address in which the other has one:
 * `/embed/admin/**` and `/embed/*`. `/docs/*` and `/**\/docs` do not agree so in `/docs/docs`: each names another segment.
 */
import type { Parts } from './adapters/host-paths'
import { ANY_SEGMENT, common, globOf, globParts, isWildcard, NAMES, ONE, urlKinds } from './adapters/host-paths'
import { keySegments, matchesRouteGlob, ruleSpecificity, rulesWithKey } from './route-globs'
import type { RouteRule, RouteRules } from './route-modes'
import { ruleKeyProblems } from './rule-keys'

type RuleKey = keyof RouteRule

/** `true`: with the other value a page may be open to somebody who is not meant to have it. */
const PROTECTS: Record<RuleKey, boolean> = { frame: true, renderMode: false, hydrate: false }

/** Whether a rule says something that protects its pages. */
export const protectsPages = (rule: RouteRule | undefined): boolean =>
  (Object.keys(PROTECTS) as RuleKey[]).some((key) => PROTECTS[key] && rule?.[key] !== undefined && rule[key] !== null)

/** Two keys with a different value for `key`. */
interface RuleConflict {
  key: RuleKey
  /** The one that decides on the pages they share. */
  winner: string
  other: string
  /** Globs for the pages on which nothing says that this is wanted. */
  shared: readonly string[]
  /** One of them. */
  page: string
}

/** What a key is for, read once: its names as a person reads them. */
interface Pattern {
  glob: string
  parts: Parts
}

const patternOf = (parts: Parts): Pattern => ({ glob: globOf(parts), parts })

const readKey = (glob: string): Pattern => patternOf(globParts(`/${keySegments(glob).join('/')}`, false)[0] ?? [])

/** An address of `glob` that none of `others` is for. Those that share nothing with it say nothing here. */
function addressBeside({ glob, parts }: Pattern, others: readonly Pattern[]): string | undefined {
  const near: Pattern[] = []
  for (const other of others) {
    const shared = common(parts, other.parts)
    if (shared.some((both) => globOf(both) === glob)) return undefined
    if (shared.length > 0) near.push(other)
  }
  const isFree = (url: string): boolean => matchesRouteGlob(glob, url) && !near.some((other) => matchesRouteGlob(other.glob, url))
  // Mostly it is the shortest one.
  const shortest = `/${parts.filter((part) => part !== NAMES).map((part) => (part === ONE ? 'page' : part)).join('/')}`
  if (isFree(shortest)) return shortest
  const kinds = urlKinds([parts, ...near.map((other) => other.parts)], 1000)
  // Too many to look at: only one that is for all of `glob` counts then.
  if (kinds === null) return near.length > 1 && near.some((other) => addressBeside({ glob, parts }, [other]) === undefined) ? undefined : glob

  return [...kinds.map((url) => url.replaceAll(ANY_SEGMENT, 'page')), ...kinds].find(isFree)
}

/** Whether every address of `inner` is one of `outer`. */
const isInside = (inner: Pattern, outer: Pattern): boolean => addressBeside(inner, [outer]) === undefined

/** As few of `all` as are for the same addresses. */
const fewest = (all: readonly Pattern[]): Pattern[] =>
  all.filter((one, i) => !all.some((other, k) => k !== i && isInside(one, other) && (k < i || !isInside(other, one))))

/** What `winner` and `other` share: `clear` are the addresses in which `winner` has a name in every place where `other` has one, `pages` the rest. */
function unclearPages(winner: Parts, other: Parts): { pages: Pattern[]; clear: Pattern[] } {
  const clear = common(winner, other, (its, theirs) => its === theirs || isWildcard(theirs)).map(patternOf)
  const known = new Set(clear.map(({ glob }) => glob))
  const shared = new Map(common(winner, other).map((parts) => [globOf(parts), patternOf(parts)]))

  return { pages: fewest([...shared.values()].filter(({ glob }) => !known.has(glob))), clear }
}

const textOf = (value: unknown): string => JSON.stringify([value].flat().sort())

/** One key with its value, as text. */
interface Rule extends Pattern {
  written: string
  text: string
}

/** The keys that say something about `key`, the one that decides first. */
const rankedRules = (rules: RouteRules | undefined, key: RuleKey): Rule[] =>
  rulesWithKey(rules, key).map(({ glob, value }) => ({ ...readKey(glob), written: glob, text: textOf(value) }))

/** Two keys for the same pages, as `/docs` and `/docs/` or `/café` and `/caf%C3%A9`, with a different value. Exported for the tests. */
export function doubledKeys(rules: RouteRules | undefined, key: RuleKey): [first: string, other: string][] {
  const ranked = rankedRules(rules, key)

  return ranked.flatMap((first, i) =>
    ranked
      .slice(i + 1)
      .filter((other) => first.text !== other.text && ruleSpecificity(first.glob) === ruleSpecificity(other.glob) && isInside(first, other) && isInside(other, first))
      .map((other): [string, string] => [first.written, other.written]),
  )
}

/** Exported for the tests. */
export function ruleConflicts(rules: RouteRules | undefined, key: RuleKey): RuleConflict[] {
  const ranked = rankedRules(rules, key)

  return ranked.flatMap((winner, i) =>
    ranked.slice(i + 1).flatMap((other): RuleConflict[] => {
      if (winner.text === other.text) return []
      const { pages, clear } = unclearPages(winner.parts, other.parts)
      const open = pages.flatMap((pattern) => {
        const page = addressBeside(pattern, [...clear, ...ranked.slice(0, i)])

        return page === undefined ? [] : [{ glob: pattern.glob, page }]
      })

      return open[0] === undefined ? [] : [{ key, winner: winner.written, other: other.written, shared: open.map(({ glob }) => glob), page: open[0].page }]
    }),
  )
}

const named = (glob: string): string => `\`routeRules[${JSON.stringify(glob)}]\``

const doubledSentence = (key: RuleKey, first: string, other: string): string =>
  `${named(first)} and ${named(other)} are for the same pages and have a different \`${key}\`. ${PROTECTS[key] ? '' : 'The first one decides. '}Keep one of them.`

function sentence({ key, winner, other, shared, page }: RuleConflict): string {
  const lines = shared.map((glob) => `\`${JSON.stringify(glob)}: { ${key}: … }\``).join(' and ')

  return (
    `${named(winner)} and ${named(other)} have a different \`${key}\`, and both are for ${page}. ` +
    (PROTECTS[key] ? `Say which one is right for the pages they share: add ${lines}.` : `The first one decides there. Add ${lines} to say it yourself.`)
  )
}

const sentences = (rules: RouteRules | undefined, protects: boolean): string[] =>
  (Object.keys(PROTECTS) as RuleKey[])
    .filter((key) => PROTECTS[key] === protects)
    .flatMap((key) => [...doubledKeys(rules, key).map(([first, other]) => doubledSentence(key, first, other)), ...ruleConflicts(rules, key).map(sentence)])

/** What has to change in the keys before anything is built or served. A key that means nothing yet is not compared. */
export function ruleProblems(rules: RouteRules | undefined): string[] {
  const problems = ruleKeyProblems(rules)

  return problems.length > 0 ? problems : sentences(rules, true)
}

/** The keys where the order decides, for a warning. */
export const ruleWarnings = (rules: RouteRules | undefined): string[] => sentences(rules, false)
