import type { Adapter, AdapterBuildOptions, AdapterRevalidateResult } from '../types'
import { BUN_ADAPTER_OUTPUT, ADAPTER_RESERVED_OUTPUTS } from './contract'
import { SCHEDULER_RUNTIME, serializeJobs } from './cron'
import { REQUEST_RUNTIME } from './request-runtime'
import { bunStaticResponseRuntime, precompressStaticFiles } from './precompress'
import { stageClientThenServer } from './stage'
import { STATIC_PATH_RUNTIME, staticBasePrefix } from './static-path'
import { validateBuildInputs } from './validate'

/**
 * Bun adapter — generates a standalone Bun.serve() entry.
 *
 * **SSG mode (PR J)**: no-op. Bun adapter exists for serving the SSR
 * runtime; SSG output is already complete static HTML — serve it with
 * any static-file server (`bun preview` / `bunx serve` / nginx / Caddy).
 * Use `staticAdapter()` if you want explicit SSG semantics.
 */
export interface BunAdapterOptions {
  /**
   * Run `export const schedule` API routes on an in-process cron inside the
   * emitted runner (UTC, minute resolution). Opt-in: a self-hosted server
   * scaled to N instances would run every job N times, so enabling it is a
   * statement that exactly one instance runs the schedule. Without it, a
   * `schedule` export fails the build rather than being silently ignored.
   */
  scheduler?: boolean
  /**
   * Opt-in: write `.br` / `.gz` siblings of compressible client files at
   * build time and serve the best one the client accepts (Bun does not
   * compress responses). Cost and header effects as
   * `NodeAdapterOptions.precompress`. Default: `false`.
   */
  precompress?: boolean
}

