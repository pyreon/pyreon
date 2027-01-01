import type { Adapter, AdapterBuildOptions, AdapterRevalidateResult } from '../types'
import { BUN_ADAPTER_OUTPUT, ADAPTER_RESERVED_OUTPUTS } from './contract'
import { SCHEDULER_RUNTIME, serializeJobs } from './cron'
import { cacheControlRuntime } from './mime'
import { pageFileRuntime } from './page-files'
import { REQUEST_RUNTIME } from './request-runtime'
import { writeSecurityHeadersFile } from './host-headers'
import { bunStaticResponseRuntime, precompressOptions, precompressStaticFiles } from './precompress'
import { SECURED_ANSWERS_RUNTIME, securityRuntime } from './security-runtime'
import { stageClientThenServer, stagePrerenderedPaths } from './stage'
import { STATIC_PATH_RUNTIME, staticBasePrefix } from './static-path'
import { REPORT_UNHEARD_ERRORS, UNHEARD_ERRORS_RUNTIME } from './unheard-errors'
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
   * Write `.br` / `.gz` siblings of compressible client files at build time and
   * serve the best one the client accepts (Bun does not compress responses).
   * Cost, header effects and default as `NodeAdapterOptions.precompress`.
   */
  precompress?: boolean
}

export function bunAdapter(adapterOptions: BunAdapterOptions = {}): Adapter {
  return {
    name: 'bun',
    reservedOutputs: ADAPTER_RESERVED_OUTPUTS.bun,
    capabilities: { schedules: adapterOptions.scheduler === true, conditions: ['bun', 'node'] },
    async build(options: AdapterBuildOptions) {
      if (options.kind === 'ssg') {
        // No runner for a prerendered dist; the host that serves it may read `_headers`.
        await writeSecurityHeadersFile({ dir: options.outDir, config: options.config, assetsDir: options.assetsDir, dialect: 'portable' })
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
      await stagePrerenderedPaths(outDir, join(outDir, BUN_ADAPTER_OUTPUT.serverDir))
      const precompress = precompressOptions(adapterOptions.precompress, options.config.compression)
      if (precompress !== null) await precompressStaticFiles(join(outDir, BUN_ADAPTER_OUTPUT.clientDir), precompress)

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
// listed in \`${BUN_ADAPTER_OUTPUT.serverDir}/_pyreon-ssg-paths.json\`; serve their file straight from
// disk. Missing manifest/file → fall through to SSR (graceful). Loaded once
// at boot (immutable per deploy).
let prerenderedPaths = new Set()
try {
  const manifestFile = Bun.file(join(__dirname, "${BUN_ADAPTER_OUTPUT.serverDir}", "_pyreon-ssg-paths.json"))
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
${pageFileRuntime(options.config.ssg?.format)}
${STATIC_PATH_RUNTIME}
const clientFiles = await __pyreonClientFiles(join(__dirname, "${BUN_ADAPTER_OUTPUT.clientDir}"), realpath)
${bunStaticResponseRuntime(precompress !== null)}
${securityRuntime(options.config)}${SECURED_ANSWERS_RUNTIME}${cacheControlRuntime(assetPrefix)}
// \`base\` (e.g. "/app"), removed before any static lookup; a path outside it
// is never a static file. Routing gets the full URL (the handler strips base).
const BASE = ${JSON.stringify(basePrefix)}

// The static answer for a request path, or \`null\` when the SSR handler owns
// it. Serves any existing public file, with or without an extension. The root
// "/" deliberately has NO index.html mapping and names a folder, so it falls
// through to the SSR handler — that's the fix for "/" shipping the unfilled
// <!--pyreon-app--> shell. So does every path that names no file. (An explicit
// "/index.html" request serves the template shell — a harmless non-canonical
// edge the client still hydrates.)
async function serveStatic(pathname, acceptEncoding) {
  const path = __pyreonStaticPath(pathname, BASE)
  if (path === null) return null
  // \`exists()\` is false for a directory. A lookup that fails found no file.
  const find = async (name) => {
    const file = await clientFiles.file(name)
    return file !== null && (await Bun.file(file).exists().catch(() => false)) ? file : null
  }
  // Hybrid static-first: prerendered route → serve its file.
  const pageFile = __pyreonPageFile(prerenderedPaths, path, pathname)
  if (pageFile !== null) {
    const page = await find(pageFile)
    if (page !== null) {
      return staticResponse(page, acceptEncoding, {
        "content-type": "text/html",
        "cache-control": __pyreonCacheControl(pageFile),
      })
    }
  }
  const file = await find(path)
  if (file === null) return null
  return staticResponse(file, acceptEncoding, { "cache-control": __pyreonCacheControl(path) })
}

// \`ORIGIN\` (e.g. "https://example.com") fixes the request URL's origin:
// without it Bun builds the URL from the client's \`Host\` header, and SSR
// code that resolves against the request origin (a relative fetch,
// \`new URL(p, ctx.url)\`) follows the client to any host it names.
const FIXED_ORIGIN = __pyreonFixedOrigin(process.env.ORIGIN)
${UNHEARD_ERRORS_RUNTIME}
const httpServer = Bun.serve({
  port: PORT,
  // Bun defaults to \`development: true\` unless NODE_ENV says otherwise, and
  // its dev error page returns the error message and absolute server paths
  // to the client. A production runner is never a development server.
  development: false,
  // One failing request answers 500 and is logged, whatever failed. The answers
  // built here carry the security headers, that one included.
  fetch: __pyreonSecured((req, server) => respond(req, server).catch((err) => {
    __pyreonLogFailure("[Pyreon] Request failed:", req.method, JSON.stringify(req.url), err)
    return new Response("Internal Server Error", { status: 500 })
  }), FIXED_ORIGIN),
})
${REPORT_UNHEARD_ERRORS}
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

  // Try static files first. Bun sends no body for HEAD.
  if (req.method === "GET" || req.method === "HEAD") {
    const hit = await serveStatic(url.pathname, req.headers.get("accept-encoding"))
    if (hit !== null) return hit
  }

  // Fall through to SSR handler. The client's socket address rides on the
  // Request (read with remoteAddress(req) from @pyreon/server) for rate
  // limiting and logging — never a header, which a client could forge.
  req[Symbol.for("pyreon.remoteAddress")] = remoteAddress
  return __pyreonFromApp(await handler(req))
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
          '[Pyreon] bunAdapter.revalidate() is a no-op — a self-hosted Bun server has no host to ask. Export the server from src/entry-server.ts and call its `revalidateNow(path)`, from an API route with `revalidateHandler`.',
        )
      }

      return { accepted: false }
    },
  }
}
