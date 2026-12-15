/**
 * Which blog posts should be live on pyreon.dev and are not?
 *
 * A post goes live with the first docs deploy on or after its date. `docs.yml` has a daily schedule for that, but GitHub
 * starts scheduled runs late and drops some: from 10 to 14 December 2026 the 00:05 UTC run started between 13:13 and
 * 14:54, and on the 15th it had not started by 19:00, so two posts dated that day returned 404 until an unrelated merge
 * deployed the site. `blog-publish.yml` runs this check many times a day and starts a deploy only when it prints a slug.
 *
 * Usage: bun scripts/blog-due.ts   → one slug per line, nothing when every due post is live
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const SITE = 'https://pyreon.dev'
const BLOG_DIR = join(import.meta.dirname, '../docs/src/content/blog')
/** Older posts have been through many deploys; one that is missing for this long is not a scheduling problem. */
const WINDOW_DAYS = 14

/** Slugs of the posts dated in the window that ends at `now`, oldest first. Drafts and future posts are left out. */
export function duePosts(
  files: ReadonlyArray<{ name: string; source: string }>,
  now: Date,
  windowDays = WINDOW_DAYS,
): string[] {
  const today = now.toISOString().slice(0, 10)
  const oldest = new Date(now.getTime() - windowDays * 86_400_000).toISOString().slice(0, 10)
  const due: Array<{ slug: string; date: string }> = []

  for (const { name, source } of files) {
    const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(source)?.[1]

    if (head === undefined) continue
    const field = (key: string): string | undefined =>
      new RegExp(`^${key}:\\s*["']?([^"'\\s#]+)`, 'm').exec(head)?.[1]
    const date = field('date')?.slice(0, 10)

    if (date === undefined || field('draft') === 'true' || date > today || date < oldest) continue
    due.push({ slug: field('slug') ?? name.replace(/\.mdx?$/, ''), date })
  }

  return due.sort((a, b) => a.date.localeCompare(b.date)).map((p) => p.slug)
}

/** Only a 404 counts as missing: an outage or a rate limit must not start deploys. */
export async function missingPosts(
  slugs: readonly string[],
  status: (url: string) => Promise<number>,
): Promise<string[]> {
  const codes = await Promise.all(slugs.map((slug) => status(`${SITE}/blog/${slug}/`)))

  return slugs.filter((_, i) => codes[i] === 404)
}

if (import.meta.main) {
  const files = readdirSync(BLOG_DIR)
    .filter((f) => /\.mdx?$/.test(f))
    .map((name) => ({ name, source: readFileSync(join(BLOG_DIR, name), 'utf8') }))
  const missing = await missingPosts(duePosts(files, new Date()), async (url) => {
    const res = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(20_000) })

    return res.status
  })

  if (missing.length > 0) console.log(missing.join('\n'))
}
