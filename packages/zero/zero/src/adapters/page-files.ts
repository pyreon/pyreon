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
 * - A slash at the end of an address makes no difference, as for the router. An
 *   encoded slash does (`/a%2Fb` is the page `[slug].tsx`, not `a/b.tsx`), and so
 *   does an empty part (`//`): these addresses are for the server.
 */
import { PRERENDERED_PATHS } from './stage'

export type SsgFormat = 'file' | 'directory' | 'both'

/** The page at `path`: `/about` for `/about/`, which `ssg.paths` and a `getStaticPaths` may say. */
function withoutEndSlash(path: string): string {
  let end = path.length
  while (end > 1 && path.charCodeAt(end - 1) === 47) end--

  return path.slice(0, end)
}

/** The pages at `paths`, each once and in one spelling. */
export const pagesAt = (paths: readonly string[]): string[] => [...new Set(paths.map(withoutEndSlash))]

/** The pages at `paths` for the list that a server gets ({@link PRERENDERED_PATHS}): none that only an address with an empty part would ask for. */
export const listedPages = (paths: readonly string[]): string[] => pagesAt(paths).filter((page) => !page.includes('//'))

/**
 * The files of the page at `path` in the client folder, the one that a server
 * sends first. `/` and a path that ends in `.html` have one, whatever the
 * `ssg.format`: `/index.html`, and the path itself.
 */
export function filesOfPage(path: string, format: SsgFormat = 'directory'): string[] {
  const page = withoutEndSlash(path)
  if (page === '/') return ['/index.html']
  if (page.endsWith('.html')) return [page]

  return [...(format === 'file' ? [] : [`${page}/index.html`]), ...(format === 'directory' ? [] : [`${page}.html`])]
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

/**
 * `__pyreonPageFile(pages, path, pathname)` for the servers that a build writes
 * (Node, Bun, Deno): the file of the page at `path`, or `null` when it is not one
 * of `pages`. `pathname` is the same address as the request has it.
 */
export const pageFileRuntime = (format: SsgFormat | undefined): string => `// A slash at the end of the address makes no difference. An encoded slash and an
// empty part do: the router finds another page there, or none.
function __pyreonPageFile(pages, path, pathname) {
  if (/%2f|\\/\\//i.test(pathname)) return null
  const page = path !== "/" && path.endsWith("/") ? path.slice(0, -1) : path
  if (!pages.has(page)) return null
  return page.endsWith(".html") ? page : page === "/" ? "/index.html" : page + ${format === 'file' ? '".html"' : '"/index.html"'}
}
`
