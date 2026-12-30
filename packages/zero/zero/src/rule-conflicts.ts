/**
 * Two keys of `routeRules` can share addresses while each has some of its own: `/embed/*` and `/**\/admin/**` share
 * `/embed/admin`. One of them decides there (`ruleSpecificity`), but the config does not say that this is wanted. So for a
 * setting that protects, the build and the dev server stop and name the key to write; for the others they print a warning.
 *
 * Nothing is unclear where the one that decides names all that the other names, and more: `/embed/admin/**` and `/embed/*`.
 * They only differ in how far down they go.
 */
import { common, globOf, globParts, urlKinds } from './adapters/host-paths'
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
  /** Globs for these pages, without the ones that a more specific rule decides. */
  shared: readonly string[]
  /** One of them. */
  page: string
}

/** A key as it is compared. */
const readKey = (glob: string): string => `/${keySegments(glob).join('/')}`

const partsOf = (glob: string) => globParts(readKey(glob), false)[0] ?? []

/** Whether every address of `inner` is one of `outer`. No, when there are too many kinds of addresses to compare. */
const isInside = (inner: string, outer: string): boolean =>
  urlKinds([partsOf(inner), partsOf(outer)])?.every((url) => !matchesRouteGlob(inner, url) || matchesRouteGlob(outer, url)) ?? false

/** The addresses of both globs, as few globs as say it. */
function sharedGlobs(a: string, b: string): string[] {
  const all = [...new Set(common(partsOf(a), partsOf(b)).map(globOf))]

  return all.filter((glob, i) => !all.some((other, k) => k !== i && isInside(glob, other) && (k < i || !isInside(other, glob))))
}

const textOf = (value: unknown): string => JSON.stringify([value].flat().sort())

/** Addresses of `glob`, with nothing for each `**`, one name, and two. */
const addressesOf = (glob: string): string[] =>
  [[], ['page'], ['page', 'page']].map(
    (rest) => `/${keySegments(glob).flatMap((segment) => (segment === '**' ? rest : segment === '*' ? ['page'] : [segment])).join('/')}`,
  )

/** Exported for the tests. */
export function ruleConflicts(rules: RouteRules | undefined, key: RuleKey): RuleConflict[] {
  const ranked = rulesWithKey(rules, key)

  return ranked.flatMap((winner, i) =>
    ranked.slice(i + 1).flatMap((other): RuleConflict[] => {
      if (textOf(winner.value) === textOf(other.value) || isInside(winner.glob, `${readKey(other.glob)}/**`)) return []
      const shared = sharedGlobs(winner.glob, other.glob).filter((glob) => (ranked.find((rule) => isInside(glob, rule.glob)) ?? winner) === winner)
      const pages = shared.flatMap(addressesOf)
      const page = pages.find((path) => ranked.find((rule) => matchesRouteGlob(rule.glob, path)) === winner) ?? pages[0]

      return page === undefined ? [] : [{ key, winner: winner.glob, other: other.glob, shared, page }]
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
