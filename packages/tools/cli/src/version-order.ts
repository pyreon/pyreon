/** The order of versions, as semver has it (semver.org, 11). */

/** One whole version, as a package has it: no range, and nothing a shell or a terminal would read in another way. */
export const isVersion = (text: string): boolean => /^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/.test(text)

/** `1`, `1.x` and a part that is no number count as `0` there, so a comparison never fails. */
function partsOf(version: string): { release: number[]; prerelease: string[] } {
  const [text] = version.split('+', 1) as [string]
  const dash = text.indexOf('-')
  const numbers = (dash === -1 ? text : text.slice(0, dash)).split('.')

  return {
    release: [0, 1, 2].map((i) => Number.parseInt(numbers[i] ?? '', 10) || 0),
    prerelease: dash === -1 ? [] : text.slice(dash + 1).split('.'),
  }
}

type Order = -1 | 0 | 1

const orderOf = <T extends number | string>(a: T, b: T): Order => (a === b ? 0 : a < b ? -1 : 1)

/** The first pair that differs decides. */
function firstDifference<T>(a: readonly T[], b: readonly T[], compare: (x: T, y: T) => Order): Order {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const order = compare(a[i]!, b[i]!)
    if (order !== 0) return order
  }

  return 0
}

const isNumber = (identifier: string): boolean => /^\d+$/.test(identifier)

/** `rc.2` comes before `rc.10`, and a number before a word. */
function compareIdentifiers(a: string, b: string): Order {
  if (isNumber(a) && isNumber(b)) return orderOf(Number(a), Number(b))
  if (isNumber(a) !== isNumber(b)) return isNumber(a) ? -1 : 1

  return orderOf(a, b)
}

/** The order of `0.60.0` and `0.60.0-rc.1` without what is behind the dash. */
export const compareReleases = (a: string, b: string): Order => firstDifference(partsOf(a).release, partsOf(b).release, orderOf)

/** -1: `a` comes before `b`. A prerelease comes before its release. */
export function compareVersions(a: string, b: string): Order {
  const byRelease = compareReleases(a, b)
  if (byRelease !== 0) return byRelease
  const [left, right] = [partsOf(a).prerelease, partsOf(b).prerelease]
  if (left.length === 0 || right.length === 0) return orderOf(right.length, left.length)

  return firstDifference(left, right, compareIdentifiers) || orderOf(left.length, right.length)
}
