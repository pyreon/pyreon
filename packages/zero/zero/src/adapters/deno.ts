import type { Adapter, AdapterBuildOptions, AdapterRevalidateResult } from '../types'
import { DENO_ADAPTER_OUTPUT, ADAPTER_RESERVED_OUTPUTS } from './contract'
import { EDGE_INIT_FILE, renderEdgeInit, SENDABLE_RESPONSE_RUNTIME } from './edge-wrapper'
import { stageClientThenServer } from './stage'
import { STATIC_MIME_TYPES } from './mime'
import { REQUEST_RUNTIME } from './request-runtime'
import { STATIC_PATH_RUNTIME, staticBasePrefix } from './static-path'
import { validateBuildInputs } from './validate'

/**
 * Deno adapter — a standalone `Deno.serve()` runner over the EDGE server
 * bundle (web-worker target, every dependency bundled, no `node:*` import),
 * for Deno Deploy or any `deno run` host.
 *
 * Produces, under `outDir`:
 * - `main.js` — the runner: static files from `client/` first (immutable
 *   cache for `<assetsDir>/*`), everything else through the SSR handler.
 * - `client/` — the client assets.
 * - `server-edge/` — the edge server bundle (+ `_pyreon-edge-init.js`).
 *
 * `export const schedule` API routes register with `Deno.cron` (native on
 * Deno Deploy; locally it needs `--unstable-cron`, and the runner says so
 * rather than skipping silently).
 *
 * Run with:
 * `deno run --allow-net --allow-env --allow-read=dist/client dist/main.js`
 *
 * `dist/client` is the one folder the runner reads. Add a folder to
 * `--allow-read` only when your own server code reads files from it.
 *
 * @example
 * ```ts
 * // vite.config.ts
 * import zero, { denoAdapter } from "@pyreon/zero/server"
 *
 * export default {
 *   plugins: [pyreon(), zero({ mode: "ssr", adapter: denoAdapter() })],
 * }
 * ```
 */
