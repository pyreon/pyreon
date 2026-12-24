import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import type { RobotsRule } from '@pyreon/zero/seo'
import type { Plugin } from 'vite'
import { fillVersions, releases } from './released-version'

/**
 * Serves every docs page as Markdown at its own address with `.md` behind it (`/docs/form.md`), with the released version
 * filled in: what "Copy as Markdown" copies and what "Ask your AI" names (`src/docs-ui/actions.tsx`). The files in the
 * repository still have the `{{@version}}` markers, so a reader is never sent there for the text.
 *
 * `index.md` is not a page: `/docs` is the docs home.
 */
const CONTENT = resolve(import.meta.dirname, '../src/content/docs')

/**
 * The site's robots.txt: everything is open, and the search engines leave out the Markdown, a second copy of each page.
 * GitHub Pages sends no headers of ours, so a canonical or noindex header is not possible. The engines are named, because a
 * rule for everybody would also stop the assistants that "Ask your AI" sends to these addresses.
 */
export const ROBOTS: RobotsRule[] = [
  { userAgent: '*', allow: ['/'] },
  ...['Googlebot', 'Bingbot', 'Yandex'].map((userAgent) => ({ userAgent, allow: ['/'], disallow: ['/docs/*.md$'] })),
]

const slugs = (): string[] =>
  readdirSync(CONTENT, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.md') && file !== 'index.md')
    .map((file) => file.slice(0, -'.md'.length).replaceAll(sep, '/'))

const markdownOf = (slug: string): string => fillVersions(readFileSync(join(CONTENT, `${slug}.md`), 'utf8'), releases(), `${slug}.md`)

export default function pageMarkdown(): Plugin {
  let isServerBuild = false

  return {
    name: 'pyreon-docs-page-markdown',

    configResolved(config) {
      // zero's SSG pass runs nested server builds with this plugin chain; only the client build writes the site.
      isServerBuild = Boolean(config.build.ssr)
    },

    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const slug = /^\/docs\/(.+)\.md$/.exec(req.url ?? '')?.[1]
        if (slug === undefined || !slugs().includes(slug)) return next()
        res.setHeader('content-type', 'text/markdown; charset=utf-8')
        res.end(markdownOf(slug))
      })
    },

    generateBundle() {
      if (isServerBuild) return
      for (const slug of slugs()) this.emitFile({ type: 'asset', fileName: `docs/${slug}.md`, source: markdownOf(slug) })
    },
  }
}
