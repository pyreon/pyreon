/**
 * The canonical form of a URL pathname, as text. No imports beyond the
 * route-path predicate, so `@pyreon/server/paths` can carry it for code that
 * reads a `base` at build time. What it is for: `canonical-path.ts`.
 */
import { isRoutePath } from './route-path'

const ESCAPE = /%[\da-f]{2}/gi
/** `%XX` of an unreserved character: `-` `.` digits, letters, `_` and `~`. */
const ENCODED_UNRESERVED = /^%(?:2[de]|3\d|4[1-9a-f]|5[0-9af]|6[1-9a-f]|7[0-9ae])$/i

/** The character `%XX` stands for (an ASCII one). */
export const decodeEscape = (escape: string): string => String.fromCharCode(Number.parseInt(escape.slice(1), 16))

/** Whether the router decodes `segment` (it reads one that does not decode as written). */
export function decodes(segment: string): boolean {
  try {
    decodeURIComponent(segment)

    return true
  } catch {
    return false
  }
}

function canonicalSegment(segment: string): string {
  if (!segment.includes('%') || !decodes(segment)) return segment

  return segment.replace(ESCAPE, (escape) =>
    ENCODED_UNRESERVED.test(escape) ? decodeEscape(escape) : escape.toUpperCase(),
  )
}

export const segmentsOf = (path: string): string[] => path.split('/').filter((s) => s.length > 0)

/** `segments` as a path that starts with exactly one `/`, with `like`'s trailing slash. */
export function joinPath(segments: readonly string[], like: string): string {
  return segments.length === 0 ? '/' : `/${segments.join('/')}${like.endsWith('/') ? '/' : ''}`
}

/**
 * The canonical form of a URL pathname: runs of `/` are one, a percent-encoded
 * unreserved character is that character, other escapes have upper-case digits.
 *
 * @internal
 */
export function _canonicalPathname(pathname: string): string {
  if (!pathname.includes('//') && !pathname.includes('%')) return pathname

  return joinPath(segmentsOf(pathname).map(canonicalSegment), pathname)
}

/**
 * An app's `base` as request paths under it are written (`/caf%c3%a9` and
 * `/café` are `/caf%C3%A9`): read once, at start-up, so comparing a request
 * path with it as text is enough. Not a root-relative path: `base` itself.
 *
 * @internal
 */
export function _canonicalBase(base: string): string {
  return isRoutePath(base) ? _canonicalPathname(new URL(base, 'http://localhost').pathname) : base
}
