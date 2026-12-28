/**
 * Every link into the docs leads to a page, and one with a `#` to a heading (or an `id`) of that page.
 *
 * This reads the source, so it is red in seconds and before a push. It covers the docs pages, the blog
 * posts, the site's content and views, and the addresses of pyreon.dev/docs in the packages' READMEs and
 * messages. `e2e/site-links.spec.ts` checks every link of the built site: also those that a component
 * writes, and the pages outside the docs.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, posix, relative, resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
// The site's own compiler, so a heading has the id it has on the page.
import { compileMarkdown } from '../../../packages/zero/zero-content/src/pipeline/parse'

const ROOT = resolve(import.meta.dirname, '../../..')
const PAGES = join(ROOT, 'docs/src/content/docs')

interface Link {
  /** File and line, for the message. */
  from: string
  href: string
  /** The page's path below `/docs`; the overview is `''`. */
  page: string
  id: string | undefined
}

function files(dir: string, pattern: RegExp): string[] {
  if (!existsSync(dir)) return []

  return (readdirSync(dir, { recursive: true }) as string[])
    .map((file) => file.replace(/\\/g, '/'))
    .filter((file) => pattern.test(file) && !/(^|\/)(tests|__tests__)\//.test(file) && !/\.test\.tsx?$/.test(file))
    .map((file) => join(dir, file))
}

/** README and sources of every package; a walk through `packages/` itself would read each `node_modules`. */
function packageFiles(): string[] {
  const packages = join(ROOT, 'packages')

  return readdirSync(packages)
    .flatMap((group) => (statSync(join(packages, group)).isDirectory() ? readdirSync(join(packages, group)).map((name) => join(packages, group, name)) : []))
    .flatMap((dir) => [...(existsSync(join(dir, 'README.md')) ? [join(dir, 'README.md')] : []), ...files(join(dir, 'src'), /\.(tsx?|rs)$/)])
}

/** The lines of a Markdown file without its code: a link in an example is text. */
function prose(source: string): string[] {
  let fence = ''

  return source.split('\n').map((line) => {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (mark) {
      if (fence === '') fence = mark
      else if (line.trim().startsWith(fence)) fence = ''

      return ''
    }

    return fence === '' ? line.replace(/`[^`]*`/g, '') : ''
  })
}

/** `href` as the page and the id it leads to, seen from the page `here`. */
function target(href: string, here: string): Pick<Link, 'page' | 'id'> {
  const [path = '', id] = href.replace('https://pyreon.dev', '').split('#')
  if (path === '') return { page: here, id }
  const page = path.startsWith('/docs') ? path.slice('/docs'.length) : posix.join('/', posix.dirname(here), path)

  return { page: page.replace(/\.md$/, '').replace(/^\/|\/$/g, '').replace(/^index$/, ''), id }
}

function linksOf(file: string, lines: string[], pattern: RegExp, here = ''): Link[] {
  return lines.flatMap((line, i) =>
    [...line.matchAll(pattern)].map(([, href = '']) => ({ from: `${relative(ROOT, file)}:${i + 1}`, href, ...target(href, here) })),
  )
}

const read = (file: string): string => readFileSync(file, 'utf8')
const pageOf = (file: string): string => target(`/docs/${relative(PAGES, file).replace(/\\/g, '/')}`, '').page

const MARKDOWN = /(?:\]\(|\shref=")((?:https:\/\/pyreon\.dev)?\/docs(?![\w-])[^)"\s]*|#[^)"\s]+|\.{1,2}\/[^)"\s]+)/g
const SITE = /["'(]((?:https:\/\/pyreon\.dev)?\/docs(?:\/[\w/.-]*)?(?:#[\w-]+)?)(?=["')])/g
const ADDRESS = /(https:\/\/pyreon\.dev\/docs(?:\/[\w/-]*)?(?:#[\w-]+)?)/g

describe('links into the docs', () => {
  const pages = new Map(files(PAGES, /\.md$/).map((file) => [pageOf(file), file]))
  const links = [
    ...[...pages].flatMap(([page, file]) => linksOf(file, prose(read(file)), MARKDOWN, page)),
    ...files(join(ROOT, 'docs/src/content/blog'), /\.md$/).flatMap((file) =>
      linksOf(file, prose(read(file)), MARKDOWN).filter(({ href }) => href.includes('/docs')),
    ),
    ...['site', 'docs-ui', 'blog'].flatMap((dir) =>
      files(join(ROOT, 'docs/src', dir), /\.(json|tsx?)$/).flatMap((file) => linksOf(file, read(file).split('\n'), SITE)),
    ),
    ...[join(ROOT, 'README.md'), ...packageFiles()].flatMap((file) => linksOf(file, read(file).split('\n'), ADDRESS)),
  ]
  const ids = new Map<string, Set<string>>()

  beforeAll(async () => {
    for (const page of new Set(links.flatMap((link) => (link.id === undefined ? [] : [link.page])))) {
      const file = pages.get(page)
      if (file === undefined) continue
      const source = read(file)
      const { headings } = await compileMarkdown(source, file)
      const written = [...source.matchAll(/\sid="([^"]+)"/g)].map(([, id = '']) => id)
      ids.set(page, new Set([...headings.map(({ slug }) => slug), ...written]))
    }
  }, 60_000)

  it('are found in every place', () => {
    for (const place of ['docs/src/content/docs/', 'docs/src/content/blog/', 'docs/src/site/', 'README.md', 'packages/']) {
      expect(links.some(({ from }) => from.startsWith(place)), place).toBe(true)
    }
    expect(links.length).toBeGreaterThan(3000)
  })

  it('lead to a page that exists', () => {
    expect(links.filter(({ page }) => !pages.has(page)).map(({ from, href }) => `${from} → ${href}`)).toEqual([])
  })

  it('with a # lead to a heading or an id of the page', () => {
    const broken = links.filter(({ page, id }) => id !== undefined && ids.get(page)?.has(decodeURIComponent(id)) === false)
    expect(broken.map(({ from, href }) => `${from} → ${href}`)).toEqual([])
  })
})
