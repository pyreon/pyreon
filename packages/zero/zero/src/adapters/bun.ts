import type { Adapter, AdapterBuildOptions, AdapterRevalidateResult } from '../types'
import { BUN_ADAPTER_OUTPUT, ADAPTER_RESERVED_OUTPUTS } from './contract'
import { SCHEDULER_RUNTIME, serializeJobs } from './cron'
import { REQUEST_RUNTIME } from './request-runtime'
import { precompressStaticFiles, STATIC_CODINGS_RUNTIME } from './precompress'
import { stageClientThenServer } from './stage'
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
      let basePrefix = options.config.base && options.config.base !== '/' ? options.config.base : ''
      if (basePrefix && !basePrefix.startsWith('/')) basePrefix = `/${basePrefix}`
      while (basePrefix.endsWith('/')) basePrefix = basePrefix.slice(0, -1)
      const serverEntry = `
import { normalize } from "node:path"

const handler = (await import("./${BUN_ADAPTER_OUTPUT.serverDir}/entry-server.js")).default
const clientDir = new URL("./${BUN_ADAPTER_OUTPUT.clientDir}/", import.meta.url).pathname

// Phase 2 — hybrid static-first. Prerendered \`renderMode = 'ssg'\` routes are
// listed in \`_pyreon-ssg-paths.json\`; serve their index.html straight from
// disk. Missing manifest/file → fall through to SSR (graceful). Loaded once
// at boot (immutable per deploy).
let prerenderedPaths = new Set()
try {
  const manifestFile = Bun.file(new URL("./_pyreon-ssg-paths.json", import.meta.url).pathname)
  if (await manifestFile.exists()) {
    const parsed = await manifestFile.json()
    if (parsed && Array.isArray(parsed.paths)) prerenderedPaths = new Set(parsed.paths)
  }
} catch {}

// Honor \`$PORT\` at runtime (Vercel / Heroku / Cloud Run / CI all set it),
// falling back to the build-time configured port (default 3000). A set-but-
// empty \`PORT\` falls back too; \`PORT=0\` binds an ephemeral port.
const PORT = process.env.PORT ? Number(process.env.PORT) : ${port}

// \`__pyreonIsHiddenPath\`: hidden files (\`/.vite/manifest.json\`, \`/.env\`)
// are never served as static files; only \`/.well-known/\` is public.
${REQUEST_RUNTIME}
// Precompressed siblings (\`.br\` / \`.gz\`, written at build time): the
// best one the client accepts, typed as the original file, else the file.
${STATIC_CODINGS_RUNTIME}
async function staticResponse(path, acceptEncoding, headers) {
  const file = Bun.file(path)
  const codings = __pyreonStaticCodings(acceptEncoding, path)
  if (codings) {
    for (const [coding, suffix] of codings) {
      const sibling = Bun.file(path + suffix)
      if (await sibling.exists()) {
        return new Response(sibling, {
          headers: { "content-type": file.type, ...headers, "content-encoding": coding, vary: "Accept-Encoding" },
        })
      }
    }
  }
  return new Response(file, { headers: codings ? { ...headers, vary: "Accept-Encoding" } : headers })
}
// \`ORIGIN\` (e.g. "https://example.com") fixes the request URL's origin:
// without it Bun builds the URL from the client's \`Host\` header, and SSR
// code that resolves against the request origin (a relative fetch,
// \`new URL(p, ctx.url)\`) follows the client to any host it names.
const FIXED_ORIGIN = __pyreonFixedOrigin(process.env.ORIGIN)
Bun.serve({
  port: PORT,
  // Bun defaults to \`development: true\` unless NODE_ENV says otherwise, and
  // its dev error page returns the error message and absolute server paths
  // to the client. A production runner is never a development server.
  development: false,
  async fetch(req, server) {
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
    //
    // Path safety: decode percent-encoding, normalize \`..\` segments,
    // then assert the resulting path doesn't escape the clientDir
    // prefix. The previous implementation used \`Bun.resolveSync\`,
    // which is MODULE resolution — it throws on any non-existent
    // path, so it crashed every SSR route (URLs without a matching
    // static file) with a 500 before the SSR handler ran.
    // \`node:path.normalize\` is pure-string path arithmetic and
    // doesn't touch the filesystem — safe for arbitrary input.
    // \`base\` removed before any static lookup; a path outside it is never
    // a static file. Routing gets the full URL (the handler strips base).
    const BASE = ${JSON.stringify(basePrefix)}
    const staticPathname = !BASE
      ? url.pathname
      : url.pathname === BASE
        ? "/"
        : url.pathname.startsWith(BASE + "/")
          ? url.pathname.slice(BASE.length)
          : null
    if (req.method === "GET" && staticPathname !== null && !__pyreonIsHiddenPath(staticPathname)) {
      let decoded
      try {
        decoded = decodeURIComponent(staticPathname)
      } catch {
        // Malformed %-encoding → reject (don't fall through to SSR
        // with a corrupt URL).
        return new Response("Bad Request", { status: 400 })
      }
      // Reject null bytes outright — no legitimate use in a URL,
      // and they can confuse downstream filesystem code.
      if (decoded.includes("\\0")) {
        return new Response("Forbidden", { status: 403 })
      }
      // Serve existing static files (incl. prerendered / public *.html). Only
      // "/" falls through to the SSR handler (no index.html mapping) — the fix
      // for "/" shipping the unfilled <!--pyreon-app--> shell; a missing file
      // also falls through. (Explicit "/index.html" serves the template shell,
      // a harmless non-canonical edge the client hydrates.)
      // Hybrid static-first: prerendered route → serve its index.html.
      if (prerenderedPaths.has(decoded)) {
        const pagePath = normalize(
          clientDir + (decoded === "/" ? "index.html" : decoded + "/index.html"),
        )
        if (pagePath.startsWith(clientDir)) {
          if (await Bun.file(pagePath).exists()) {
            return staticResponse(pagePath, req.headers.get("accept-encoding"), {
              "content-type": "text/html",
              "cache-control": "public, max-age=0, must-revalidate",
            })
          }
        }
      }
      if (decoded !== "/") {
        // Prepend clientDir then normalize. If the normalized result
        // no longer starts with clientDir, a \`..\` segment escaped —
        // reject. Using string-startsWith with clientDir (which ends
        // in "/") prevents the "/clientdir-evil/" sibling-prefix
        // bypass.
        const candidate = normalize(clientDir + decoded)
        if (!candidate.startsWith(clientDir)) {
          return new Response("Forbidden", { status: 403 })
        }
        const file = Bun.file(candidate)
        if (await file.exists()) {
          // Immutable cache ONLY for content-hashed assets under /assets/
          // (Vite's hashed output dir — the same scope vercel/netlify use).
          // Keying on the EXTENSION would 1-year-immutable-cache a non-hashed
          // root file like public/sw.js or public/config.js — a deploy-poisoning
          // bug (a stale service worker becomes unevictable). HTML must always
          // revalidate (prerendered pages change on every content edit), and so
          // must a service worker + web manifest: the SW script is the update
          // channel — an hour of HTTP caching delays every PWA update.
          return staticResponse(candidate, req.headers.get("accept-encoding"), {
            "cache-control": decoded.startsWith(${JSON.stringify(assetPrefix)})
              ? "public, max-age=31536000, immutable"
              : decoded.endsWith(".html") || /(^|\\/)sw\\.js$|\\.webmanifest$/.test(decoded)
                ? "public, max-age=0, must-revalidate"
                : "public, max-age=3600",
          })
        }
      }
    }

    // Fall through to SSR handler. The client's socket address rides on the
    // Request (read by @pyreon/server as ctx.locals.remoteAddress) for rate
    // limiting and logging — never a header, which a client could forge.
    req[Symbol.for("pyreon.remoteAddress")] = remoteAddress
    try {
      return await handler(req)
    } catch (err) {
      console.error("[Pyreon] Request failed:", req.method, url.pathname, err)
      return new Response("Internal Server Error", { status: 500 })
    }
  },
})

console.log(\`\\n  ⚡ Zero production server running on http://localhost:\${PORT}\\n\`)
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
