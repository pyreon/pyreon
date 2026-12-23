/**
 * `vite preview` / `zero preview` of a static build (`mode: 'ssg'`) answers like the static host that will serve it.
 *
 * Vite's preview server takes every app for a single-page app: a path that is no file got the home page with status 200.
 * `/posts` then started with the data of `/`, and a mistyped address looked like a page (#5577).
 *
 * Vite still serves the files that a request names. This plugin answers what is left, in the order of a static host:
 *
 * 1. the page written for the path, with or without a slash at the end;
 * 2. a redirect that the build recorded (`_redirects.json`), as Netlify and Cloudflare Pages do;
 * 3. the nearest `404.html` above the path, with status 404.
 */
import { readFile, realpath } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join, resolve } from 'node:path'
import type { Plugin, PreviewServer } from 'vite'
import { type ClientFiles, staticPathRule } from './adapters/static-path'
import { declareDevParity } from './dev-parity'

interface RecordedRedirect {
  source: string
  destination: string
  statusCode: number
}

/** `/posts` for `/posts/`; the home page is `''`. */
const withoutSlash = (path: string): string => (path.endsWith('/') ? path.slice(0, -1) : path)

async function recordedRedirects(distDir: string): Promise<Map<string, RecordedRedirect>> {
  const text = await readFile(join(distDir, '_redirects.json'), 'utf8').catch(() => null)
  if (text === null) return new Map()
  const { redirects } = JSON.parse(text) as { redirects: RecordedRedirect[] }

  return new Map(redirects.map((redirect) => [withoutSlash(redirect.source), redirect]))
}

/** The page of a path: the file itself, or the `index.html` of its folder. */
async function pageOf(files: ClientFiles, path: string): Promise<string | null> {
  if (path.endsWith('.html')) return files.file(path)

  return files.file(`${withoutSlash(path)}/index.html`)
}

/** `/de/a/b` asks for `/de/a/404.html`, `/de/404.html`, `/404.html`: each locale has its own. */
async function notFoundPageOf(files: ClientFiles, path: string | null): Promise<string | null> {
  const folders = (path ?? '').split('/').slice(1, -1)
  for (let depth = folders.length; depth >= 0; depth--) {
    const page = await files.file(['', ...folders.slice(0, depth), '404.html'].join('/'))
    if (page !== null) return page
  }

  return null
}

export function staticHostMiddleware(distDir: string, headers: PreviewServer['config']['preview']['headers'] = {}) {
  const { staticPath, clientFiles } = staticPathRule()
  const ready = Promise.all([clientFiles(distDir, realpath), recordedRedirects(distDir)])

  return async (req: IncomingMessage, res: ServerResponse, next: (error?: unknown) => void): Promise<void> => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next()

    try {
      const [files, redirects] = await ready
      const send = async (status: number, page: string): Promise<void> => {
        const html = await readFile(page)
        res.writeHead(status, { ...headers, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' })
        res.end(req.method === 'HEAD' ? undefined : html)
      }

      // Vite has removed `base` from the address already.
      const path = staticPath((req.url ?? '/').split(/[?#]/, 1)[0]!, '')
      const page = path === null ? null : await pageOf(files, path)
      if (page !== null) return await send(200, page)

      const redirect = path === null ? undefined : redirects.get(withoutSlash(path))
      if (redirect) {
        res.writeHead(redirect.statusCode, { ...headers, location: redirect.destination }).end()
        return
      }

      const notFound = await notFoundPageOf(files, path)
      if (notFound !== null) return await send(404, notFound)
      next()
    } catch (error) {
      next(error)
    }
  }
}

export function staticPreviewPlugin(): Plugin {
  return declareDevParity(
    {
      name: 'pyreon-zero-static-preview',
      apply: (_config, env) => env.isPreview === true,

      // 'spa' is Vite's default: it sends every unknown path to the home page before a plugin is asked.
      config: () => ({ appType: 'mpa' as const }),

      configurePreviewServer(server) {
        const { root, preview, environments } = server.config
        const distDir = resolve(root, environments['client']!.build.outDir)

        // Returned, so it runs behind the proxy, `base` and the files that Vite serves.
        return () => {
          server.middlewares.use(staticHostMiddleware(distDir, preview.headers))
        }
      },
    },
    { devOnly: 'it stands in for the static host that serves the build' },
  )
}
