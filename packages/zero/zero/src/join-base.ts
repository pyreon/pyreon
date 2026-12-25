/**
 * `path` under `base`, with one slash between them: the one place where zero puts a base in front of a path. `base` may end
 * with a slash or not, and may be a CDN address (`https://cdn.example.com/x/`).
 */
export function joinBase(base: string, path: string): string {
  const b = base.endsWith('/') ? base : base + '/'
  const p = path.startsWith('/') ? path.slice(1) : path
  return b + p
}

/** `https://…`: an address that is complete, so nothing goes in front of it. */
export const isFullUrl = (url: string): boolean => /^https?:\/\//i.test(url)

const bare = (address: string): string => (address.endsWith('/') ? address.slice(0, -1) : address)

/** What comes after `prefix` in `url`, as a path. `undefined` when `url` only begins the same: `/application`, `https://x.community`. */
function pathBelow(url: string, prefix: string): string | undefined {
  if (!url.startsWith(prefix)) return undefined
  const rest = url.slice(prefix.length)
  if (rest.startsWith('/')) return rest

  return rest === '' || rest.startsWith('?') || rest.startsWith('#') ? `/${rest}` : undefined
}

/** A URL that the app wrote itself: `/about` goes under `base`, while a path that has the base already and another site's address stay. */
export function withBase(base: string, url: string): string {
  if (!url.startsWith('/') || url.startsWith('//')) return url

  return pathBelow(url, bare(base)) === undefined ? joinBase(base, url) : url
}

/** The path in the app that a request path names: without `base` when it is below it, else as it is (a proxy may have removed the base). */
export const withoutBase = (base: string, pathname: string): string => pathBelow(pathname, bare(base)) ?? pathname

/**
 * The address of the app's `/`, without a trailing slash: `origin` and `base`. An `origin` that ends with the base already
 * (`https://example.com/blog`) stays as it is.
 */
export function appAddress(origin: string, base: string): string {
  const address = bare(origin)
  const prefix = bare(base)

  return address.replace(/^[a-z]+:\/\/[^/]*/i, '').endsWith(prefix) ? address : address + prefix
}

/**
 * The path in the app, with query and hash, of the page that `url` names. `url` is an address or a path, with the base or
 * without it. `undefined` when it is on another site.
 */
export function pathInApp(url: string, origin: string, base: string): string | undefined {
  for (const prefix of [appAddress(origin, base), bare(origin), bare(base)]) {
    const path = prefix === '' ? undefined : pathBelow(url, prefix)
    if (path !== undefined) return path
  }

  return url.startsWith('/') && !url.startsWith('//') ? url : undefined
}