export function bunAdapter(adapterOptions: BunAdapterOptions = {}): Adapter {
  return {
    name: 'bun',
    reservedOutputs: ADAPTER_RESERVED_OUTPUTS.bun,
    capabilities: { schedules: adapterOptions.scheduler === true },
    async build(options: AdapterBuildOptions) {
      if (options.kind === 'ssg') {
        // Bun runner has nothing to add for prerendered SSG dist.
        return
      }
      await validateBuildInputs(options)
      const { writeFile, mkdir } = await import('node:fs/promises')
      const { join } = await import('node:path')

      const outDir = options.outDir
      await mkdir(outDir, { recursive: true })

      // Stage client → outDir/client and server → outDir/server. See node.ts /
      // stage.ts for why a plain cp is a copy-into-self here (clientOutDir ===
      // outDir, server already at outDir/server).
      await stageClientThenServer(options, {
        clientDest: join(outDir, BUN_ADAPTER_OUTPUT.clientDir),
        serverDest: join(outDir, BUN_ADAPTER_OUTPUT.serverDir),
        preserve: [BUN_ADAPTER_OUTPUT.runnerEntry],
      })
      if (adapterOptions.precompress === true) {
        await precompressStaticFiles(join(outDir, BUN_ADAPTER_OUTPUT.clientDir))
      }

      const port = options.config.port ?? 3000
      // Opt-in in-process cron for `export const schedule` API routes: each
      // job calls the SSR handler IN-PROCESS with a GET for its path.
      const jobs = adapterOptions.scheduler ? (options.deploy?.schedules ?? []) : []
      const schedulerBlock = jobs.length === 0
        ? ''
        : `\n${SCHEDULER_RUNTIME}\n__pyreonStartScheduler(${serializeJobs(jobs)}, (path) => handler(new Request(new URL(path, \`http://localhost:\${PORT}\`))))\n`
      // The hashed-asset URL prefix (`/<assetsDir>/`, default `/assets/`) baked
      // into the emitted handler so a custom `build.assetsDir` still gets
      // immutable cache. Static lookups use the BASE-STRIPPED path (Vite emits
      // `<base>assets/…`; the client dir holds `assets/…`), same as node.
      const assetPrefix = `/${options.assetsDir ?? 'assets'}/`
      const basePrefix = staticBasePrefix(options.config.base)
      const serverEntry = `
import { realpath } from "node:fs/promises"
import { join, sep } from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = fileURLToPath(new URL(".", import.meta.url))
const handler = (await import("./${BUN_ADAPTER_OUTPUT.serverDir}/entry-server.js")).default

// Phase 2 — hybrid static-first. Prerendered \`renderMode = 'ssg'\` routes are
// listed in \`_pyreon-ssg-paths.json\`; serve their index.html straight from
// disk. Missing manifest/file → fall through to SSR (graceful). Loaded once
// at boot (immutable per deploy).
let prerenderedPaths = new Set()
try {
  const manifestFile = Bun.file(join(__dirname, "_pyreon-ssg-paths.json"))
  if (await manifestFile.exists()) {
    const parsed = await manifestFile.json()
    if (parsed && Array.isArray(parsed.paths)) prerenderedPaths = new Set(parsed.paths)
  }
} catch {}

// Honor \`$PORT\` at runtime (Vercel / Heroku / Cloud Run / CI all set it),
// falling back to the build-time configured port (default 3000). A set-but-
// empty \`PORT\` falls back too; \`PORT=0\` binds an ephemeral port.
const PORT = process.env.PORT ? Number(process.env.PORT) : ${port}

${REQUEST_RUNTIME}
${STATIC_PATH_RUNTIME}
const clientFiles = await __pyreonClientFiles(join(__dirname, "${BUN_ADAPTER_OUTPUT.clientDir}"), realpath)
${bunStaticResponseRuntime(adapterOptions.precompress === true)}
// \`base\` (e.g. "/app"), removed before any static lookup; a path outside it
// is never a static file. Routing gets the full URL (the handler strips base).
const BASE = ${JSON.stringify(basePrefix)}

// The static answer for a request path, or \`null\` when the SSR handler owns
// it. Serves any existing public file (incl. prerendered / public *.html).
// Only "/" falls through to the SSR handler (no index.html mapping) — the fix
// for "/" shipping the unfilled <!--pyreon-app--> shell; a missing file also
// falls through. (Explicit "/index.html" serves the template shell, a harmless
// non-canonical edge the client hydrates.) Throws URIError on a malformed
// escape.
async function serveStatic(pathname, acceptEncoding) {
  const path = __pyreonStaticPath(pathname, BASE)
  if (path === null) return null
  // Hybrid static-first: prerendered route → serve its index.html.
  if (prerenderedPaths.has(path)) {
    const page = await clientFiles.file(path + "/index.html")
    if (page !== null && (await Bun.file(page).exists())) {
      return staticResponse(page, acceptEncoding, {
        "content-type": "text/html",
        "cache-control": "public, max-age=0, must-revalidate",
      })
    }
  }
  if (path === "/") return null
  const file = await clientFiles.file(path)
  // \`exists()\` is false for a directory.
  if (file === null || !(await Bun.file(file).exists())) return null
  // Immutable cache ONLY for content-hashed assets under /assets/ (Vite's
  // hashed output dir — the same scope vercel/netlify use). Keying on the
  // EXTENSION would 1-year-immutable-cache a non-hashed root file like
  // public/sw.js or public/config.js — a deploy-poisoning bug (a stale service
  // worker becomes unevictable). HTML must always revalidate (prerendered
  // pages change on every content edit), and so must a service worker + web
  // manifest: the SW script is the update channel — an hour of HTTP caching
  // delays every PWA update.
  return staticResponse(file, acceptEncoding, {
    "cache-control": path.startsWith(${JSON.stringify(assetPrefix)})
      ? "public, max-age=31536000, immutable"
      : path.endsWith(".html") || /(^|\\/)sw\\.js$|\\.webmanifest$/.test(path)
        ? "public, max-age=0, must-revalidate"
        : "public, max-age=3600",
  })
}

// \`ORIGIN\` (e.g. "https://example.com") fixes the request URL's origin:
// without it Bun builds the URL from the client's \`Host\` header, and SSR
// code that resolves against the request origin (a relative fetch,
// \`new URL(p, ctx.url)\`) follows the client to any host it names.
const FIXED_ORIGIN = __pyreonFixedOrigin(process.env.ORIGIN)
const httpServer = Bun.serve({
  port: PORT,
  // Bun defaults to \`development: true\` unless NODE_ENV says otherwise, and
  // its dev error page returns the error message and absolute server paths
  // to the client. A production runner is never a development server.
  development: false,
  // One failing request answers 500 and is logged, whatever failed.
  fetch: (req, server) => respond(req, server).catch((err) => {
    console.error("[Pyreon] Request failed:", req.method, JSON.stringify(req.url), err)
    return new Response("Internal Server Error", { status: 500 })
  }),
})

async function respond(req, server) {
  if (__pyreonUnsupportedMethod(req.method)) {
    return new Response("Not Implemented", { status: 501 })
  }
  // A \`Host\` header Bun cannot build a URL from (\`a/b\`, \`x?y\`) leaves
  // \`req.url\` relative: answer 400 instead of throwing a 500.
  let url
  try {
    url = new URL(req.url)
  } catch {
    return new Response("Bad Request", { status: 400 })
  }
  // Read before any rebuild: \`requestIP\` only knows the original Request.
  const remoteAddress = server.requestIP(req)?.address
  if (FIXED_ORIGIN !== null) {
    const fixed = __pyreonRequestUrl(url.pathname + url.search, FIXED_ORIGIN)
    if (fixed === null) return new Response("Bad Request", { status: 400 })
    if (fixed.href !== url.href) {
      req = new Request(fixed.href, req)
      url = fixed
    }
  }

  // Try static files first (GET only).
  if (req.method === "GET") {
    let hit
    try {
      hit = await serveStatic(url.pathname, req.headers.get("accept-encoding"))
    } catch (err) {
      if (!(err instanceof URIError)) throw err
      // Malformed %-encoding → reject (don't fall through to SSR with a
      // corrupt URL).
      return new Response("Bad Request", { status: 400 })
    }
    if (hit !== null) return hit
  }

  // Fall through to SSR handler. The client's socket address rides on the
  // Request (read with remoteAddress(req) from @pyreon/server) for rate
  // limiting and logging — never a header, which a client could forge.
  req[Symbol.for("pyreon.remoteAddress")] = remoteAddress
  return await handler(req)
}

// The port actually bound (\`PORT=0\` asks the OS for one), not the requested one.
console.log(\`\\n  ⚡ Zero production server running on http://localhost:\${httpServer.port}\\n\`)
${schedulerBlock}`.trimStart()

      await writeFile(join(outDir, BUN_ADAPTER_OUTPUT.runnerEntry), serverEntry)
    },
    async revalidate(_path: string): Promise<AdapterRevalidateResult> {
      // Self-hosted Bun has no platform-driven ISR — same shape as
      // nodeAdapter. See nodeAdapter.revalidate for full rationale.
      if (process.env.NODE_ENV !== 'production') {
        console.warn(
          '[Pyreon] bunAdapter.revalidate() is a no-op — self-hosted Bun has no platform-driven ISR. Use mode: "isr" for runtime LRU caching, or vercelAdapter / cloudflareAdapter / netlifyAdapter for platform-driven build-time ISR.',
        )
      }

      return { regenerated: false }
    },
  }
}
