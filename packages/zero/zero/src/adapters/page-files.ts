/**
 * The pages that a host sends from their files, in an app with a server: the
 * ones the build prerendered (`renderMode: 'ssg'`). One rule for every adapter,
 * so a page cannot be a file on one host and be rendered at each request on
 * another:
 *
 * - {@link prerenderedPages} lists them. What is not in the list, or whose file
 *   is gone, the server renders.
 * - {@link filesOfPage} says where the file of a page is, and
 *   {@link pageFileRuntime} says the same in a server that a build writes.
 * - Only GET and HEAD get the file. A form posts to the address of its page, and
 *   that request is for the server.
 * - A slash at the end of an address makes no difference, as for the router.
 */
import { PRERENDERED_PATHS } from './stage'

export type SsgFormat = 'file' | 'directory' | 'both'

/**
 * The files of the page at `path` in the client folder, the one that a server
 * sends first. `/` and a path that ends in `.html` have one, whatever the
 * `ssg.format`: `/index.html`, and the path itself.
 */
export function filesOfPage(path: string, format: SsgFormat = 'directory'): string[] {
  if (path === '/') return ['/index.html']
  if (path.endsWith('.html')) return [path]

  return [...(format === 'file' ? [] : [`${path}/index.html`]), ...(format === 'directory' ? [] : [`${path}.html`])]
}

/** The paths of the prerendered pages, decoded and without the base. No list: the build has none, and the server renders every page. */
export async function prerenderedPages(outDir: string): Promise<string[]> {
  const { readFile } = await import('node:fs/promises')
  const { join } = await import('node:path')
  try {
    const { paths } = JSON.parse(await readFile(join(outDir, PRERENDERED_PATHS), 'utf-8')) as { paths?: unknown }

    return Array.isArray(paths) ? paths.filter((path): path is string => typeof path === 'string' && path.startsWith('/')) : []
  } catch {
    return []
  }
}

/** `__pyreonPageFile(pages, path)` for the servers that a build writes (Node, Bun, Deno): the file of the page at `path`, or `null` when it is not one of `pages`. */
export const pageFileRuntime = (format: SsgFormat | undefined): string => `// A slash at the end of the address makes no difference.
function __pyreonPageFile(pages, path) {
  const page = path !== "/" && path.endsWith("/") ? path.slice(0, -1) : path
  if (!pages.has(page)) return null
  return page.endsWith(".html") ? page : page === "/" ? "/index.html" : page + ${format === 'file' ? '".html"' : '"/index.html"'}
}
`
