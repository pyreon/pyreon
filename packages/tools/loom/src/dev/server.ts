/**
 * `loom dev` — the observatory over a real Vite server.
 *
 * Much simpler than the Atlas dev server it is modeled on: Loom never
 * compiles the TARGET project's code. The scan runs in Node at boot (and on
 * every report request — a manifest edit + reload shows fresh truth), and
 * Vite only compiles Loom's OWN UI source through `@pyreon/vite-plugin`.
 * Vite + the plugin are therefore optional peers exactly like Atlas's:
 * `loom scan` works without them, `loom dev` names the install when missing.
 */
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isPackageMissing } from '@pyreon/ansi/missing-package'
import { buildReport } from '../core/report'
import { tokens } from '../ui/theme'
import type { LoomSettings } from '../core/config'

export interface DevServerOptions {
  /** Workspace root (default `.`). */
  cwd?: string
  /**
   * Port. When given, it is required (the server fails if it is taken). When
   * omitted, 5230 is tried first and the next free port is used.
   */
  port?: number
  /**
   * Resolved loom settings (config file + manifest), so the UI reports exactly
   * what `loom scan` reports. The CLI resolves them; defaults otherwise.
   */
  settings?: LoomSettings
  /** Skip the source-import scan, as `loom scan --no-imports`. */
  noImports?: boolean
  /** Brand label in the header (default `loom`). */
  brand?: string
}

export interface DevServerHandle {
  url: string
  packages: number
  close(): Promise<void>
}

const NO_VITE =
  '[Pyreon] loom dev needs Vite, which is not installed in this project.\n' +
  '  Install it as a dev dependency (with Bun here; npm, pnpm and yarn work too):\n\n' +
  '    bun add -D vite @pyreon/vite-plugin\n\n' +
  '  `loom scan` does not need Vite and keeps working without it.'

const ENTRY_ID = 'virtual:loom/entry'

/**
 * The UI module's ABSOLUTE path, resolved from THIS module's location — never
 * the bare `@pyreon/loom/ui` specifier. The target workspace being scanned
 * does NOT generally depend on loom (an `npx`-run tool must not require
 * installing itself into the project), so a bare specifier resolves nowhere.
 * From `lib/dev.js` the UI sits at `lib/ui.js` (sibling entry); running from
 * source (bun) it is `src/ui.ts`, which the injected @pyreon/vite-plugin
 * compiles like any project file. The UI's own `@pyreon/*` imports resolve
 * upward from the UI FILE's location — loom's own node_modules — so this
 * works identically installed-in-project, npx-fetched, or in-workspace.
 */
function uiModulePath(): string {
  // Climb from this module's location to the package root — the build may
  // place this function in `lib/_chunks/<hash>.js`, so a fixed sibling path
  // is wrong; the package root is wherever `lib/ui.js` or `src/ui.ts` lives.
  let dir = dirname(fileURLToPath(import.meta.url))
  for (let i = 0; i < 5; i += 1) {
    const built = join(dir, 'lib', 'ui.js')
    if (existsSync(built)) return built
    const sibling = join(dir, 'ui.js')
    if (existsSync(sibling)) return sibling
    const source = join(dir, 'src', 'ui.ts')
    if (existsSync(source)) return source
    dir = dirname(dir)
  }
  throw new Error(
    '[Pyreon] loom dev: could not locate the observatory UI module next to the loom install',
  )
}
const REPORT_PATH = '/@loom/report.json'
const resolved = (id: string) => `\0${id}`

/** The observatory's three families — shared with the static app template
 * (`app/index.html`), which must carry the same link. */
export const FONTS_HREF =
  'https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&family=Public+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&display=swap'

/**
 * Applies a REMEMBERED theme choice to `<html>` before first paint, so a
 * visitor who picked light on a dark OS (or vice versa) does not see the page
 * flash the other theme while the bundle loads. The OS default needs no
 * script — the stylesheet's `prefers-color-scheme` block covers it. Mirrored
 * verbatim in `app/index.html`; storage access is guarded (it throws when
 * site data is blocked).
 */
