/**
 * A folder in parentheses groups route files and is no part of an address: `routes/(admin)/users.tsx` is the page `/users`.
 * So the key of `routeRules` for it is `/users`.
 */
import { _readPath } from '@pyreon/router/internal'
import { filePathToUrlPath, stripRouteExtension } from '@pyreon/compiler/fs-route-convention'
import { isPageRoute, parseFileRoutes } from './fs-router'
import { globSegments, keySegments, matchesRouteGlob } from './route-globs'
import type { RouteRules } from './route-modes'
import { protectsPages } from './rule-conflicts'
import { keyOfRoute } from './rule-keys'

/** More keys than this are counted and not listed. */
const MOST_LISTED = 10

const isFolderName = (segment: string): boolean => /^\(.*\)$/.test(segment)

const pathOf = (segments: readonly string[]): string => `/${segments.join('/')}`

/** What {@link keysWithFolders} found. */
interface FolderKeys {
  /** The ones that protect a page, or would: the build stops. */
  problems: string[]
  warnings: string[]
}

/** The keys with the name of a folder in parentheses of the route `files`, each with the keys to write. */
export function keysWithFolders(rules: RouteRules | undefined, files: readonly string[]): FolderKeys {
  const found: FolderKeys = { problems: [], warnings: [] }
  const keys = Object.keys(rules ?? {}).filter((key) => keySegments(key).some(isFolderName))
  if (keys.length === 0) return found
  const names = files.map((file) => stripRouteExtension(file).split('/'))
  const folders = new Set(names.flatMap((segments) => segments.filter(isFolderName)))
  // Under another name such a folder is a part of the path as any other one.
  const marked = (segments: readonly string[]): string[] => segments.map((segment) => (folders.has(segment) ? `folder ${segment}` : segment))
  const pages = parseFileRoutes([...files])
    .filter(isPageRoute)
    .map(({ filePath, urlPath }) => ({ address: urlPath, path: filePathToUrlPath(marked(stripRouteExtension(filePath).split('/')).join('/')) }))
  // An address can have such a name, when the name of a folder is encoded: `%28admin%29`.
  const inAddresses = new Set(pages.flatMap(({ address }) => globSegments(address).map((segment) => _readPath(segment))))
  const isNoPart = (segment: string): boolean => folders.has(segment) && !inAddresses.has(segment)

  for (const key of keys) {
    const segments = keySegments(key)
    const folder = segments.find(isNoPart)
    if (folder === undefined) continue
    const pagesOf = (glob: string): typeof pages => pages.filter(({ path }) => matchesRouteGlob(glob, path))
    const marker = pathOf(marked(segments))
    const inside = pagesOf(marker)
    // `/(admin)`, and no page is in the folder itself: the key is for nothing, and the pages below are what it can mean.
    const isFolder = inside.length === 0 && isNoPart(segments.at(-1) as string)
    const short = pathOf(segments.filter((segment) => !isNoPart(segment)))
    // Without the folder the key can be for the pages beside it too: then each page has a key of its own.
    const isShortEnough = !isFolder && pages.every((page) => inside.includes(page) || !matchesRouteGlob(short, page.address))
    const wanted = isFolder ? pagesOf(`${marker}/**`) : inside
    const needed = isShortEnough ? [short] : [...new Set(wanted.map(({ address }) => keyOfRoute(address)))].sort()
    const what = isFolder ? 'is a folder without an address, not a page' : `has the name of the folder \`${folder}\`, which is no part of an address`
    ;(protectsPages(rules?.[key]) ? found.problems : found.warnings).push(`\`routeRules[${JSON.stringify(key)}]\` ${what}.${writeThese(needed)}`)
  }

  return found
}

function writeThese(keys: readonly string[]): string {
  if (keys.length === 0) return ' It is for no page: remove the key.'
  const more = keys.length > MOST_LISTED ? ` and ${keys.length - MOST_LISTED} more` : ''

  return ` Write ${keys.slice(0, MOST_LISTED).map((key) => JSON.stringify(key)).join(', ')}${more}.`
}
