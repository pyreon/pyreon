import type { Adapter, AdapterBuildOptions, AdapterRevalidateResult } from '../types'
import { assetUrlPrefix, writeAssetCacheHeaders } from './cache-headers'
import { CLOUDFLARE_ADAPTER_OUTPUT, EDGE_SERVER_SUBDIR, ADAPTER_RESERVED_OUTPUTS } from './contract'
import { platformCompressionLine } from './edge-wrapper'
import { writeSecurityHeadersFile } from './host-headers'
import { securityRuntime } from './security-runtime'
import { PRERENDERED_PATHS, stageClientThenServer } from './stage'
import { listStaticFiles, requestedPath } from './static-files'
import { validateBuildInputs } from './validate'
import { warnMissingEnv } from './warn-missing-env'

/**
 * Cloudflare Pages adapter — generates output for Cloudflare Pages with Functions.
 *
 * Produces:
 * - Client assets in the output directory root (served as static)
 * - `_worker.js` — Cloudflare Pages Function for SSR
 *
 * **Requires the `nodejs_compat` compatibility flag.** The SSR bundle imports
 * Node builtins (`node:async_hooks` for `runWithRequestContext` — instantiated
 * at module-eval, so without the flag the worker fails to START — and `node:fs`
 * for the template fallback). The create-zero cloudflare scaffold sets it
 * (`wrangler.toml: compatibility_flags = ["nodejs_compat"]`); a hand-rolled
 * deploy MUST set it in the Pages dashboard or wrangler.toml, or pass
 * `--compatibility-flags nodejs_compat` to `wrangler pages dev`.
 *
 * **workerd has no filesystem**, so this adapter inlines the built SSR template
 * (`dist/server/template.html`, with the hashed client entry) into
 * `globalThis.__PYREON_SSR_TEMPLATE__` in `_worker.js` and dynamic-imports the
 * handler — the global is set BEFORE `createServer → readBuiltTemplate` runs.
 * Without this, SSR would render but ship the dev `entry-client.ts` (the
 * `readFileSync` fallback can't reach a sibling on workerd) → no hydration.
 *
 * Note: Cloudflare Pages Functions have a ~1MB module size limit.
 *
 * Deploy with: `npx wrangler pages deploy ./dist` (with `nodejs_compat` set).
 *
 * @example
 * ```ts
 * // vite.config.ts
 * import zero from "@pyreon/zero/server"
 *
 * export default {
 *   plugins: [pyreon(), zero({ adapter: "cloudflare" })],
 * }
 * ```
 */
/** Cloudflare Pages rejects a `_routes.json` with more include and exclude rules. The worker sends what is past it. */
const CLOUDFLARE_ROUTES_RULE_LIMIT = 100

/** The files that a browser or a crawler asks for by itself: first in line for a rule, which saves a call of the worker. */
const ASKED_OFTEN = /^\/(?:favicon\.[^/]+|site\.webmanifest|robots\.txt|sitemap\.xml)$/

/** The pages that the SSG pass wrote for `renderMode: 'ssg'`. No list: there was no such pass, and the worker renders every page. */
async function prerenderedPages(outDir: string): Promise<string[]> {
  const { readFile } = await import('node:fs/promises')
  const { join } = await import('node:path')
  try {
    const { paths } = JSON.parse(await readFile(join(outDir, PRERENDERED_PATHS), 'utf-8')) as { paths?: unknown }

    return Array.isArray(paths) ? paths.filter((path): path is string => typeof path === 'string' && path.startsWith('/')) : []
  } catch {
    return []
  }
}

