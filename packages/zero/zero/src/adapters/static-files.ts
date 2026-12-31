/**
 * The non-hashed static files a deploy must serve AS FILES — everything the
 * user put in `public/` (plus anything a plugin wrote beside it), other than
 * the content-hashed `<assetsDir>/` tree every adapter already routes by
 * prefix.
 *
 * ## Why this exists
 *
 * The serverless / edge adapters route every request to the SSR function by
 * default. A file without a route of its own (`humans.txt`, `og.png`,
 * `icons/…`, `/.well-known/security.txt`) is SHADOWED: the function answers it
 * with a server-rendered HTML page, status 200. A route for a file that is NOT
 * there is wrong too: the host answers 404 for a `/robots.txt` or
 * `/sitemap.xml` that a middleware of the app serves. So a route list names
 * these files, and nothing written by hand. `e2e/edge-runtimes.spec.ts` runs
 * the artifacts in workerd, Deno and Vercel's Edge Runtime; a Node-invoked
 * unit test cannot see the routing, which is the platform's.
 *
 * Enumerating the files at build time is the only complete answer: a
 * runtime "does this file exist?" check needs a filesystem the edge does not
 * have.
 *
 * Skipped: dotfiles/dirs other than `.well-known/` (`.vite/`), HTML (the SSR template and any
 * prerendered page — their routing is the render mode's business), the
 * `<assetsDir>/` tree (prefix-routed already), top-level `_`-prefixed entries
 * (platform config and zero manifests: `_headers`, `_routes.json`,
 * `_worker.js`, `_redirects`, `_pyreon-*.json`, `_server/`) and any
 * caller-named top-level entry (server bundles staged beside the client).
 *
 * `html: true` lists the HTML files as well (every file a static host serves
 * outside `<assetsDir>/`).
 *
 * @returns URL paths with a leading `/`, sorted (deterministic output).
 */
export async function listStaticFiles(
  dir: string,
  options: { assetsDir?: string | undefined; skip?: readonly string[]; html?: boolean } = {},
): Promise<string[]> {
  const { readdir } = await import('node:fs/promises')
  const { join } = await import('node:path')
  const assets = `${trimSlashes(options.assetsDir && options.assetsDir.length > 0 ? options.assetsDir : 'assets')}/`
  const skip = new Set(options.skip ?? [])
  const out: string[] = []

  const walk = async (abs: string, rel: string): Promise<void> => {
    let entries: import('node:fs').Dirent[]
    try {
      entries = await readdir(abs, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const name = entry.name
      if (name.startsWith('.') && !(rel === '' && name === '.well-known')) continue
      if (rel === '' && (name.startsWith('_') || skip.has(name))) continue
      const childRel = rel === '' ? name : `${rel}/${name}`
      if (`${childRel}/`.startsWith(assets)) continue
      if (entry.isDirectory()) await walk(join(abs, name), childRel)
      else if (entry.isFile() && (options.html === true || !name.endsWith('.html'))) out.push(`/${childRel}`)
    }
  }
  await walk(dir, '')
  return out.sort()
}

/** `path`, with the names as they are on the disk, as a request has it: `/größe.pdf` is asked for as `/gr%C3%B6%C3%9Fe.pdf`. */
export const requestedPath = (path: string): string =>
  new URL(`http://host${path.replace(/[%?#\\]/g, encodeURIComponent)}`).pathname

/** The two forms of `path`, for a host that does not say which one it compares its rules with. */
export const pathForms = (path: string): string[] => [...new Set([path, requestedPath(path)])]

/**
 * {@link pathForms} for a rule that sends the file at `path`. A name that holds an
 * escape has one form: a request for `/a%2Fb` is not for the file `a%2Fb`, which
 * is asked for as `/a%252Fb`.
 */
export const fileForms = (path: string): string[] => (/%[\da-f]{2}/i.test(path) ? [requestedPath(path)] : pathForms(path))

/**
 * `parts` as the alternatives of a pattern (`a|b|c`), or of several: Vercel
 * documents 4096 characters for the `src` of a route, and a site can have
 * thousands of pages.
 */
export function alternatives(parts: readonly string[], limit = 4000): string[] {
  const patterns: string[] = []
  for (const part of parts) {
    const last = patterns.at(-1)
    if (last !== undefined && last.length + part.length < limit) patterns[patterns.length - 1] = `${last}|${part}`
    else patterns.push(part)
  }

  return patterns
}

/**
 * Strip every leading and trailing `/` — `'//assets/'` → `'assets'`.
 *
 * An index scan, deliberately not `replace(/^\/+|\/+$/g, '')`: the `\/+$`
 * alternative is retried from every `/` in a run that is not at the end of
 * the string, so a value made of many slashes followed by anything else costs
 * O(n²) (CodeQL `js/polynomial-redos`). `assetsDir` is user config, and this
 * runs at build time, so it is not an attack surface — but a linear scan is
 * also simply the clearer statement of what is meant.
 */
export function trimSlashes(value: string): string {
  let start = 0
  let end = value.length
  while (start < end && value.charCodeAt(start) === 47) start++
  while (end > start && value.charCodeAt(end - 1) === 47) end--
  return value.slice(start, end)
}
