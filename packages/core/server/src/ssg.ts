/**
 * Static Site Generation — pre-render routes to HTML files at build time.
 *
 * @example
 * // ssg.ts (run with: bun run ssg.ts)
 * import { createHandler } from "@pyreon/server"
 * import { prerender } from "@pyreon/server"
 * import { App } from "./src/App"
 * import { routes } from "./src/routes"
 *
 * const handler = createHandler({ App, routes })
 *
 * await prerender({
 *   handler,
 *   paths: ["/", "/about", "/blog", "/blog/hello-world"],
 *   outDir: "dist",
 * })
 *
 * @example
 * // Dynamic paths from a CMS or filesystem
 * await prerender({
 *   handler,
 *   paths: async () => {
 *     const posts = await fetchAllPosts()
 *     return ["/", "/about", ...posts.map(p => `/blog/${p.slug}`)]
 *   },
 *   outDir: "dist",
 * })
 */

import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { _openHandlerScope } from '@pyreon/runtime-server/internal'
import { _isRefusedAnswer, _refusedAnswerOf } from './middleware-answer'
import { _renderForStore } from './stored-query'

export interface PrerenderOptions {
  /** SSR handler created by createHandler() */
  handler: (req: Request) => Promise<Response>
  /** Routes to pre-render — array of URL paths or async function that returns them */
  paths: string[] | (() => string[] | Promise<string[]>)
  /** Output directory for the generated HTML files */
  outDir: string
  /** Origin for constructing full URLs (default: "http://localhost") */
  origin?: string
  /**
   * Called after each page is rendered — use for logging or progress tracking.
   * Return false to skip writing this page.
   */
  onPage?: (path: string, html: string) => void | boolean | Promise<void | boolean>
}

export interface PrerenderResult {
  /** Number of pages generated */
  pages: number
  /** Paths that failed to render */
  errors: { path: string; error: unknown }[]
  /** Total elapsed time in milliseconds */
  elapsed: number
}

/**
 * Pre-render a list of routes to static HTML files.
 *
 * For each path:
 *   1. Constructs a Request for the path
 *   2. Calls the SSR handler to render to HTML
 *   3. Writes the HTML to `outDir/<path>/index.html`
 *
 * The root path "/" becomes `outDir/index.html`.
 * Paths like "/about" become `outDir/about/index.html`.
 */
export async function prerender(options: PrerenderOptions): Promise<PrerenderResult> {
  const { handler, outDir, origin = 'http://localhost', onPage } = options

  const start = Date.now()

  // Resolve paths (may be async)
  const paths = typeof options.paths === 'function' ? await options.paths() : options.paths

  let pages = 0
  const errors: PrerenderResult['errors'] = []

  async function renderPage(path: string): Promise<void> {
    const url = new URL(path, origin)
    const req = new Request(url.href)
    _renderForStore(req, url.search)
    // The request's handler scope, opened here so its mark outlives the
    // handler (which joins it, the same `Request`): a page an
    // `<ErrorBoundary>` showed its fallback in is not the page (#5185), so it
    // is never written. The mark is read after the body is read: a streamed
    // page's boundary can fail while it streams.
    const scope = _openHandlerScope(req)
    try {
      const res = await respond(path, req, scope)
      // A middleware returned what is no answer: wrong for every page, so the
      // run stops with its message instead of listing one error per path.
      const refused = _refusedAnswerOf(req)
      if (refused !== undefined) throw refused
      await writePage(path, res, scope)
    } finally {
      scope.release()
    }
  }

  /** The handler's answer for `path`, or a timeout error after 30 s. */
  async function respond(path: string, req: Request, scope: ReturnType<typeof _openHandlerScope>): Promise<Response> {
    // Class I — capture timer id outside Promise.race; clearTimeout
    // on the success path in finally. Without this, every successful
    // prerender leaks a 30s pending timer + reject callback until it
    // fires. Same shape as #734's isr.ts revalidate() fix.
    let timeoutId: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        scope.run(() => handler(req)),
        new Promise<never>((_, reject) => {
          timeoutId = setTimeout(() => reject(new Error(`Prerender timeout for "${path}" (30s)`)), 30_000)
        }),
      ])
    } finally {
      if (timeoutId !== undefined) clearTimeout(timeoutId)
    }
  }

  async function writePage(path: string, res: Response, scope: ReturnType<typeof _openHandlerScope>): Promise<void> {
    if (!res.ok) {
      errors.push({ path, error: new Error(`HTTP ${res.status}`) })
      return
    }

    const html = await res.text()
    if (scope.showedFallback) {
      errors.push({
        path,
        error: new Error(
          `[Pyreon] ${path} was not prerendered: a part of the page is missing. A component threw, so an <ErrorBoundary> rendered its fallback or the stream left the component out (the error was logged above), or a <Suspense> boundary was not ready within suspenseTimeoutMs. Fix the error or raise the timeout, or load the data in the route's loader.`,
        ),
      })

      return
    }

    if (onPage) {
      const result = await onPage(path, html)
      if (result === false) return
    }

    const filePath = resolveOutputPath(outDir, path)

    // Containment check must be separator-terminated. A bare
    // `startsWith(resolve(outDir))` is a string-prefix test, not a
    // path-containment test: with outDir `/app/dist`, a traversed
    // `filePath` resolving to `/app/dist-secret/x` passes
    // `'/app/dist-secret/x'.startsWith('/app/dist')` → true, and the
    // build writes (possibly secret-bearing) HTML to a SIBLING dir
    // outside the intended output root. `path` derives from caller-
    // supplied route params (e.g. CMS slugs via getStaticPaths).
    const resolvedOut = resolve(outDir)
    const resolvedFile = resolve(filePath)
    if (resolvedFile !== resolvedOut && !resolvedFile.startsWith(resolvedOut + sep)) {
      errors.push({ path, error: new Error(`Path traversal detected: "${path}"`) })
      return
    }

    await mkdir(dirname(filePath), { recursive: true })
    await writeFile(filePath, html, 'utf-8')
    pages++
  }

  // Process paths concurrently (batch of 10 to avoid overwhelming)
  const BATCH_SIZE = 10
  for (let i = 0; i < paths.length; i += BATCH_SIZE) {
    const batch = paths.slice(i, i + BATCH_SIZE)
    await Promise.all(
      batch.map(async (path) => {
        try {
          await renderPage(path)
        } catch (error) {
          if (_isRefusedAnswer(error)) throw error
          errors.push({ path, error })
        }
      }),
    )
  }

  return {
    pages,
    errors,
    elapsed: Date.now() - start,
  }
}

function resolveOutputPath(outDir: string, path: string): string {
  if (path === '/') return join(outDir, 'index.html')
  if (path.endsWith('.html')) return join(outDir, path)
  return join(outDir, path, 'index.html')
}