export function cloudflareAdapter(): Adapter {
  return {
    name: 'cloudflare',
    reservedOutputs: ADAPTER_RESERVED_OUTPUTS.cloudflare,
    // Every route already runs on workerd, so `runtime = 'edge'` needs no
    // second bundle. Pages has no cron triggers (Workers-only) → no schedules.
    capabilities: { edgeRoutes: 'native' },
    async build(options: AdapterBuildOptions) {
      if (options.kind === 'ssg') {
        // PR J — SSG branch. Emit Cloudflare Pages `_routes.json` with
        // `include: []` + `exclude: ['/*']` — i.e. "every URL is a
        // static asset, never invoke a Pages Function". Without this
        // file, Pages defaults to running the worker on every request,
        // which is wasteful for prerendered SSG output (and incurs
        // function-invocation costs on paid plans).
        //
        // Reference: https://developers.cloudflare.com/pages/functions/routing/
        // — `version: 1`, `include` lists URL globs that DO invoke the
        // function, `exclude` lists globs that bypass it. Setting
        // `include: []` makes the function unreachable; the result is
        // a pure-static deploy.
        //
        // Deploy with: `npx wrangler pages deploy ./dist`
        const { writeFile } = await import('node:fs/promises')
        const { join } = await import('node:path')
        const routesConfig = {
          version: 1,
          include: [] as string[],
          exclude: ['/*'],
        }
        await writeFile(
          join(options.outDir, CLOUDFLARE_ADAPTER_OUTPUT.routesFile),
          JSON.stringify(routesConfig, null, 2),
        )
        // Cloudflare Pages reads `_headers` for per-path cache control; without
        // it, hashed `<base><assetsDir>/*` chunks inherit the host's short
        // default (re-fetched needlessly on every release window). Matches the
        // immutable rule vercel.json / netlify.toml already emit.
        await writeAssetCacheHeaders(
          options.outDir,
          assetUrlPrefix(options.config.base, options.assetsDir),
        )
        await writeSecurityHeadersFile({ dir: options.outDir, config: options.config, dialect: 'cloudflare' })
        return
      }
      await validateBuildInputs(options)
      const { writeFile, mkdir, readFile, readdir } = await import('node:fs/promises')
      const { basename, dirname, join } = await import('node:path')

      const outDir = options.outDir
      const assetPrefix = assetUrlPrefix(options.config.base, options.assetsDir)
      await mkdir(outDir, { recursive: true })

      // Cloudflare serves static files from the root, so the client stays where
      // the build left it (clientDest === outDir → the client stage no-ops);
      // the server build is copied into _server/.
      await stageClientThenServer(options, {
        clientDest: outDir,
        serverDest: join(outDir, CLOUDFLARE_ADAPTER_OUTPUT.serverDir),
      })

      // Rolldown emits this eager CommonJS bridge whenever ANY lazy server
      // chunk contains CJS (notably optional `sharp` for route OG images):
      //
      //   createRequire(import.meta.url)
      //
      // In workerd `node:module` exists under `nodejs_compat`, but
      // `import.meta.url` is undefined. The bridge therefore throws while the
      // entry module evaluates, before the worker can handle a single request.
      // Give the staged Cloudflare-only bridge a stable absolute anchor. An
      // actually-used unavailable optional package still rejects inside its
      // existing lazy import/catch with the package's actionable error.
      // Files from `public/` (and plugin output beside it), and prerendered
      // pages. With a `_worker.js`, Pages serves one ONLY when `_routes.json`
      // excludes its path or the worker hands it to `env.ASSETS`: a file would
      // come back as an HTML page, a page would be rendered again, without the
      // files its loader read in the build. Excluded below as far as the
      // 100-rule limit allows; the worker knows ALL of them. Both compare the
      // path as it is in the request.
      const listed = await listStaticFiles(outDir, {
        assetsDir: options.assetsDir,
        skip: [basename(dirname(options.serverEntry)), EDGE_SERVER_SUBDIR],
      })
      const staticFiles = listed.map(requestedPath)
      const pages = (await prerenderedPages(options.outDir)).map(requestedPath)

      const stagedServerDir = join(outDir, CLOUDFLARE_ADAPTER_OUTPUT.serverDir)
      const anchorCreateRequire = async (dir: string): Promise<void> => {
        for (const entry of await readdir(dir, { withFileTypes: true })) {
          const path = join(dir, entry.name)
          if (entry.isDirectory()) {
            await anchorCreateRequire(path)
            continue
          }
          if (!entry.isFile() || !/\.[cm]?js$/.test(entry.name)) continue
          const source = await readFile(path, 'utf-8')
          const anchored = source.replaceAll(
            'createRequire(import.meta.url)',
            'createRequire("file:///pyreon-worker/entry-server.js")',
          )
          if (anchored !== source) await writeFile(path, anchored)
        }
      }
      await anchorCreateRequire(stagedServerDir)

      // Cloudflare runs in workerd, NOT Node — there is no filesystem, so the
      // server bundle's `readBuiltTemplate()` can't `readFileSync` the staged
      // `_server/template.html`. Without the template, SSR renders but ships
      // the DEV `entry-client.ts` (no hashed script) → the page never
      // hydrates in production. Fix: read the staged template at build time
      // and inline it into a global the worker sets BEFORE importing the
      // handler; `readBuiltTemplate()` reads that global first (see
      // `entry-server.ts`). Empty/missing template → empty global → the
      // server falls back exactly as before (SSG-only builds, etc.).
      const builtTemplate = await readFile(
        join(outDir, CLOUDFLARE_ADAPTER_OUTPUT.serverDir, 'template.html'),
        'utf-8',
      ).catch(() => '')

      // Generate Cloudflare Pages _worker.js (ES module format).
      //
      // Static assets are handled by Cloudflare Pages itself via the asset
      // binding (Cloudflare's CDN serves files from the dist root before
      // invoking the worker).
      //
      // The handler is DYNAMIC-imported: static `import` is hoisted above the
      // global assignment, so `entry-server.js` would evaluate `createServer`
      // → `readBuiltTemplate()` BEFORE the template global was set. A
      // top-level `await import(...)` after the assignment guarantees the
      // ordering (workerd supports top-level await in module workers).
      const workerEntry = `
globalThis.__PYREON_SSR_TEMPLATE__ = ${JSON.stringify(builtTemplate)}

const { default: handler } = await import("./${CLOUDFLARE_ADAPTER_OUTPUT.serverDir}/entry-server.js")
${platformCompressionLine('cloudflare')}

// Files from \`public/\` and prerendered pages — served from the Pages asset store, never rendered.
const STATIC_FILES = new Set(${JSON.stringify([...staticFiles, ...pages])})

// As a rule of _routes.json has it: a slash at the end makes no difference.
function isStaticFile(pathname) {
  const path = pathname.replace(/%[0-9a-f]{2}/gi, (escape) => escape.toUpperCase())
  return STATIC_FILES.has(path) || (path.endsWith("/") && STATIC_FILES.has(path.slice(0, -1)))
}

${securityRuntime(options.config)}
// A file the worker fetched from the asset store, with the security headers it lacks.
function secured(response, url) {
  const missing = Object.entries(__pyreonSecurityHeaders(url)).filter(([name]) => !response.headers.has(name))
  if (missing.length === 0) return response
  const headers = new Headers(response.headers)
  for (const [name, value] of missing) headers.set(name, value)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

export default {
  async fetch(request, env, ctx) {
    if (
      env?.ASSETS &&
      (request.method === "GET" || request.method === "HEAD") &&
      isStaticFile(new URL(request.url).pathname)
    ) {
      return secured(await env.ASSETS.fetch(request), new URL(request.url))
    }
    try {
      return await handler(request)
    } catch (err) {
      // Surface the error to Cloudflare Tail logs so production
      // crashes give real diagnostic info — pre-fix the catch
      // swallowed \`err\` entirely and the operator saw only a
      // bare "Internal Server Error" with no stack, no message,
      // no path. Logging via \`console.error\` is the standard
      // Workers logging surface (lands in \`wrangler tail\` + the
      // Cloudflare dashboard log stream).
      console.error("[Pyreon SSR] handler failed:", err)
      return new Response("Internal Server Error", { status: 500, headers: __pyreonSecurityHeaders(new URL(request.url)) })
    }
  },
}
`.trimStart()

      await writeFile(join(outDir, CLOUDFLARE_ADAPTER_OUTPUT.workerFile), workerEntry)

      // Cloudflare Pages config — _routes.json for routing.
      //
      // The assets, the files and the prerendered pages (listed in
      // `_pyreon-ssg-paths.json`, which the ssgPlugin's closeBundle writes BEFORE
      // this adapter runs) are EXCLUDED from the worker, so Pages' static layer
      // serves them without a call of it.
      const isAskedOften = (path: string): boolean => ASKED_OFTEN.test(path)
      const wanted = [
        `${assetPrefix}/*`,
        ...staticFiles.filter(isAskedOften),
        ...pages,
        ...staticFiles.filter((path) => !isAskedOften(path)),
      ]
      const exclude = wanted.slice(0, CLOUDFLARE_ROUTES_RULE_LIMIT - 1)
      const rest = wanted.length - exclude.length
      if (rest > 0) {
        // oxlint-disable-next-line no-console
        console.warn(
          `[Pyreon] Cloudflare accepts ${CLOUDFLARE_ROUTES_RULE_LIMIT} rules in _routes.json. ${rest} of the ${wanted.length - 1} prerendered pages and static files have no rule: the worker sends them, and each request for one counts as a call of it. When every page is prerendered, mode: 'ssg' needs no rules.`,
        )
      }
      const routesConfig = { version: 1, include: ['/*'], exclude }

      await writeFile(
        join(outDir, CLOUDFLARE_ADAPTER_OUTPUT.routesFile),
        JSON.stringify(routesConfig, null, 2),
      )
      // `<base><assetsDir>/*` is excluded from the worker above and served by
      // Pages' static layer — pin it immutable via `_headers` (same as SSG).
      await writeAssetCacheHeaders(outDir, assetPrefix)
      // Pages applies `_headers` to what its static layer serves, never to the worker's answers.
      await writeSecurityHeadersFile({ dir: outDir, config: options.config, dialect: 'cloudflare' })
    },
    async revalidate(path: string): Promise<AdapterRevalidateResult> {
      // Cloudflare Pages ISR via Cache API delete + zone purge.
      // Reads `CLOUDFLARE_ZONE_ID` and `CLOUDFLARE_API_TOKEN` from env
      // (set in Workers / Pages dashboard → Variables). The zone
      // purge endpoint accepts a list of URLs and removes them from
      // every PoP's edge cache. The next visitor gets the page from the
      // deployment again: a prerendered file stays the one that was deployed.
      //
      // Reference: https://developers.cloudflare.com/api/operations/zone-purge
      const zoneId = process.env.CLOUDFLARE_ZONE_ID
      const apiToken = process.env.CLOUDFLARE_API_TOKEN
      const siteUrl = process.env.CLOUDFLARE_SITE_URL
      if (!zoneId || !apiToken || !siteUrl) {
        // M2.4 — warn even in production (dedupe per process). See vercel.ts
        // for the rationale.
        const missing: string[] = []
        if (!zoneId) missing.push('CLOUDFLARE_ZONE_ID')
        if (!apiToken) missing.push('CLOUDFLARE_API_TOKEN')
        if (!siteUrl) missing.push('CLOUDFLARE_SITE_URL')
        return warnMissingEnv(
          'cloudflare',
          missing,
          'Set them in Cloudflare Pages dashboard → Settings → Environment Variables. Note: Cloudflare imposes a 1000-purge-per-24h rate limit per zone — high-frequency revalidation will hit it.',
        )
      }
      const fullUrl = `${siteUrl.replace(/\/$/, '')}${path.startsWith('/') ? path : `/${path}`}`
      try {
        const res = await fetch(
          `https://api.cloudflare.com/client/v4/zones/${zoneId}/purge_cache`,
          {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${apiToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ files: [fullUrl] }),
          },
        )
        return { accepted: res.ok }
      } catch (err) {
        if (process.env.NODE_ENV !== 'production') {
          console.warn(
            `[Pyreon] cloudflareAdapter.revalidate(${path}) failed: ${err instanceof Error ? err.message : String(err)}`,
          )
        }
        return { accepted: false }
      }
    },
  }
}
