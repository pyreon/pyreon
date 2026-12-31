import { readRevalidateSecret, REVALIDATE_SECRET, renamedSecretHint } from '../revalidate-secret'
import { escapeRegExp } from '../route-globs'
import type { Adapter, AdapterBuildOptions, AdapterRevalidateResult, ZeroConfig } from '../types'
import { assetUrlPrefix } from './cache-headers'
import { VERCEL_ADAPTER_OUTPUT } from './contract'
import { patternToRegex } from './deploy-targets'
import { EDGE_HANDLER_BODY, EDGE_INIT_FILE, platformCompressionLine, renderEdgeInit, SENDABLE_RESPONSE_RUNTIME } from './edge-wrapper'
import { type VercelServedFile, vercelSecurityRoutes } from './host-headers'
import { filesOfPage, prerenderedPages } from './page-files'
import { clearStaged, materialize, stageClientThenServer } from './stage'
import { securityRuntime } from './security-runtime'
import { alternatives, fileForms, listStaticFiles } from './static-files'
import { staticBasePrefix } from './static-path'
import { validateBuildInputs } from './validate'
import { warnMissingEnv } from './warn-missing-env'

/**
 * Vercel adapter — generates output for Vercel's Build Output API v3.
 *
 * Produces a `.vercel/output` directory AT THE PROJECT ROOT
 * (`options.projectRoot`, NOT inside `outDir`) — Vercel only auto-detects
 * the Build Output API tree at `<projectRoot>/.vercel/output`, so staging
 * it under `dist/` (the pre-fix behaviour) left the SSR function
 * undiscoverable and dynamic routes 404'd in production. The tree holds:
 * - `static/` — client-side assets (JS, CSS, images); for SSG this is a
 *   copy of the prerendered dist.
 * - `functions/ssr.func/` — serverless function for SSR (SSR mode only).
 * - `config.json` — routing configuration (`version: 3`).
 *
 * `static/` and `functions/` hold what the last build wrote: both are removed
 * before they are written. The rest of `.vercel/output` stays.
 *
 * @example
 * ```ts
 * // vite.config.ts
 * import zero, { vercelAdapter } from "@pyreon/zero/server"
 *
 * export default {
 *   plugins: [pyreon(), zero({ adapter: vercelAdapter({ runtime: "nodejs22.x" }) })],
 * }
 * ```
 */
export interface VercelAdapterOptions {
  /**
   * Node.js runtime for the SSR function. Default: `'nodejs22.x'`.
   *
   * Was hardcoded to `nodejs20.x`; Node 20 reached end of life in April 2026,
   * and Vercel deprecates end-of-life runtimes. Set it explicitly to pin a
   * version your dependencies support.
   */
  runtime?: `nodejs${number}.x` | 'edge'
  /**
   * Node.js runtime for functions split out by `export const runtime =
   * 'nodejs'` when `runtime: 'edge'` is the default. Default: `'nodejs22.x'`.
   */
  nodeRuntime?: `nodejs${number}.x`
}

/**
 * The Build Output API `.vc-config.json` for an edge function. Vercel reads
 * `entrypoint` (NOT `handler`) for `runtime: 'edge'`.
 */
function edgeVcConfig(): string {
  return JSON.stringify({ runtime: 'edge', entrypoint: 'index.js' }, null, 2)
}

/**
 * Vercel's documentation: "Routes created per Deployment", 2048 on Hobby and Pro,
 * and what the contract says on Enterprise. So the build says it and goes on.
 */
const ROUTE_LIMIT = 2048

function warnRouteLimit(count: number, pages: number): void {
  if (count <= ROUTE_LIMIT) return
  // oxlint-disable-next-line no-console
  console.warn(
    `[Pyreon] vercelAdapter: this build has ${count} routes, and Vercel takes ${ROUTE_LIMIT} per deployment on the Hobby and Pro plans, so the deployment can fail there. ` +
      `${pages} prerendered pages need most of them. A page with \`export const renderMode = 'isr'\` or \`'ssr'\` needs none.`,
  )
}

/** The methods that a file answers. The rest is for the function: a form posts to the address of its page. */
const FILE_METHODS = ['GET', 'HEAD']

/**
 * The prerendered pages as routes to their files, to stand in front of every
 * route to a function, and `served`: the same pages for the header routes.
 */
