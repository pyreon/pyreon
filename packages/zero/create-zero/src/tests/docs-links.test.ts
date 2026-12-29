/**
 * A new project's files link to pyreon.dev/docs. Each of these links leads to a
 * page of the docs, and one with a `#` to a heading of that page. A link to our
 * GitHub leads to the repository we work in, not to one that is archived.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const PACKAGE = join(import.meta.dirname, '..', '..')
const DOCS = join(PACKAGE, '..', '..', '..', 'docs', 'src', 'content', 'docs')

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (!statSync(path).isDirectory()) return [path]

    return name === 'tests' || name === 'node_modules' ? [] : files(path)
  })
}

/** The id of a heading, as the docs site writes it (`slugify` of `@pyreon/zero-content`). */
const idOf = (heading: string): string =>
  heading.toLowerCase().replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').replace(/-+/g, '-')

function problem(link: string): string | null {
  const [page = '', id] = link.split('/docs')[1]!.replace(/^\//, '').split('#')
  if (page === '') return null
  const file = [`${page}.md`, join(page, 'index.md')].map((name) => join(DOCS, name)).find((path) => existsSync(path))
  if (file === undefined) return 'no such page'
  const headings = [...readFileSync(file, 'utf8').matchAll(/^#{1,6} (.+)$/gm)].map((match) => idOf(match[1]!))

  return id === undefined || headings.includes(id) ? null : 'no such section'
}

const linksLike = (pattern: RegExp) =>
  ['templates', 'src'].flatMap((dir) =>
    files(join(PACKAGE, dir)).flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(pattern)].map(([link]) => ({ link, file: relative(PACKAGE, file) })),
    ),
  )

describe('the links to the docs in a new project', () => {
  const links = linksLike(/https:\/\/pyreon\.dev\/docs[\w/#-]*/g)

  it('are found', () => {
    expect(links.length).toBeGreaterThan(10)
  })

  it('lead to a page and a section that exist', () => {
    expect(links.flatMap(({ link, file }) => (problem(link) === null ? [] : [`${file}: ${link}: ${problem(link)}`]))).toEqual([])
  })
})

describe('the links to our GitHub in a new project', () => {
  const links = linksLike(/https:\/\/github\.com\/pyreon\/[\w.-]+/g)

  it('are found', () => {
    expect(links.map(({ file }) => file)).toContain('templates/app/src/routes/index.tsx')
  })

  it('lead to pyreon/pyreon', () => {
    expect(links.filter(({ link }) => link !== 'https://github.com/pyreon/pyreon')).toEqual([])
  })
})
