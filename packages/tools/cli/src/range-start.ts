/** What a declared range says about the version a project is on. */

/** One version in a range, with the parts it leaves out: `0.59`, `0.59.x`, `*`. */
const PART = String.raw`(?:\d+|[xX*])`
const VERSION = new RegExp(String.raw`^([\^~=v]|[<>]=?)*(${PART})(?:\.(${PART}))?(?:\.(${PART}))?(-[\w.-]+)?(?:\+[\w.-]+)?$`)

/**
 * The lowest version a range allows, with missing parts read as `.0`: `^0.59` and `0.59.x` start at `0.59.0`. `'installed'` when
 * the range names none (`*`, `latest`, `<1`): the version in `node_modules` tells then. `null` when it is no range of a registry
 * version (`file:`, `workspace:`, `catalog:`, an `npm:` alias, a git address).
 */
export function rangeStart(range: string): string | 'installed' | null {
  const text = range.trim()
  if (/[:/#]/.test(text)) return null
  // A dist-tag: `latest`, `next`.
  if (/^[a-z][\w.-]*$/i.test(text) && !/^[vx]/i.test(text)) return 'installed'
  const starts = text.split('||').map(startOfAll)
  if (starts.includes(null)) return null
  if (starts.includes('installed')) return 'installed'

  return (starts as string[]).reduce((min, v) => (isBelow(v, min) ? v : min))
}

/** `>=0.58 <0.61` and `0.58 - 0.60`: what has to hold together starts at its lower bound. */
function startOfAll(range: string): string | 'installed' | null {
  // `>= 0.59` is one bound.
  const parts = range.trim().replaceAll(/([\^~=v<>])\s+/g, '$1').split(/\s+(?:-\s+)?/)
  const bounds = parts.filter((part) => part !== '').map(startOfOne)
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

function isBelow(a: string, b: string): boolean {
  const [left, right] = [a, b].map((v) => v.split('-', 1)[0]!.split('.').map(Number)) as [number[], number[]]
  const at = left.findIndex((n, i) => n !== right[i])

  return at === -1 ? a.includes('-') && !b.includes('-') : left[at]! < right[at]!
}
