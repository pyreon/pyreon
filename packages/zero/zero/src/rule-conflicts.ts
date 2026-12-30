/**
 * Two keys of `routeRules` can share addresses while each has some of its own: `/embed/*` and `/**\/admin/**` share
 * `/embed/admin`. One of them decides there (`ruleSpecificity`), but the config does not say that this is wanted. So for a
 * setting that protects, the build and the dev server stop and name the key to write; for the others they print a warning.
 *
 * Nothing is unclear where the one that decides has a name in every place of the address in which the other has one:
 * `/embed/admin/**` and `/embed/*`. `/docs/*` and `/**\/docs` do not agree so in `/docs/docs`: each names another segment.
 */
import type { Parts } from './adapters/host-paths'
import { ANY_SEGMENT, common, globOf, globParts, isWildcard, urlKinds } from './adapters/host-paths'
import { keySegments, matchesRouteGlob, rulesWithKey } from './route-globs'
import type { RouteRule, RouteRules } from './route-modes'
import { ruleKeyProblems } from './rule-keys'

type RuleKey = keyof RouteRule

/** `true`: with the other value a page may be open to somebody who is not meant to have it. */
const PROTECTS: Record<RuleKey, boolean> = { frame: true, renderMode: false, hydrate: false }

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

/** A key as it is compared. */
const readKey = (glob: string): string => `/${keySegments(glob).join('/')}`

const partsOf = (glob: string): Parts => globParts(readKey(glob), false)[0] ?? []

/** An address of `glob` that none of `others` is for. */
function addressBeside(glob: string, others: readonly string[]): string | undefined {
  const kinds = urlKinds([glob, ...others].map(partsOf), 1000)
  // Too many to look at: only one that is for all of `glob` counts then.
  if (kinds === null) return others.length > 1 && others.some((other) => isInside(glob, other)) ? undefined : glob
  const urls = [...kinds.map((url) => url.replaceAll(ANY_SEGMENT, 'page')), ...kinds]

  return urls.find((url) => matchesRouteGlob(glob, url) && !others.some((other) => matchesRouteGlob(other, url)))
}

/** Whether every address of `inner` is one of `outer`. */
const isInside = (inner: string, outer: string): boolean => addressBeside(inner, [outer]) === undefined

/** The addresses of both globs, as few globs as say it. */
function sharedGlobs(a: string, b: string): string[] {
  const all = [...new Set(common(partsOf(a), partsOf(b)).map(globOf))]

  return all.filter((glob, i) => !all.some((other, k) => k !== i && isInside(glob, other) && (k < i || !isInside(other, glob))))
}

/** The addresses in which `winner` has a name in every place where `other` has one. */
const clearGlobs = (winner: string, other: string): string[] =>
  common(partsOf(winner), partsOf(other), (its, theirs) => its === theirs || isWildcard(theirs)).map(globOf)

const textOf = (value: unknown): string => JSON.stringify([value].flat().sort())

/** Exported for the tests. */
export function ruleConflicts(rules: RouteRules | undefined, key: RuleKey): RuleConflict[] {
  const ranked = rulesWithKey(rules, key)

  return ranked.flatMap((winner, i) =>
    ranked.slice(i + 1).flatMap((other): RuleConflict[] => {
      if (textOf(winner.value) === textOf(other.value)) return []
      const settled = [...clearGlobs(winner.glob, other.glob), ...ranked.slice(0, i).map((rule) => rule.glob)]
      const open = sharedGlobs(winner.glob, other.glob).flatMap((glob) => {
        const page = addressBeside(glob, settled)

        return page === undefined ? [] : [{ glob, page }]
      })

      return open[0] === undefined ? [] : [{ key, winner: winner.glob, other: other.glob, shared: open.map(({ glob }) => glob), page: open[0].page }]
    }),
  )
}

function sentence({ key, winner, other, shared, page }: RuleConflict): string {
  const [one, two] = [winner, other].map((glob) => `\`routeRules[${JSON.stringify(glob)}]\``)
  const lines = shared.map((glob) => `\`${JSON.stringify(glob)}: { ${key}: … }\``).join(' and ')

  return (
    `${one} and ${two} have a different \`${key}\`, and both are for ${page}. ` +
    (PROTECTS[key] ? `Say which one is right for the pages they share: add ${lines}.` : `The first one decides there. Add ${lines} to say it yourself.`)
  )
}

const sentences = (rules: RouteRules | undefined, protects: boolean): string[] =>
  (Object.keys(PROTECTS) as RuleKey[]).filter((key) => PROTECTS[key] === protects).flatMap((key) => ruleConflicts(rules, key).map(sentence))

/** What has to change in the keys before anything is built or served. A key that means nothing yet is not compared. */
export function ruleProblems(rules: RouteRules | undefined): string[] {
  const problems = ruleKeyProblems(rules)

  return problems.length > 0 ? problems : sentences(rules, true)
}

/** The keys where the order decides, for a warning. */
export const ruleWarnings = (rules: RouteRules | undefined): string[] => sentences(rules, false)
