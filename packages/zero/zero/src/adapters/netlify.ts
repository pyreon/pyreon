import { escapeRegExp } from '../route-globs'
import type { Adapter, AdapterBuildOptions, AdapterRevalidateResult } from '../types'
import { assetUrlPrefix } from './cache-headers'
import { NETLIFY_ADAPTER_OUTPUT, ADAPTER_RESERVED_OUTPUTS } from './contract'
import { patternToRegex } from './deploy-targets'
import { EDGE_HANDLER_BODY, EDGE_INIT_FILE, platformCompressionLine, renderEdgeInit, SENDABLE_RESPONSE_RUNTIME } from './edge-wrapper'
import { writeSecurityHeadersFile } from './host-headers'
import { prerenderedPages } from './page-files'
import { materialize, stageClientThenServer } from './stage'
import { securityRuntime } from './security-runtime'
import { fileForms, listStaticFiles } from './static-files'
import { staticBasePrefix } from './static-path'
import { validateBuildInputs } from './validate'
import { warnMissingEnv } from './warn-missing-env'

/**
 * Netlify adapter — generates output for Netlify Functions (v2).
 *
 * Produces:
 * - Client assets in `publish/` directory
 * - `netlify/functions/ssr.mjs` — Netlify Function for SSR
 * - `netlify.toml` — routing configuration
 *
 * @example
 * ```ts
 * // vite.config.ts
 * import zero from "@pyreon/zero/server"
 *
 * export default {
 *   plugins: [pyreon(), zero({ adapter: "netlify" })],
 * }
 * ```
 */
export interface NetlifyAdapterOptions {
  /**
   * Serve every route from a Netlify EDGE function (Deno) instead of the
   * Node function. Routes declaring `export const runtime = 'nodejs'` are
   * excluded from it and fall through to the Node function. Default `false`
   * — per-route `export const runtime = 'edge'` still works without it.
   */
  edge?: boolean
}

/**
 * Remove a staged `index.html` that is still the unrendered SSR template (its
 * `<!--pyreon-app-->` placeholder unfilled), so a static-first platform cannot
 * serve the empty shell for `/`. A missing file, or a prerendered page, is left
 * alone. Exported for the adapter's unit test.
 */
export async function dropUnrenderedTemplate(indexPath: string): Promise<boolean> {
  const { readFile, rm } = await import('node:fs/promises')
  const html = await readFile(indexPath, 'utf-8').catch(() => null)
  if (html === null || !html.includes(SSR_APP_PLACEHOLDER)) return false
  await rm(indexPath)
  return true
}

/** The address of a prerendered page. A slash at its end makes no difference. */
const pagePatterns = (page: string): string[] => (page === '/' ? ['^/$'] : fileForms(page).map((path) => `^${escapeRegExp(path)}/?$`))

/** The SSR template's app slot — present only while the page is unrendered. */
const SSR_APP_PLACEHOLDER = '<!--pyreon-app-->'