export const THEME_BOOT =
  "try{var t=localStorage.getItem('pyreon-theme');if(t!=='dark'&&t!=='light')t=localStorage.getItem('loom:theme');if(t==='dark'||t==='light')document.documentElement.setAttribute('data-lm-theme',t)}catch(e){}"

const boot = (dark: boolean) => {
  const t = tokens(dark)
  return `background:${t.bg};color:${t.muted};color-scheme:${dark ? 'dark' : 'light'}`
}
/**
 * The page ground before the bundle runs — the same palette the observatory
 * uses, by the same rule (a remembered choice on <html>, else the OS), so
 * the loading line never flashes white on a dark setup.
 */
export const BOOT_CSS =
  `html{${boot(true)}}` +
  `@media (prefers-color-scheme: light){html:not([data-lm-theme=dark]){${boot(false)}}}` +
  `html[data-lm-theme=dark]{${boot(true)}}html[data-lm-theme=light]{${boot(false)}}` +
  "body{margin:0}.lm-boot{min-height:100vh;display:grid;place-items:center;font:12px/1.5 'JetBrains Mono',ui-monospace,monospace}"

function devHtml(title: string): string {
  return [
    '<!doctype html>',
    '<html><head>',
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    `<title>${title}</title>`,
    '<link rel="preconnect" href="https://fonts.googleapis.com" />',
    '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />',
    `<link href="${FONTS_HREF}" rel="stylesheet" />`,
    `<script>${THEME_BOOT}</script>`,
    `<style>${BOOT_CSS}</style>`,
    '</head><body>',
    // The loading state: the scan runs per request, so on a large workspace
    // the report takes a moment — show that it is coming, in the theme.
    `<div id="loom-root"><div class="lm-boot" role="status">${title} · scanning the workspace…</div></div>`,
    // `src="/@id/…"`, never an inline `import 'virtual:…'` — Vite does not
    // import-analyse inline transformIndexHtml scripts, so the bare virtual
    // specifier would reach the browser and fail with an unsupported scheme
    // (the documented dev-error-printer injection trap).
    `<script type="module" src="/@id/${resolved(ENTRY_ID).replace('\0', '__x00__')}"></script>`,
    '</body></html>',
  ].join('\n')
}