export function denoAdapter(): Adapter {
  return {
    name: 'deno',
    reservedOutputs: ADAPTER_RESERVED_OUTPUTS.deno,
    capabilities: { edgeOnly: true, edgeRoutes: true, schedules: true },
    async build(options: AdapterBuildOptions) {
      if (options.kind === 'ssg') {
        // SSG output is complete static HTML — serve it with any static host
        // (`deno run -A jsr:@std/http/file-server dist`).
        return
      }
      await validateBuildInputs(options)
      if (options.edgeServerEntry === undefined) {
        throw new Error('[Pyreon] denoAdapter: the edge server bundle was not built — denoAdapter needs the SSR plugin (mode "ssr" | "isr").')
      }
      const { writeFile, readFile } = await import('node:fs/promises')
      const { join } = await import('node:path')
      const outDir = options.outDir

      await stageClientThenServer(
        { clientOutDir: options.clientOutDir, serverEntry: options.edgeServerEntry },
        {
          clientDest: join(outDir, DENO_ADAPTER_OUTPUT.clientDir),
          serverDest: join(outDir, DENO_ADAPTER_OUTPUT.serverDir),
          preserve: [DENO_ADAPTER_OUTPUT.runnerEntry, 'server'],
        },
      )

      const serverDir = join(outDir, DENO_ADAPTER_OUTPUT.serverDir)
      const template = await readFile(join(serverDir, 'template.html'), 'utf-8').catch(() => '')
      await writeFile(join(serverDir, EDGE_INIT_FILE), renderEdgeInit(template, 'deno'))

      const assetPrefix = `/${options.assetsDir ?? 'assets'}/`
      const basePrefix = staticBasePrefix(options.config.base)
      const port = options.config.port ?? 8000
      const jobs = options.deploy?.schedules ?? []
      const runner = `
import "./${DENO_ADAPTER_OUTPUT.serverDir}/${EDGE_INIT_FILE}"
import handler from "./${DENO_ADAPTER_OUTPUT.serverDir}/entry-server.js"
import { join, sep } from "node:path"
import { fileURLToPath } from "node:url"

const MIME_TYPES = ${JSON.stringify(STATIC_MIME_TYPES)}

${REQUEST_RUNTIME}
${STATIC_PATH_RUNTIME}
const clientFiles = await __pyreonClientFiles(
  fileURLToPath(new URL("./${DENO_ADAPTER_OUTPUT.clientDir}", import.meta.url)),
  Deno.realPath,
)

// \`base\` (e.g. "/app"), removed before any static lookup. Routing gets the
// full URL — the SSR handler strips base itself.
const BASE = ${JSON.stringify(basePrefix)}

// The static answer for a request path, or \`undefined\` when the SSR handler
// owns it.
async function serveStatic(pathname) {
  let path
  try {
    path = __pyreonStaticPath(pathname, BASE)
  } catch {
    return new Response("Bad Request", { status: 400 })
  }
  if (path === null) return undefined
  const dot = path.lastIndexOf(".")
  if (dot <= path.lastIndexOf("/")) return undefined
  const file = await clientFiles.file(path)
  if (file === null) return undefined
  let body
  try {
    body = await Deno.readFile(file)
  } catch {
    return undefined
  }
  const ext = path.slice(dot)
  return new Response(body, {
    headers: {
      "content-type": MIME_TYPES[ext] ?? "application/octet-stream",
      // Immutable ONLY for content-hashed assets; HTML always revalidates.
      "cache-control": path.startsWith(${JSON.stringify(assetPrefix)})
        ? "public, max-age=31536000, immutable"
        : ext === ".html"
          ? "public, max-age=0, must-revalidate"
          : "public, max-age=3600",
    },
  })
}

const PORT = Number(Deno.env.get("PORT") || ${port})

// \`ORIGIN\` (e.g. "https://example.com") fixes the request URL's origin:
// without it Deno builds the URL from the client's \`Host\` header, and SSR
// code that resolves against the request origin (a relative fetch,
// \`new URL(p, ctx.url)\`) follows the client to any host it names.
const FIXED_ORIGIN = __pyreonFixedOrigin(Deno.env.get("ORIGIN"))

// One failing request answers 500 and is logged, whatever failed.
Deno.serve({ port: PORT }, (request) => respond(request).catch((err) => {
  console.error("[Pyreon SSR] request failed:", err)
  return new Response("Internal Server Error", { status: 500 })
}))

async function respond(request) {
  if (__pyreonUnsupportedMethod(request.method)) {
    return new Response("Not Implemented", { status: 501 })
  }
  let url
  try {
    url = new URL(request.url)
  } catch {
    return new Response("Bad Request", { status: 400 })
  }
  if (FIXED_ORIGIN !== null) {
    const fixed = __pyreonRequestUrl(url.pathname + url.search, FIXED_ORIGIN)
    if (fixed === null) return new Response("Bad Request", { status: 400 })
    if (fixed.href !== url.href) {
      request = new Request(fixed.href, request)
      url = fixed
    }
  }
  if (request.method === "GET" || request.method === "HEAD") {
    const hit = await serveStatic(url.pathname)
    if (hit) return hit
  }
  return __pyreonSendable(await handler(request))
}

${SENDABLE_RESPONSE_RUNTIME}${
  jobs.length === 0
    ? ''
    : `
// \`export const schedule\` API routes → Deno.cron (UTC). Each job calls the
// SSR handler in-process with a GET for its path.
const JOBS = ${JSON.stringify(jobs.map((j) => ({ path: j.path, schedule: j.schedule })))}
if (typeof Deno.cron !== "function") {
  console.error("[Pyreon] Deno.cron is unavailable — scheduled routes will NOT run. Deno Deploy provides it; locally run with --unstable-cron.")
} else {
  for (const job of JOBS) {
    Deno.cron("pyreon " + job.path, job.schedule, async () => {
      const res = await handler(new Request(new URL(job.path, "http://localhost:" + PORT)))
      if (!res.ok) console.error("[Pyreon] scheduled " + job.path + " answered", res.status)
    })
  }
}
`
}`.trimStart()

      await writeFile(join(outDir, DENO_ADAPTER_OUTPUT.runnerEntry), runner)
    },
    async revalidate(_path: string): Promise<AdapterRevalidateResult> {
      if (process.env.NODE_ENV !== 'production') {
        console.warn(
          '[Pyreon] denoAdapter.revalidate() is a no-op — Deno has no platform-driven ISR. Use mode: "isr" for runtime LRU caching.',
        )
      }
      return { regenerated: false }
    },
  }
}
