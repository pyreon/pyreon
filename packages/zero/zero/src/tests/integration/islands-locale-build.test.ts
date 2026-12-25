/**
 * Islands-only pages with `zero({ i18n })`, on the BUILT SSG output: the
 * page's islands get the routed locale (`island-locale.ts`) from the config
 * compiled into the client, without the router or the routes module. The
 * `zero-islands-only` e2e suite hydrates the same build in a browser.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildIslandsLocaleFixture, FIXTURE } from './fixture-islands-locale/build'

let dist = ''
const chunks = new Map<string, string>()

const STATIC_IMPORT = /(?:\bfrom|\bimport)\s*"\.\/([^"]+\.js)"/g

const page = (path: string): string => readFileSync(join(dist, path, 'index.html'), 'utf8')

const holding = (needle: string): string[] =>
  [...chunks].filter(([, code]) => code.includes(needle)).map(([file]) => file)

/** Every script the page's HTML names, with the static imports of each. */
function declared(html: string): Set<string> {
  const seen = new Set<string>()
  const queue = [...html.matchAll(/(?:href|src)="\/assets\/([^"]+\.js)"/g)].map((m) => m[1]!)
  while (queue.length > 0) {
    const file = queue.pop()!
    if (seen.has(file)) continue
    seen.add(file)
    for (const m of (chunks.get(file) ?? '').matchAll(STATIC_IMPORT)) queue.push(m[1]!)
  }

  return seen
}

beforeAll(async () => {
  dist = await mkdtemp(join(tmpdir(), 'pyreon-islands-locale-'))
  await buildIslandsLocaleFixture(dist)
  for (const file of readdirSync(join(dist, 'assets'))) {
    if (file.endsWith('.js')) chunks.set(file, readFileSync(join(dist, 'assets', file), 'utf8'))
  }
}, 180_000)

afterAll(async () => {
  await rm(dist, { recursive: true, force: true })
  await rm(join(FIXTURE, '__pyreon-zero-ssg-entry.js'), { force: true })
})

describe('islands-only pages with zero({ i18n }), built SSG output', () => {
  it('each locale has its page: <html lang dir> and the island are in the locale of the URL', () => {
    for (const [path, lang, dir] of [['price', 'en', 'ltr'], ['de/price', 'de', 'ltr'], ['ar/price', 'ar', 'rtl']] as const) {
      const html = page(path)
      const tag = /<html[^>]*>/.exec(html)![0]
      expect(tag).toContain(`lang="${lang}"`)
      expect(tag).toContain(`dir="${dir}"`)
      expect(html.replace(/<!--.*?-->/g, '')).toContain(`${lang}|${new Intl.NumberFormat(lang).format(1234.5)}`)
    }
  })

  it('the page declares neither the router nor the routes module', () => {
    const files = declared(page('ar/price'))
    expect(files.size).toBeGreaterThan(0)
    // `popstate` is the router's history listener.
    expect(holding('popstate').length).toBeGreaterThan(0)
    for (const router of holding('popstate')) expect(files).not.toContain(router)
  })
})
