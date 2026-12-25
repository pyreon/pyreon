/**
 * Build-time precompression for the self-hosted runners (node, bun), on unless
 * `zero({ compression: false })` or the adapter's `precompress: false` — and
 * the runtime snippet those runners use to serve the result.
 *
 * ## Why this exists (#4992)
 *
 * The node and bun runners serve the client build straight from disk, before
 * the SSR handler and its middleware run. So the largest responses of a page
 * load — the JS bundles — went out uncompressed whatever middleware the app
 * configured, and nothing in front of these runners compresses (unlike
 * Vercel, Netlify, Cloudflare and Deno, whose platforms do). Compressing per
 * request would spend CPU on bytes that never change; the build writes
 * `<file>.br` (brotli, maximum quality) and `<file>.gz` (gzip -9) next to
 * every compressible file instead, and the runner serves the best sibling the
 * client accepts.
 */

import type { Dirent } from 'node:fs'
import type { CompressionConfig } from '../compression-middleware'

/**
 * Extensions worth compressing (text formats + wasm). Images, fonts and media
 * are already compressed; source maps are left out (only devtools fetch them,
 * and they are the biggest text files of a build).
 */
export const PRECOMPRESS_EXTENSIONS: readonly string[] = Object.freeze([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.json',
  '.webmanifest',
  '.txt',
  '.xml',
  '.svg',
  '.wasm',
])

/** Files under this size are left alone: the coding overhead eats the gain. */
const MIN_BYTES = 1024

export interface PrecompressOptions {
  br: boolean
  gzip: boolean
  minBytes: number
}

/**
 * What a runner precompresses, or `null` for nothing: the adapter's own
 * `precompress` decides, else `zero({ compression })` does.
 */
export function precompressOptions(
  own: boolean | undefined,
  compression: false | CompressionConfig | undefined,
): PrecompressOptions | null {
  if (!(own ?? compression !== false)) return null
  const { encodings, threshold } = compression || {}
  const br = encodings?.includes('br') ?? true
  const gzip = encodings?.includes('gzip') ?? true

  return br || gzip ? { br, gzip, minBytes: threshold ?? MIN_BYTES } : null
}

/**
 * Write `.br` and `.gz` siblings for every compressible file under `dir`
 * (hidden entries skipped, existing `.br`/`.gz` files never recompressed). A
 * sibling is kept only when it is smaller than the original.
 *
 * @returns how many files got at least one sibling
 */
export async function precompressStaticFiles(
  dir: string,
  options: PrecompressOptions = { br: true, gzip: true, minBytes: MIN_BYTES },
): Promise<number> {
  const { readdir, readFile, writeFile, unlink } = await import('node:fs/promises')
  const { join, extname } = await import('node:path')
  const zlib = await import('node:zlib')
  const { promisify } = await import('node:util')
  const brotli = promisify(zlib.brotliCompress)
  const gzip = promisify(zlib.gzip)

  const files: string[] = []
  const walk = async (abs: string): Promise<void> => {
    let entries: Dirent[]
    try {
      entries = await readdir(abs, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const child = join(abs, entry.name)
      if (entry.isDirectory()) await walk(child)
      else if (entry.isFile() && PRECOMPRESS_EXTENSIONS.includes(extname(entry.name).toLowerCase())) {
        files.push(child)
      }
    }
  }
  await walk(dir)

  let count = 0
  const compressOne = async (file: string): Promise<void> => {
    const data = await readFile(file)
    if (data.byteLength < options.minBytes) return
    const [br, gz] = await Promise.all([
      options.br
        ? brotli(data, {
            params: {
              [zlib.constants.BROTLI_PARAM_QUALITY]: zlib.constants.BROTLI_MAX_QUALITY,
              [zlib.constants.BROTLI_PARAM_SIZE_HINT]: data.byteLength,
            },
          })
        : null,
      options.gzip ? gzip(data, { level: 9 }) : null,
    ])
    let wrote = false
    for (const [suffix, out] of [
      ['.br', br],
      ['.gz', gz],
    ] as const) {
      if (out !== null && out.byteLength < data.byteLength) {
        await writeFile(file + suffix, out)
        wrote = true
      } else {
        // A stale sibling from an earlier build must not outlive its source.
        await unlink(file + suffix).catch(() => {})
      }
    }
    if (wrote) count++
  }
  // Bounded concurrency: zlib runs on the libuv pool (4 threads by default).
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(4, files.length) }, async () => {
      while (next < files.length) {
        const file = files[next++] as string
        await compressOne(file)
      }
    }),
  )

  return count
}