export function netlifyAdapter(adapterOptions: NetlifyAdapterOptions = {}): Adapter {
  const defaultEdge = adapterOptions.edge === true
  return {
    name: 'netlify',
    reservedOutputs: ADAPTER_RESERVED_OUTPUTS.netlify,
    capabilities: { edgeRoutes: true, edgeOnly: defaultEdge, nodeRoutes: true, schedules: true },
    async build(options: AdapterBuildOptions) {
      if (options.kind === 'ssg') {
        // PR J — SSG branch. Emit `netlify.toml` with `publish = "."`
        // (the dist root) and asset-cache headers — no functions. Tells
        // Netlify "this dist directory IS the publishable output, serve
        // it as a static site". Without this file, Netlify falls back
        // to whatever the user has at the repo root (might miss the
        // dist/ direct-upload shape).
        //
        // PR B's `dist/_redirects` (loader-redirect manifest) is
        // emitted by ssgPlugin BEFORE the adapter runs, so this branch
        // doesn't need to write it. The two files coexist cleanly —
        // Netlify reads both.
        const { writeFile } = await import('node:fs/promises')
        const { join } = await import('node:path')
        const toml = `[build]
  publish = "."

[[headers]]
  for = "${assetUrlPrefix(options.config.base, options.assetsDir)}/*"
  [headers.values]
    Cache-Control = "public, max-age=31536000, immutable"
`
        await writeFile(join(options.outDir, 'netlify.toml'), toml)
        // In `_headers`, not the file above: Netlify reads a `_headers` in the
        // publish directory whichever `netlify.toml` it uses.
        await writeSecurityHeadersFile({
          dir: options.outDir,
          config: options.config,
          assetsDir: options.assetsDir,
          dialect: 'portable',
          projectRoot: options.projectRoot,
        })
        return
      }
      await validateBuildInputs(options)
      const { writeFile, mkdir, readFile } = await import('node:fs/promises')
      const { join } = await import('node:path')

      const outDir = options.outDir
      const publishDir = join(outDir, NETLIFY_ADAPTER_OUTPUT.publishDir)
      const functionsDir = join(outDir, ...NETLIFY_ADAPTER_OUTPUT.functionsDir.split('/'))

      await mkdir(publishDir, { recursive: true })
      await mkdir(functionsDir, { recursive: true })

      // Stage client → publish/ and server → netlify/functions/_server.
      // clientOutDir === outDir, so publish/ is a subtree of the client source;
      // `stageClientThenServer` per-entry-copies the client in (auto-preserving
      // the server bundle) to avoid a copy-into-self EINVAL. We also preserve
      // the sibling `netlify` functions dir so it isn't swept into publish/.
      await stageClientThenServer(options, {
        clientDest: publishDir,
        serverDest: join(functionsDir, NETLIFY_ADAPTER_OUTPUT.serverDir),
        preserve: ['netlify'],
      })

      // `publish/index.html` is the client build's `index.html` — the SSR
      // TEMPLATE, with its `<!--pyreon-app-->` placeholder still unfilled. The
      // function below is declared `preferStatic: true`, and Netlify then lets
      // any existing static file win over the function ("To let static assets on
      // the CDN win when they exist, set `preferStatic: true`"). A request for
      // `/` resolves to `index.html`, so the root page shipped the EMPTY shell
      // instead of reaching SSR (reproduced under `netlify dev`: `/` → the raw
      // template, `/about` → SSR). The non-forced `[[redirects]]` rule has the
      // same shadowing. The node/bun adapters avoid it by never mapping `/` to
      // `index.html`; here the file itself has to go. A prerendered `/` (hybrid
      // `renderMode = 'ssg'`) has its placeholder filled, so it is kept and
      // keeps being served statically.
      await dropUnrenderedTemplate(join(publishDir, 'index.html'))
      // The files Netlify's CDN serves; the functions' answers carry their own.
      await writeSecurityHeadersFile({
        dir: publishDir,
        config: options.config,
        assetsDir: options.assetsDir,
        dialect: 'portable',
        projectRoot: options.projectRoot,
      })

      // Generate Netlify Function (v2 format — ESM, Web-standard Request/Response).
      // When Netlify BUNDLES the function into one module (`netlify dev` does;
      // production does with `node_bundler = "esbuild"`), the server bundle's
      // `new URL('./template.html', import.meta.url)` no longer points beside
      // `template.html`. The read fails and SSR falls back to the default
      // template with the DEV client entry, so the page never hydrates
      // (reproduced under `netlify dev`: `/src/entry-client.ts` in the HTML).
      // Inline the built template the way Cloudflare does: set the global in
      // the function module ITSELF, then DYNAMIC-import the server bundle, so
      // the assignment runs before the bundle's module body reads it. A
      // separate side-effect-only `import "./init.js"` is NOT safe here: a
      // bundler drops it when the deploy's package.json declares
      // `sideEffects: false` (verified with esbuild) — the entry module's own
      // statements can never be dropped.
      const nodeTemplate = await readFile(
        join(options.serverEntry, '..', 'template.html'),
        'utf-8',
      ).catch(() => '')
      const serverImports = `globalThis.__PYREON_SSR_TEMPLATE__ = ${JSON.stringify(nodeTemplate)}
const { default: handler } = await import("./${NETLIFY_ADAPTER_OUTPUT.serverDir}/entry-server.js")
${platformCompressionLine('netlify')}`

      const funcEntry = `
${serverImports}

${securityRuntime(options.config)}
export default async function(req, context) {
  try {
    return await handler(req)
  } catch (err) {
    // Surface the error to Netlify Function logs so production
    // crashes give real diagnostic info — pre-fix the catch
    // swallowed \`err\` entirely and the operator saw only a
    // bare "Internal Server Error". \`console.error\` lands in
    // Netlify's function runtime logs panel + \`netlify functions:log\`.
    console.error("[Pyreon SSR] handler failed:", err)
    return new Response("Internal Server Error", { status: 500, headers: __pyreonSecurityHeaders(new URL(req.url)) })
  }
}

export const config = {
  path: "/*",
  preferStatic: true,
}
`.trimStart()

      await writeFile(
        join(functionsDir, `${NETLIFY_ADAPTER_OUTPUT.functionName}.mjs`),
        funcEntry,
      )

      const deploy = options.deploy
      const assetPrefix = assetUrlPrefix(options.config.base, options.assetsDir)

      // Edge function — every route (`edge: true`, minus routes declaring
      // `runtime = 'nodejs'`), or just the routes declaring `runtime = 'edge'`.
      // Netlify runs edge functions BEFORE static files and Node functions, so
      // hashed assets are always excluded.
      const edgePatterns = defaultEdge
        ? ['^/.*$']
        : (deploy?.edgeRoutes ?? []).map((r) => patternToRegex(r.pattern))
      const hasEdge = edgePatterns.length > 0
      if (hasEdge) {
        if (options.edgeServerEntry === undefined) {
          throw new Error('[Pyreon] netlifyAdapter: an edge function was requested but no edge server bundle was built.')
        }
        const name = NETLIFY_ADAPTER_OUTPUT.edgeFunctionName
        // A function in its own directory (`<name>/<name>.js`): Netlify treats
        // every top-level file in the edge-functions dir as a function, so the
        // bundle + init module must live beside the entry, not at the top.
        const edgeDir = join(outDir, ...NETLIFY_ADAPTER_OUTPUT.edgeFunctionsDir.split('/'), name)
        const edgeSrc = join(options.edgeServerEntry, '..')
        await materialize(edgeSrc, edgeDir)
        const template = await readFile(join(edgeSrc, 'template.html'), 'utf-8').catch(() => '')
        await writeFile(join(edgeDir, EDGE_INIT_FILE), renderEdgeInit(template, 'netlify'))
        // Netlify runs edge functions BEFORE static files, so every file in the
        // publish dir must be excluded by name — otherwise `/robots.txt`,
        // `/humans.txt`, … are answered by the SSR function as an HTML page.
        const staticFiles = await listStaticFiles(publishDir, { assetsDir: options.assetsDir })
        const nodePatterns = defaultEdge ? (deploy?.nodeRoutes ?? []).map((r) => patternToRegex(r.pattern)) : []
        // And every prerendered page. Not below a base: there the publish dir has no file at the address of a page.
        const pages = staticBasePrefix(options.config.base) === '' ? await prerenderedPages(options.outDir) : []
        const excluded = [
          `^${escapeRegExp(assetPrefix)}/.*$`,
          ...staticFiles.flatMap(fileForms).map((path) => `^${escapeRegExp(path)}$`),
          ...pages.flatMap(pagePatterns),
          ...nodePatterns,
        ]
        await writeFile(
          join(edgeDir, `${name}.js`),
          `import "./${EDGE_INIT_FILE}"
import handler from "./entry-server.js"

${securityRuntime(options.config)}${SENDABLE_RESPONSE_RUNTIME}
export default async function netlifyEdgeHandler(request) {
${EDGE_HANDLER_BODY}
}

export const config = ${JSON.stringify({ pattern: edgePatterns, excludedPattern: excluded }, null, 2)}
`,
        )
        // A form posts to the address of its page. An exclusion holds for every
        // method, so these requests have a function of their own.
        const isMatch = (patterns: readonly string[], page: string): boolean => patterns.some((pattern) => new RegExp(pattern).test(page))
        const posted = pages.filter((page) => isMatch(edgePatterns, page) && !isMatch(nodePatterns, page))
        if (posted.length > 0) {
          const post = NETLIFY_ADAPTER_OUTPUT.edgePostFunctionName
          const postDir = join(edgeDir, '..', post)
          await mkdir(postDir, { recursive: true })
          await writeFile(
            join(postDir, `${post}.js`),
            `export { default } from "../${name}/${name}.js"

export const config = ${JSON.stringify({ pattern: posted.flatMap(pagePatterns), method: ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] }, null, 2)}
`,
          )
        }
      }

      // `export const schedule` on API routes → Netlify Scheduled Functions.
      // Each one calls the SSR handler IN-PROCESS with a GET for the route's
      // path (scheduled functions receive no request of their own); `URL` is
      // the site URL Netlify sets in every function's environment.
      for (const job of deploy?.schedules ?? []) {
        const slug = job.path.replace(/^\/+/, '').replace(/[^\w-]+/g, '-') || 'root'
        await writeFile(
          join(functionsDir, `${NETLIFY_ADAPTER_OUTPUT.scheduledFunctionPrefix}${slug}.mjs`),
          `${serverImports}

export default async function() {
  const res = await handler(new Request(new URL(${JSON.stringify(job.path)}, process.env.URL ?? "http://localhost")))
  if (!res.ok) console.error("[Pyreon] scheduled ${job.path} answered", res.status)
}

export const config = { schedule: ${JSON.stringify(job.schedule)} }
`,
        )
      }

      // Generate netlify.toml (relative to outDir — informational for
      // direct `netlify deploy --dir=dist` flows; a scaffolded repo's
      // ROOT netlify.toml is what Netlify's builds actually read, and
      // `@pyreon/create-zero` generates it from the same
      // NETLIFY_ADAPTER_OUTPUT contract, dist-prefixed).
      //
      // NO `[[redirects]]` to the function: it routes ITSELF through
      // `config.path` above. Netlify: "When you set a custom `path`, the
      // function is only available at that path — not at the default
      // `/.netlify/functions/<name>` URL", so a rewrite to that URL points
      // at nothing (verified under `netlify dev`: it answers 404
      // "Function not found" with or without the rule). Dead config that
      // reads as the routing mechanism is worse than none.
      const toml = `
[build]
  publish = "${NETLIFY_ADAPTER_OUTPUT.publishDir}"
  functions = "${NETLIFY_ADAPTER_OUTPUT.functionsDir}"
${hasEdge ? `  edge_functions = "${NETLIFY_ADAPTER_OUTPUT.edgeFunctionsDir}"\n` : ''}
[[headers]]
  for = "${assetPrefix}/*"
  [headers.values]
    Cache-Control = "public, max-age=31536000, immutable"
`.trimStart()

      await writeFile(join(outDir, 'netlify.toml'), toml)
    },
    async revalidate(path: string): Promise<AdapterRevalidateResult> {
      // Netlify ISR via Build Hook trigger. Reads
      // `NETLIFY_BUILD_HOOK_URL` from env (created in Site settings →
      // Build hooks). Posting to the hook triggers a partial rebuild
      // — Netlify rebuilds only the pages whose source has changed
      // since last deploy. The path arg is included as a `trigger_title`
      // for audit traceability in the Netlify deploy log; Netlify
      // doesn't accept per-path revalidation natively (the hook
      // re-runs the full build).
      //
      // Reference: https://docs.netlify.com/configure-builds/build-hooks/
      const hookUrl = process.env.NETLIFY_BUILD_HOOK_URL
      if (!hookUrl) {
        // M2.4 — warn even in production (dedupe per process). See vercel.ts
        // for the rationale.
        return warnMissingEnv(
          'netlify',
          ['NETLIFY_BUILD_HOOK_URL'],
          'Create a build hook in Site settings → Build & deploy → Build hooks → Add build hook. Note: Netlify Build Hooks trigger a FULL site rebuild — the path arg is recorded as `trigger_title` for audit traceability but Netlify doesn\'t support per-page ISR natively.',
        )
      }
      try {
        const triggerTitle = `revalidate:${path}`
        const res = await fetch(`${hookUrl}?trigger_title=${encodeURIComponent(triggerTitle)}`, {
          method: 'POST',
        })
        return { accepted: res.ok }
      } catch (err) {
        if (process.env.NODE_ENV !== 'production') {
          console.warn(
            `[Pyreon] netlifyAdapter.revalidate(${path}) failed: ${err instanceof Error ? err.message : String(err)}`,
          )
        }
        return { accepted: false }
      }
    },
  }
}
