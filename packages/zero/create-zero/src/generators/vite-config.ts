/**
 * `vite.config.ts` generator for scaffolded projects. Kept runtime-built
 * (not a template file with placeholders) because the plugins array is
 * GENUINELY computed — mode + adapter + compat shim all contribute. A
 * `{{plugins}}` placeholder in a template file would just hide this same
 * computation behind a marker.
 */

import { ADAPTERS } from '../adapters'
import type { ProjectConfig } from '../templates'

const MODE_MAP: Record<ProjectConfig['renderMode'], string> = {
  'ssr-stream': `mode: 'ssr',\n      ssr: { mode: 'stream' }`,
  'ssr-string': `mode: 'ssr'`,
  ssg: `mode: 'ssg'`,
  spa: `mode: 'spa'`,
  // Every route gets the SWR cache with a 60s revalidation window by
  // default; per-route `export const revalidate = N` overrides it.
  isr: `mode: 'isr',\n      isr: { revalidate: 60 }`,
}

export function generateViteConfig(config: ProjectConfig): string {
  const pyreonOpts = config.compat !== 'none' ? `{ compat: '${config.compat}' }` : ''
  // Typed routes — `<Link href>` autocomplete + typo rejection. The
  // generated `src/pyreon-routes.d.ts` is gitignored by the template.
  const typedRoutesLine = config.typedRoutes ? `\n      typedRoutes: true,` : ''

  // Adapter wiring — `static` has no factory (dist/ IS the artefact).
  const adapter = ADAPTERS[config.adapter]
  // One import per module: a second `from '@pyreon/zero/server'` line trips
  // `import/no-duplicates` in a project that lints with it.
  const zeroImport = adapter.viteFactory ? `zero, { ${adapter.viteFactory} }` : 'zero'
  // One option per line: the scaffolded `oxfmt.config.ts` formats an object
  // that wraps one property per line, so anything else is rewritten by the
  // project's first `bun run format`.
  const adapterArg = adapter.viteFactory ? `\n      adapter: ${adapter.viteFactory}(),` : ''

  // Blog template — the content plugin compiles the markdown posts and
  // emits the RSS feed (published posts only, full bodies). It runs before
  // pyreon() so the compiled posts go through the JSX pipeline.
  const isBlog = config.template === 'blog'
  const contentImport = isBlog ? `\nimport content from '@pyreon/zero-content/plugin'` : ''
  const contentPlugin = isBlog
    ? `
    // Markdown posts (src/content/blog) + /blog/rss.xml. Drafts and posts
    // dated after the build are left out of the build entirely.
    content({
      seo: {
        baseUrl: 'https://example.com',
        rss: {
          collection: 'blog',
          path: 'blog/rss.xml',
          title: 'Blog',
          description: 'A Pyreon Zero blog.',
          content: 'full',
        },
      },
    }),`
    : ''

  // Under SSG the sitemap reads the prerendered-paths manifest, so the URLs
  // `getStaticPaths` enumerates (every blog post) are listed; without it only
  // file-system routes appear and every dynamic page is missing.
  const sitemap =
    config.renderMode === 'ssg'
      ? `{ origin: 'https://example.com', useSsgPaths: true }`
      : `{ origin: 'https://example.com' }`

  // The integrations read their keys from `process.env` on the server, which
  // nothing fills in development (#5402); Vite reads the files for us.
  const readsEnv = config.integrations.length > 0
  const envImport = readsEnv ? `\nimport { loadEnv } from 'vite'` : ''
  const envBlock = readsEnv
    ? `
// In development, server code gets the values in \`.env.local\` (and Vite's other
// \`.env\` files). Restart the dev server after changing one. A deployed app gets
// its values from the host.
if (process.env.NODE_ENV === 'development') {
  Object.assign(process.env, loadEnv('development', process.cwd(), ''))
}
`
    : ''

  // oxfmt sorts imports by specifier: `@pyreon/zero-content/plugin` comes
  // before `@pyreon/zero/server` ('-' sorts before '/').
  return `import pyreon from '@pyreon/vite-plugin'${contentImport}
import ${zeroImport} from '@pyreon/zero/server'${envImport}
${envBlock}
// One config surface: fonts, SEO, favicons, og-images, and AI discoverability
// are all fields on zero() — no separate plugin imports needed.
export default {
  plugins: [${contentPlugin}
    pyreon(${pyreonOpts}),
    zero({
      ${MODE_MAP[config.renderMode]},${adapterArg}${typedRoutesLine}

      // Pre-paint theme script in every page's <head>: applies the visitor's
      // saved light/dark choice (the ColorModeToggle's) before first paint.
      colorMode: true,

      // Google Fonts — self-hosted at build time (CDN in dev), preloaded,
      // with auto size-adjusted fallbacks that eliminate font-swap CLS
      // (use \`font-family: var(--pyreon-font-inter)\` in your CSS/theme).
      // The production build downloads the fonts once (cached in
      // node_modules/.cache/zero-fonts, or PYREON_FONT_CACHE_DIR) and FAILS if
      // it cannot, rather than ship pages that load fonts from Google. Offline
      // builds: put .woff2 files in public/fonts/ and use \`local\` instead.
      font: {
        google: ['Inter:wght@400;500;600;700;800', 'JetBrains Mono:wght@400'],
        subsets: ['latin'],
        fallbackAdjust: true,
      },

      // sitemap.xml + robots.txt at build time — set your real origin once.
      seo: {
        sitemap: ${sitemap},
        robots: {
          rules: [{ userAgent: '*', allow: ['/'] }],
          sitemap: 'https://example.com/sitemap.xml',
        },
      },
    }),
  ],
}
`
}