async function pageRoutes({ outDir, config }: { outDir: string; config: ZeroConfig }): Promise<{ routes: Record<string, unknown>[]; count: number; served: VercelServedFile[] }> {
  const pages = await prerenderedPages(outDir)
  const base = escapeRegExp(staticBasePrefix(config.base))
  // Below `/`: by what the file has behind the path, `/index.html` for `/posts/1`.
  const byEnding = new Map<string, string[]>()
  const served: VercelServedFile[] = []
  for (const page of pages) {
    const forms = page === '/' ? [''] : fileForms(page).map(escapeRegExp)
    served.push(...forms.map((form) => ({ url: page, src: `${base}${form}/${form === '' && base === '' ? '' : '?'}`, methods: FILE_METHODS })))
    if (page === '/') continue
    const ending = filesOfPage(page, config.ssg?.format)[0]!.slice(page.length)
    const names = byEnding.get(ending) ?? []
    names.push(...forms.map((form) => form.slice(1)))
    byEnding.set(ending, names)
  }
  // Vercel ignores the case of a path otherwise, and `/About` has no file.
  const toFile = { methods: FILE_METHODS, caseSensitive: true }

  return {
    routes: [
      ...(pages.includes('/') ? [{ src: base === '' ? '^/$' : `^${base}/?$`, ...toFile, dest: '/index.html' }] : []),
      ...[...byEnding].flatMap(([ending, names]) => alternatives(names).map((some) => ({ src: `^${base}/(${some})/?$`, ...toFile, dest: `/$1${ending}` }))),
    ],
    count: pages.length,
    served,
  }
}