/**
 * Runtime emitted into the node and bun runners. Plain JS, no imports.
 *
 * `__pyreonStaticCodings(acceptEncoding, pathname)` → the precompressed
 * siblings to try, best first (`[["br", ".br"], ["gzip", ".gz"]]` filtered by
 * the client's `Accept-Encoding`), or `null` when the file type is never
 * precompressed (no `Vary` needed). Same negotiation rules as
 * `negotiateEncoding` in `compression-engine.ts` (q-values, `*`, `x-gzip`,
 * case-insensitive, malformed q = 0); `tests/adapter-precompress.test.ts`
 * runs both over one corpus.
 */
export const STATIC_CODINGS_RUNTIME = `
const __PYREON_PRECOMPRESSED = new Set(${JSON.stringify(PRECOMPRESS_EXTENSIONS)})
function __pyreonStaticCodings(acceptEncoding, pathname) {
  const dot = pathname.lastIndexOf(".")
  if (dot === -1 || pathname.lastIndexOf("/") > dot) return null
  if (!__PYREON_PRECOMPRESSED.has(pathname.slice(dot).toLowerCase())) return null
  if (acceptEncoding === undefined || acceptEncoding === null) return []
  const q = new Map()
  for (const part of String(acceptEncoding).split(",")) {
    const segments = part.split(";")
    let name = segments[0].trim().toLowerCase()
    if (name === "") continue
    if (name === "x-gzip") name = "gzip"
    let value = 1
    for (let i = 1; i < segments.length; i++) {
      const eq = segments[i].indexOf("=")
      if (eq === -1 || segments[i].slice(0, eq).trim().toLowerCase() !== "q") continue
      const raw = segments[i].slice(eq + 1).trim()
      value = /^(?:0(?:\\.\\d{0,3})?|1(?:\\.0{0,3})?)$/.test(raw) ? Number(raw) : 0
    }
    q.set(name, Math.max(q.get(name) ?? 0, value))
  }
  const star = q.get("*")
  const out = []
  for (const [coding, suffix] of [["br", ".br"], ["gzip", ".gz"]]) {
    const v = q.get(coding) ?? star ?? 0
    if (v > 0) out.push([coding, suffix, v])
  }
  // Highest q first; a tie keeps br before gzip.
  out.sort((a, b) => b[2] - a[2])
  return out.map(([coding, suffix]) => [coding, suffix])
}
`

/**
 * The node runner's static-file reader, for a file `clientFiles` returned (the
 * runner has `clientFiles` in scope, see `static-path.ts`). With `precompress` off
 * it is a plain `readFile`: no sibling lookups, no `Vary`, so a static
 * response is exactly what the runner served before precompression existed.
 */
export function nodeStaticReadRuntime(precompress: boolean): string {
  if (!precompress) {
    return `
async function readStatic(filePath) {
  return { data: await readFile(filePath), headers: {} }
}
`
  }

  return `
// Precompressed siblings (\`.br\` / \`.gz\`, written at build time): the
// best one the client accepts, else the file itself.
${STATIC_CODINGS_RUNTIME}
async function readStatic(filePath, acceptEncoding) {
  const codings = __pyreonStaticCodings(acceptEncoding, filePath)
  if (codings) {
    for (const [coding, suffix] of codings) {
      const sibling = await clientFiles.beside(filePath, suffix)
      if (sibling === null) continue
      try {
        return { data: await readFile(sibling), headers: { "content-encoding": coding, vary: "Accept-Encoding" } }
      } catch {}
    }
  }
  return { data: await readFile(filePath), headers: codings ? { vary: "Accept-Encoding" } : {} }
}
`
}

/**
 * The bun runner's static `Response` builder; same contract as
 * `nodeStaticReadRuntime`.
 */
export function bunStaticResponseRuntime(precompress: boolean): string {
  if (!precompress) {
    return `
function staticResponse(path, _acceptEncoding, headers) {
  return new Response(Bun.file(path), { headers })
}
`
  }

  return `
// Precompressed siblings (\`.br\` / \`.gz\`, written at build time): the
// best one the client accepts, typed as the original file, else the file.
${STATIC_CODINGS_RUNTIME}
async function staticResponse(path, acceptEncoding, headers) {
  const file = Bun.file(path)
  const codings = __pyreonStaticCodings(acceptEncoding, path)
  if (codings) {
    for (const [coding, suffix] of codings) {
      const real = await clientFiles.beside(path, suffix)
      if (real === null) continue
      const sibling = Bun.file(real)
      if (await sibling.exists()) {
        return new Response(sibling, {
          headers: { "content-type": file.type, ...headers, "content-encoding": coding, vary: "Accept-Encoding" },
        })
      }
    }
  }
  return new Response(file, { headers: codings ? { ...headers, vary: "Accept-Encoding" } : headers })
}
`
}
