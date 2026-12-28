/**
 * What failed while a build prerendered its pages, and what the output lacks
 * because of it: the error report, and the message a static build ends with.
 */
import { mkdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { collectFileRouteModes } from './fs-router'
import { matchPattern, stripLocale } from './pipeline'
import { writeFileAtomic } from './ssr-build-shared'
import type { ZeroConfig } from './types'

/** One entry of the build's error list. */
export interface SsgError {
  /** The page, the route pattern, the 404 file, or a name in parentheses for anything else. */
  path: string
  error: unknown
  /**
   * What the output lacks:
   * - `page`: a page whose render failed, which `ssg.onPathError` was asked about.
   * - `file`: a page that rendered and could not be written.
   * - `route`: every page of a route, because its `getStaticPaths` failed.
   * - `404`: a 404 page.
   * - `nothing`: `ssg.onPathError` supplied the page, or no page was involved
   *   (a callback, a deploy adapter).
   */
  missing: 'page' | 'file' | 'route' | '404' | 'nothing'
}

/** The parts of the output an error list says are missing. */
export interface MissingOutput {
  pages: string[]
  routes: string[]
  notFoundPages: string[]
  /** Whether `ssg.onPathError` can supply one of `pages`. */
  replaceable: boolean
}

export function missingOutput(errors: readonly SsgError[]): MissingOutput {
  const of = (...kinds: SsgError['missing'][]): string[] =>
    errors.filter((e) => kinds.includes(e.missing)).map((e) => e.path)

  return {
    pages: of('page', 'file'),
    routes: of('route'),
    notFoundPages: of('404'),
    replaceable: errors.some((e) => e.missing === 'page'),
  }
}

/** The error a static build ends with, or `undefined` when nothing is missing. */
export function missingOutputMessage(missing: MissingOutput, reportPath: string | undefined): string | undefined {
  const { pages, routes, notFoundPages, replaceable } = missing
  const what: string[] = []
  const how: string[] = []
  if (pages.length > 0) {
    what.push(`${pages.length} ${pages.length === 1 ? 'page' : 'pages'} failed to prerender: ${listOf(pages)}.`)
    const fix = `Fix the ${pages.length === 1 ? 'page' : 'pages'}`
    how.push(replaceable ? `${fix}, or return one to publish instead from \`ssg.onPathError\`.` : `${fix}.`)
  }
  if (routes.length > 0) {
    what.push(`No page of ${listOf(routes)} was prerendered, because \`getStaticPaths\` failed.`)
    how.push('Fix `getStaticPaths`, or catch the error inside it and return the pages that can be built.')
  }
  if (notFoundPages.length > 0) {
    what.push(`The 404 page is missing: ${listOf(notFoundPages)}.`)
    how.push('Fix the 404 page, or set `ssg.emit404: false` to build without one.')
  }
  if (what.length === 0) return undefined
  const where = `The errors are printed above${reportPath ? ` and saved in ${reportPath}` : ''}.`

  return `[Pyreon] ${[...what, where, ...how].join(' ')}`
}

/**
 * A line for everything that is missing: the page, its route file and what went
 * wrong. For watch mode, where the next build's output follows and the errors
 * above are soon out of sight.
 */
export async function causesOf(errors: readonly SsgError[], root: string, config: ZeroConfig): Promise<string> {
  // Sorted: the file that serves a path is the first one that matches it.
  const files = await collectFileRouteModes(join(root, 'src', 'routes'), config.mode, config.routeRules).catch(() => [])
  const lines = errors.filter(({ missing }) => missing !== 'nothing').map(({ path, error }) => {
    const own = stripLocale(path, config)
    const file = files.find(({ pattern }) => pattern === own || matchPattern(pattern, own))
    const where = file ? `${path} (src/routes/${file.filePath})` : path

    return `\n  ${where}: ${error instanceof Error ? error.message : String(error)}`
  })

  return lines.join('')
}

export function listOf(paths: readonly string[]): string {
  const more = paths.length > 10 ? ` and ${paths.length - 10} more` : ''

  return paths.slice(0, 10).join(', ') + more
}

/** Beside the build caches, never in the output folder, which gets deployed. */
const SSG_ERROR_REPORT = 'node_modules/.cache/pyreon-zero/ssg-errors.json'

/**
 * Write the error report; without errors, remove the report of an earlier
 * build. Returns its path relative to the project, or nothing when none was
 * written. A folder that cannot be written costs the report and not the build:
 * the errors are printed as well.
 */
export async function writeErrorReport(root: string, errors: readonly SsgError[]): Promise<string | undefined> {
  const file = join(root, SSG_ERROR_REPORT)
  try {
    if (errors.length === 0) {
      await rm(file, { force: true })

      return undefined
    }
    await mkdir(dirname(file), { recursive: true })
    await writeFileAtomic(file, renderErrorArtifact(errors))

    return SSG_ERROR_REPORT
  } catch (error) {
    // oxlint-disable-next-line no-console
    console.warn(`[zero:ssg] The error report was not updated: ${error instanceof Error ? error.message : String(error)}`)

    return undefined
  }
}

/**
 * The report's JSON: `{ errors: [{ path, message, name, stack }] }`, indented,
 * because people read it too. A thrown value that is no `Error` becomes its
 * string.
 */
export function renderErrorArtifact(entries: readonly { path: string; error: unknown }[]): string {
  const errors = entries.map(({ path, error }) => ({
    path,
    message: error instanceof Error ? error.message : String(error),
    name: error instanceof Error ? error.name : 'Error',
    stack: error instanceof Error ? error.stack : undefined,
  }))

  return `${JSON.stringify({ errors }, null, 2)}\n`
}
