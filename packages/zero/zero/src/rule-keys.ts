/**
 * What a key of `routeRules` or a pattern of `ssg.withoutMiddleware` may be made of: names, `*` and `**`. `/shop/:id` and `/shop/[id]` are the name of a route in the
 * table of a build, and no address a visitor opens, so such a key would say one thing there and another on the server.
 */
import { _readPath } from '@pyreon/router/internal'
import { globSegments } from './route-globs'

/**
 * What a key needs in place of `segment`, which is itself when it says the same to the server, to the build and to every
 * host. The name of a parameter, and a name with a wildcard in it, do not: some read it as text, some as a pattern.
 */
function keySegment(segment: string): string {
  if (segment === '*' || segment === '**') return segment
  // `[...path]`, `[[id]]`, `:path*` and `:id?` can be more than one segment, or none.
  if (/^\[(?:\.\.\.|\[).*\]$|^:.*[*+?]$/.test(segment)) return '**'

  const name = _readPath(segment)
  const open = name.indexOf('[')
  const hasBrackets = open !== -1 && name.lastIndexOf(']') > open + 1

  return name.startsWith(':') || name.includes('*') || hasBrackets ? '*' : segment
}

/** The key for the pages of a route: `/shop/*` for `/shop/:id`. */
export const keyOfRoute = (pattern: string): string => `/${globSegments(pattern).map(keySegment).join('/')}`

/** One sentence when `key` has a parameter, with the key to write. `option`: where it stands in the config. */
export function keyProblems(option: string, key: string): string[] {
  const segments = globSegments(key)
  const needed = segments.map(keySegment)
  if (needed.every((segment, i) => segment === segments[i])) return []

  return [
    `\`${option}[${JSON.stringify(key)}]\` has the name of a parameter or a \`*\` inside a name. A key has names, \`*\` for any one ` +
      `segment and \`**\` for any number. Write ${JSON.stringify(`/${needed.join('/')}`)}.`,
  ]
}

/** {@link keyProblems} of every key of `routeRules`. */
export const ruleKeyProblems = (rules: object | null | undefined): string[] => Object.keys(rules ?? {}).flatMap((key) => keyProblems('routeRules', key))