export async function startDevServer(options: DevServerOptions = {}): Promise<DevServerHandle> {
  const root = resolve(options.cwd ?? '.')
  const brand = options.brand ?? 'loom'

  // Boot-time scan: fail LOUDLY here (a dev server over a non-workspace is a
  // misconfiguration, not a state to render).
  const scanOptions = { noImports: options.noImports === true, ...(options.settings ? { settings: options.settings } : {}) }
  const first = buildReport(root, scanOptions)

  type ViteServer = { listen: () => Promise<unknown>; close: () => Promise<void> }
  type CreateServer = (config: Record<string, unknown>) => Promise<ViteServer>
  let createServer: CreateServer
  try {
    const mod = (await import('vite')) as unknown as { createServer: CreateServer }
    createServer = mod.createServer
  } catch (error) {
    throw isPackageMissing(error, 'vite') ? new Error(NO_VITE, { cause: error }) : error
  }

  let pluginMod: { default?: (o?: unknown) => unknown; pyreon?: (o?: unknown) => unknown }
  try {
    pluginMod = (await import('@pyreon/vite-plugin')) as unknown as typeof pluginMod
  } catch (error) {
    if (!isPackageMissing(error, '@pyreon/vite-plugin')) throw error
    throw new Error(
      NO_VITE.replace(
        'loom dev needs Vite, which is not installed',
        '@pyreon/vite-plugin is not installed',
      ),
      { cause: error },
    )
  }
  const factory = pluginMod.default ?? pluginMod.pyreon
  if (typeof factory !== 'function') {
    throw new Error('[Pyreon] loom dev: @pyreon/vite-plugin did not export a plugin factory')
  }

  const html = devHtml(brand)
  const port = options.port ?? 5230
  const strictPort = options.port !== undefined

  const server = await createServer({
    root,
    configFile: false,
    // Its own dependency cache. Sharing the project's `node_modules/.vite`
    // made loom and the project's own dev server invalidate each other's
    // pre-bundle on every start ("Re-optimizing dependencies because vite
    // config has changed"), costing both a full re-optimize.
    cacheDir: join(root, 'node_modules', '.cache', 'loom-vite'),
    // loom prints its own ready line; Vite's info chatter is not the user's.
    logLevel: 'warn',
    server: { port, strictPort },
    optimizeDeps: { entries: [] },
    // The observatory is a finished TOOL, not code the user is developing:
    // Pyreon's dev-mode instrumentation (reactive devtools stack capture, dev
    // warnings) is aimed at an app's author and was ~330 ms of the ~390 ms
    // first-mount long task here — one `new Error()` per signal/computed the
    // styled chrome creates. Serving it with the production gate folded makes
    // the first paint as fast as the built site.
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    plugins: [
      factory({ devErrorPrinter: false }),
      {
        name: 'loom:dev',
        resolveId(id: string) {
          if (id === ENTRY_ID) return resolved(id)
          return undefined
        },
        load(id: string) {
          if (id !== resolved(ENTRY_ID)) return undefined
          return [
            `import { mountObservatory, mountScanError } from ${JSON.stringify(uiModulePath())}`,
            '',
            `const root = document.getElementById('loom-root')`,
            `const res = await fetch(${JSON.stringify(REPORT_PATH)})`,
            `const body = await res.json()`,
            // A failed rescan (a manifest mid-edit that no longer parses) must
            // say why, not hand an error object to the UI as if it were a report.
            `if (root) root.textContent = ''`,
            `if (!res.ok) { if (root) mountScanError(root, body.error ?? 'the scan failed') }`,
            `else if (root) mountObservatory(root, body, { brand: ${JSON.stringify(brand)} })`,
            '',
          ].join('\n')
        },
        configureServer(inner: {
          middlewares: { use: (h: (req: unknown, res: unknown, next: () => void) => void) => void }
          transformIndexHtml: (url: string, html: string) => Promise<string>
        }) {
          inner.middlewares.use((req, res, next) => {
            const request = req as { url?: string; method?: string }
            const response = res as {
              setHeader: (k: string, v: string) => void
              statusCode: number
              end: (b: string) => void
            }
            const url = (request.url ?? '/').split('?')[0] ?? '/'
            if (url === REPORT_PATH) {
              // Re-scan per request: a manifest edit + browser reload shows
              // fresh truth without restarting the server.
              try {
                response.setHeader('Content-Type', 'application/json')
                response.end(JSON.stringify(buildReport(root, scanOptions)))
              } catch (error) {
                response.statusCode = 500
                response.end(JSON.stringify({ error: String((error as Error)?.message ?? error) }))
              }
              return
            }
            if (request.method !== 'GET' || url.includes('.') || url.startsWith('/@')) return next()
            inner.transformIndexHtml(url, html).then(
              (page) => {
                response.setHeader('Content-Type', 'text/html')
                response.end(page)
              },
              (error: unknown) => {
                response.statusCode = 500
                response.setHeader('Content-Type', 'text/plain')
                response.end(`loom dev: ${String((error as Error)?.message ?? error)}`)
              },
            )
          })
        },
      },
    ],
  })

  await server.listen()
  const bound = (server as { resolvedUrls?: { local?: string[] } }).resolvedUrls?.local?.[0]
  return {
    url: bound ?? `http://localhost:${port}/`,
    packages: first.model.packages.length,
    close: () => server.close(),
  }
}
