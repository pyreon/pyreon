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
 * 3. the nearest `404.html` above the path, with status 404, or an empty 404 when there is none.
 *
 * The build is read for each request, so a preview that is already open shows the next build too.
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

function isRedirect(entry: unknown): entry is RecordedRedirect {
  const { source, destination, statusCode } = (entry ?? {}) as Partial<RecordedRedirect>

  return typeof source === 'string' && typeof destination === 'string' && [301, 302, 303, 307, 308].includes(statusCode!)
}

/** The app may ship a file of this name with another content: whatever is no redirect is skipped. */
function readRedirects(text: string, file: string): Map<string, RecordedRedirect> {
  let entries: unknown
  try {
    entries = JSON.parse(text)?.redirects
  } catch {
    // Not JSON: no entries.
  }
  const valid = Array.isArray(entries) ? entries.filter(isRedirect) : []
  if (!Array.isArray(entries) || valid.length < entries.length) {
    const skipped = Array.isArray(entries) ? `${entries.length - valid.length} of ${entries.length} entries` : 'the whole file'
    console.warn(
      `[Pyreon] The preview skips ${skipped} in ${file}. ` +
        'It follows redirects as the build writes them: { "redirects": [{ "source": "/old", "destination": "/new", "statusCode": 308 }] }.',
    )
  }

  return new Map(valid.map((redirect) => [withoutSlash(redirect.source), redirect]))
}

/** Reads the file for each request, and again only what changed: one warning for one content. */
function recordedRedirects(distDir: string): () => Promise<Map<string, RecordedRedirect>> {
  const file = join(distDir, '_redirects.json')
  let known = { text: '', redirects: new Map<string, RecordedRedirect>() }

  return async () => {
    const text = await readFile(file, 'utf8').catch(() => '')
    if (text !== known.text) known = { text, redirects: text === '' ? new Map() : readRedirects(text, file) }

    return known.redirects
  }
}

/** A header holds ASCII only: `/café` goes out as `/caf%C3%A9`, and what is encoded already stays as it is. */
const asHeader = (address: string): string => address.replace(/[^\x21-\x7e]+/g, encodeURIComponent)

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
  const redirects = recordedRedirects(distDir)

  return async (req: IncomingMessage, res: ServerResponse, next: (error?: unknown) => void): Promise<void> => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next()

    try {
      const files = await clientFiles(distDir, realpath)
      const send = async (status: number, page: string): Promise<void> => {
        const html = await readFile(page)
        res.writeHead(status, { ...headers, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' })
        res.end(req.method === 'HEAD' ? undefined : html)
      }

      // Vite has removed `base` from the address already.
      const path = staticPath((req.url ?? '/').split(/[?#]/, 1)[0]!, '')
      const page = path === null ? null : await pageOf(files, path)
      if (page !== null) return await send(200, page)

      const redirect = path === null ? undefined : (await redirects()).get(withoutSlash(path))
      if (redirect) {
        res.writeHead(redirect.statusCode, { ...headers, location: asHeader(redirect.destination) }).end()
        return
      }

      const notFound = await notFoundPageOf(files, path)
      if (notFound !== null) return await send(404, notFound)

      // Not next(): Vite would then look for the path by itself, and find a page in a hidden folder.
      res.writeHead(404, headers).end()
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
      // An app that sets `appType` itself, in its config or by a plugin, gets what Vite does for that type.
      config: ({ appType }) => (appType === undefined ? { appType: 'mpa' } : null),

      configurePreviewServer: {
        // The last one: it answers whatever is left, so a plugin of the app has to be asked before.
        order: 'post',
        handler(server) {
          const { appType, root, preview, environments } = server.config
          if (appType !== 'mpa') return
          const distDir = resolve(root, environments['client']!.build.outDir)

          // Returned, so it runs behind the proxy, `base` and the files that Vite serves.
          return () => {
            server.middlewares.use(staticHostMiddleware(distDir, preview.headers))
          }
        },
      },
    },
    { devOnly: 'it stands in for the static host that serves the build' },
  )
}