export function vercelAdapter(adapterOptions: VercelAdapterOptions = {}): Adapter {
  const runtime = adapterOptions.runtime ?? 'nodejs22.x'
  const nodeRuntime = runtime === 'edge' ? (adapterOptions.nodeRuntime ?? 'nodejs22.x') : runtime
  const defaultEdge = runtime === 'edge'
  return {
    name: 'vercel',
    capabilities: { edgeRoutes: true, edgeOnly: defaultEdge, nodeRoutes: true, schedules: true, selfContained: true },
    async build(options: AdapterBuildOptions) {
      if (options.kind === 'ssg') {
        // PR J — SSG branch. Emit a Vercel Build Output API v3 STATIC
        // deploy at the PROJECT ROOT: `.vercel/output/config.json` +
        // `.vercel/output/static/` (a copy of the prerendered dist); no
        // functions (every page is already static). Vercel auto-detects
        // this tree only at `<projectRoot>` and serves `static/` as the
        // web root, applying `config.json`'s cache-header routes.
        //
        // We COPY the prerendered dist into `static/` (materialize copies,
        // never moves — the original `outDir` is preserved intact, so
        // `vite preview` and user-side post-build steps still work). The
        // pre-fix "write config.json alone, inside outDir" shape produced a
        // DEAD config (Vercel never reads `dist/.vercel/output`, only the
        // root), so its cache-header routes never applied.
        const { writeFile, mkdir } = await import('node:fs/promises')
        const { join } = await import('node:path')
        const vercelDir = join(options.projectRoot, ...VERCEL_ADAPTER_OUTPUT.outputDir.split('/'))
        const staticDir = join(vercelDir, 'static')
        for (const dir of [staticDir, join(vercelDir, 'functions')]) await clearStaged(dir, [options.outDir])
        await mkdir(staticDir, { recursive: true })
        // Stage the prerendered dist into static/. `ssgPlugin` removes its
        // internal SSR build (`.zero-ssg-server`) BEFORE calling the adapter,
        // so the copied tree holds only publishable output.
        await materialize(options.outDir, staticDir)
        const config = {
          version: 3,
          routes: [
            ...(await vercelSecurityRoutes(options.config, options.projectRoot)),
            // Long-cache hashed assets; mirrors the SSR config above. Scoped to
            // `<base><assetsDir>` so subpath / custom-assetsDir deploys match.
            {
              src: `${assetUrlPrefix(options.config.base, options.assetsDir)}/(.*)`,
              headers: { 'Cache-Control': 'public, max-age=31536000, immutable' },
            },
          ],
        }
        await writeFile(join(vercelDir, 'config.json'), JSON.stringify(config, null, 2))
        return
      }
      await validateBuildInputs(options)
      const { writeFile, mkdir, readFile } = await import('node:fs/promises')
      const { join } = await import('node:path')

      const vercelDir = join(options.projectRoot, ...VERCEL_ADAPTER_OUTPUT.outputDir.split('/'))
      const staticDir = join(vercelDir, 'static')
      const functionsDir = join(vercelDir, 'functions')
      const funcDir = join(functionsDir, `${VERCEL_ADAPTER_OUTPUT.functionName}.func`)
      const deploy = options.deploy

      const sources = [options.outDir, options.clientOutDir, options.serverEntry, options.edgeServerEntry]
      for (const dir of [staticDir, functionsDir]) await clearStaged(dir, sources)
      await mkdir(staticDir, { recursive: true })
      await mkdir(funcDir, { recursive: true })

      // Stage client → <projectRoot>/.vercel/output/static and server → the
      // function dir. `.vercel/output` lives at the project root (a SIBLING of
      // `outDir`/`clientOutDir`), so the client stage is a disjoint copy;
      // `stageClientThenServer` preserves the `dist/server` subdir (now honored
      // in materialize's disjoint branch too) so the server bundle isn't swept
      // into the public static/ dir.
      await stageClientThenServer(options, { clientDest: staticDir, serverDest: funcDir })

      const edgeFunction = async (dir: string): Promise<void> => {
        if (options.edgeServerEntry === undefined) {
          throw new Error('[Pyreon] vercelAdapter: an edge function was requested but no edge server bundle was built.')
        }
        const edgeSrc = join(options.edgeServerEntry, '..')
        await materialize(edgeSrc, dir)
        const template = await readFile(join(edgeSrc, 'template.html'), 'utf-8').catch(() => '')
        await writeFile(join(dir, EDGE_INIT_FILE), renderEdgeInit(template, 'vercel'))
        await writeFile(
          join(dir, 'index.js'),
          `import "./${EDGE_INIT_FILE}"
import handler from "./entry-server.js"

${securityRuntime(options.config)}${SENDABLE_RESPONSE_RUNTIME}
export default async function vercelEdgeHandler(request) {
${EDGE_HANDLER_BODY}
}
`,
        )
        await writeFile(join(dir, '.vc-config.json'), edgeVcConfig())
      }

      const nodeFunction = async (dir: string): Promise<void> => {
        // Pre-fix the handler dynamically imported \`./entry-server.js\` on
        // EVERY invocation. Node's module cache makes calls after the
        // first one near-free, but the FIRST request on every fresh
        // serverless instance (i.e. every cold start) paid the full
        // module evaluation cost inside the request budget — observable
        // as a TTFB spike on cold starts. Hoisting the import to module
        // scope evaluates the SSR module once at function-init time,
        // before the first request lands.
        //
        // Also surface SSR errors to Vercel function logs via
        // \`console.error\` (mirrors the cloudflare + netlify fix).
        const funcEntry = `
import handler from "./entry-server.js"

${platformCompressionLine('vercel')}

${securityRuntime(options.config)}
async function vercelHandler(req) {
  try {
    return await handler(req)
  } catch (err) {
    console.error("[Pyreon SSR] handler failed:", err)
    return new Response("Internal Server Error", { status: 500, headers: __pyreonSecurityHeaders(new URL(req.url)) })
  }
}

// Vercel hands a web Request to an export with \`fetch\`. A plain function gets Node's (req, res).
export default { fetch: vercelHandler }
`.trimStart()
        await writeFile(join(dir, 'index.js'), funcEntry)
        await writeFile(join(dir, 'package.json'), JSON.stringify({ type: 'module' }, null, 2))
        await writeFile(
          join(dir, '.vc-config.json'),
          JSON.stringify({ runtime: nodeRuntime, handler: 'index.js', launcherType: 'Nodejs', supportsResponseStreaming: true }, null, 2),
        )
      }

      // The default function serves every route; routes that declare the
      // OTHER runtime get their own function, routed before the catch-all.
      const splitRoutes: { pattern: string }[] = []
      let splitName: string | undefined
      if (defaultEdge) {
        // The server bundle staged above is the NODE build — the edge
        // function replaces it with the edge build.
        const { rm } = await import('node:fs/promises')
        await rm(funcDir, { recursive: true, force: true })
        await edgeFunction(funcDir)
        if (deploy && deploy.nodeRoutes.length > 0) {
          splitName = VERCEL_ADAPTER_OUTPUT.nodeFunctionName
          const nodeDir = join(functionsDir, `${splitName}.func`)
          await materialize(join(options.serverEntry, '..'), nodeDir)
          await nodeFunction(nodeDir)
          splitRoutes.push(...deploy.nodeRoutes)
        }
      } else {
        await nodeFunction(funcDir)
        if (deploy && deploy.edgeRoutes.length > 0) {
          splitName = VERCEL_ADAPTER_OUTPUT.edgeFunctionName
          await edgeFunction(join(functionsDir, `${splitName}.func`))
          splitRoutes.push(...deploy.edgeRoutes)
        }
      }

      const staticFiles = await listStaticFiles(staticDir, { assetsDir: options.assetsDir })
      const assetPrefix = assetUrlPrefix(options.config.base, options.assetsDir)
      const pages = await pageRoutes(options)
      // The function's answers carry their own security headers; the files need routes.
      const securityRoutes = await vercelSecurityRoutes(options.config, options.projectRoot, [
        { url: `/${options.assetsDir ?? 'assets'}/`, src: `${escapeRegExp(assetPrefix)}/.*` },
        ...staticFiles.flatMap((url) => fileForms(url).map((form) => ({ url, src: escapeRegExp(form) }))),
        ...pages.served,
      ])

      // Vercel Build Output config
      const config: {
        version: 3
        routes: Record<string, unknown>[]
        crons?: { path: string; schedule: string }[]
      } = {
        version: 3,
        routes: [
          ...securityRoutes,
          // Serve static assets directly (scoped to `<base><assetsDir>`).
          {
            src: `${assetPrefix}/(.*)`,
            headers: { 'Cache-Control': 'public, max-age=31536000, immutable' },
          },
          // Every other file in `static/`: without a route it falls to the
          // catch-all below and the SSR function answers it with an HTML page.
          // Only files that are there: the app may answer `/robots.txt` itself.
          ...alternatives(staticFiles.flatMap(fileForms).map((p) => escapeRegExp(p.slice(1)))).map((some) => ({ src: `^/(${some})$`, dest: '/$1' })),
          // Prerendered pages: without a route the function renders them at every request.
          ...pages.routes,
          // Routes declaring the non-default runtime → their own function.
          ...splitRoutes.map((r) => ({ src: patternToRegex(r.pattern), dest: `/${splitName}` })),
          // All other routes → SSR function
          { src: '/(.*)', dest: `/${VERCEL_ADAPTER_OUTPUT.functionName}` },
        ],
      }
      // `export const schedule` on API routes → Vercel Cron Jobs. Vercel
      // calls each `path` with GET on the UTC schedule.
      if (deploy && deploy.schedules.length > 0) {
        config.crons = deploy.schedules.map((c) => ({ path: c.path, schedule: c.schedule }))
      }

      warnRouteLimit(config.routes.length, pages.count)
      await writeFile(join(vercelDir, 'config.json'), JSON.stringify(config, null, 2))
    },
    async revalidate(path: string): Promise<AdapterRevalidateResult> {
      // A request to the app's own endpoint, `src/routes/api/_pyreon-revalidate.ts`.
      // Vercel itself has no call that refreshes a page deployed as a file. So
      // `accepted` is what the endpoint answered, not that the page is new.
      // `VERCEL_URL` comes from Vercel; the secret is the user's.
      const deploymentUrl = process.env.VERCEL_DEPLOYMENT_URL ?? process.env.VERCEL_URL
      const secret = readRevalidateSecret()
      if (!deploymentUrl || !secret) {
        // M2.4 — warn even in production (dedupe per process). Pre-fix the
        // warn was DEV-gated, but production is exactly where missing env
        // vars surface — CMS triggers revalidate, nothing happens, no
        // signal. Now the FIRST call always warns; subsequent calls dedupe.
        const missing: string[] = []
        if (!deploymentUrl) missing.push('VERCEL_DEPLOYMENT_URL (or VERCEL_URL)')
        if (!secret) missing.push(REVALIDATE_SECRET)
        return warnMissingEnv(
          'vercel',
          missing,
          `Set the secret in Vercel project settings → Environment Variables. VERCEL_DEPLOYMENT_URL / VERCEL_URL is auto-injected by the Vercel runtime.${secret ? '' : renamedSecretHint(REVALIDATE_SECRET)}`,
        )
      }
      const protocol = deploymentUrl.startsWith('http') ? '' : 'https://'
      // The secret travels in a HEADER, never the URL: a query string is
      // written to access logs, proxies and the Vercel request log.
      const url = `${protocol}${deploymentUrl}/api/_pyreon-revalidate?path=${encodeURIComponent(path)}`
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { authorization: `Bearer ${secret}` },
        })
        return { accepted: res.ok }
      } catch (err) {
        if (process.env.NODE_ENV !== 'production') {
          console.warn(
            `[Pyreon] vercelAdapter.revalidate(${path}) failed: ${err instanceof Error ? err.message : String(err)}`,
          )
        }
        return { accepted: false }
      }
    },
  }
}
