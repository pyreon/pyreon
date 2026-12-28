/** What a declared range says about the version a project is on. */
import { compareReleases, compareVersions } from '@pyreon/version-order'

/** One version in a range, with the parts it leaves out: `0.59`, `0.59.x`, `*`. */
const PART = String.raw`(?:\d+|[xX*])`
const VERSION = new RegExp(String.raw`^((?:[\^~=v]|[<>]=?)*)(${PART})(?:\.(${PART}))?(?:\.(${PART}))?(-[\w.-]+)?(?:\+[\w.-]+)?$`)

/**
 * The lowest version a range allows, with missing parts read as `.0`: `^0.59` and `0.59.x` start at `0.59.0`. `'installed'` when
 * the range names none (`*`, `latest`, `<1`): the version in `node_modules` tells then. `null` when it is no range of a registry
 * version (`file:`, `workspace:`, `catalog:`, an `npm:` alias, a git address).
 */
export function rangeStart(range: string): string | 'installed' | null {
  const text = range.trim()
  if (/[:/#]/.test(text)) return null
  // A dist-tag: `latest`, `next`.
  if (/^[a-z][\w.-]*$/i.test(text) && !/^v?(?:\d|x(?:\.|$))/i.test(text)) return 'installed'
  const starts = text.split('||').map(startOfAll)
  if (starts.includes(null)) return null
  if (starts.includes('installed')) return 'installed'

  return (starts as string[]).reduce((min, v) => (compareVersions(v, min) < 0 ? v : min))
}

/** `>=0.58 <0.61`, `>=0.58<0.61` and `0.58 - 0.60` have two parts, `>= 0.59` is one. */
const partsOf = (range: string): string[] =>
  range
    .trim()
    .replace(/^(\S+)\s+-\s+(\S+)$/, '>=$1 <=$2')
    .replaceAll(/([\^~=v<>])\s+/g, '$1')
    .replaceAll(/([\w.*])(?=[<>~^])/g, '$1 ')
    .split(/\s+/)
    .filter((part) => part !== '')

/** `>=0.58 <0.61` and `0.58 - 0.60`: what has to hold together starts at its lower bound. */
function startOfAll(range: string): string | 'installed' | null {
  const bounds = partsOf(range).map(startOfOne)
  if (bounds.includes(null)) return null

  return bounds.find((bound) => bound !== 'installed') ?? 'installed'
}

function startOfOne(part: string): string | 'installed' | null {
  const found = VERSION.exec(part)
  if (!found) return null
  const [, , major, minor, patch, pre = ''] = found
  if (part.startsWith('<') || !/^\d/.test(major!)) return 'installed'
  const numbers = [major, minor, patch].map((n) => (n !== undefined && /^\d/.test(n) ? n : '0'))

  return `${numbers.join('.')}${patch === undefined ? '' : pre}`
}

/** `latest`, `*`: the install decides on the version, and `package.json` says nothing about it. */
export const followsInstall = (range: string): boolean => rangeStart(range) === 'installed' && !range.trim().startsWith('<')

interface Bound {
  sign: '>=' | '>' | '<' | '<='
  version: string
}

/** `version` is one that `range` takes, by the rules of npm. A range that `rangeStart` does not read takes none. */
export const satisfies = (version: string, range: string): boolean =>
  range.split('||').some((all) => {
    const bounds = partsOf(all).map(boundsOf)

    return bounds.every((of) => of !== null) && isInside(version.split('+', 1)[0]!, bounds.flat())
  })

function isInside(version: string, bounds: readonly Bound[]): boolean {
  if (!bounds.every(({ sign, version: bound }) => holds(compareVersions(version, bound), sign))) return false
  // `^0.59.0` takes no `0.60.0-rc.1` and no `0.59.1-rc.1`: a prerelease counts only beside one of the same release.
  return !version.includes('-') || bounds.some((bound) => bound.version.includes('-') && compareReleases(bound.version, version) === 0)
}

const holds = (order: number, sign: Bound['sign']): boolean => (order === 0 ? sign.endsWith('=') : order < 0 === sign.startsWith('<'))

/** The limits one part of a range stands for: `^0.59.1` is `>=0.59.1 <0.60.0-0`. */
function boundsOf(part: string): Bound[] | null {
  const found = VERSION.exec(part)
  if (!found) return null
  const [, sign = '', ...rest] = found
  const free = rest.slice(0, 3).findIndex((n) => n === undefined || !/^\d/.test(n))
  const given = rest.slice(0, free === -1 ? 3 : free).map(Number)
  if (given.length === 0) return /^v?[<>]$/.test(sign) ? [{ sign: '<', version: '0.0.0-0' }] : []
  const isWhole = given.length === 3
  const lowest = `${[...given, 0, 0].slice(0, 3).join('.')}${isWhole ? (rest[3] ?? '') : ''}`
  const last = given.length - 1

  if (sign.includes('^')) return between(lowest, given, given.findIndex((n) => n > 0))
  if (sign.includes('~')) return between(lowest, given, Math.min(1, last))
  if (sign.includes('>=')) return [{ sign: '>=', version: lowest }]
  if (sign.includes('<=')) return [isWhole ? { sign: '<=', version: lowest } : below(given, last)]
  if (sign.includes('>')) return [isWhole ? { sign: '>', version: lowest } : { sign: '>=', version: raised(given, last) }]
  if (sign.includes('<')) return [{ sign: '<', version: isWhole ? lowest : `${lowest}-0` }]

  return isWhole
    ? [
        { sign: '>=', version: lowest },
        { sign: '<=', version: lowest },
      ]
    : between(lowest, given, last)
}

const between = (lowest: string, given: readonly number[], at: number): Bound[] => [
  { sign: '>=', version: lowest },
  below(given, at === -1 ? given.length - 1 : at),
]

/** Under the next version, and under its prereleases: `-0` comes before each of them. */
const below = (given: readonly number[], at: number): Bound => ({ sign: '<', version: `${raised(given, at)}-0` })

/** `[0, 59, 1]` raised at the minor is `0.60.0`. */
const raised = (given: readonly number[], at: number): string => [0, 1, 2].map((i) => (i < at ? given[i] : i === at ? given[i]! + 1 : 0)).join('.')
