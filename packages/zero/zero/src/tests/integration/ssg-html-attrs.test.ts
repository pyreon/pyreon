/**
 * #5002 — `zero({ mode: 'ssg' })` wrote `useHead()`'s head tags into each
 * prerendered page but left `<html>` / `<body>` as the template had them, so
 * every page (and every locale) shipped the template's `<html lang>` until
 * hydration. A REAL `vite build` of a fixture whose pages set `htmlAttrs` /
 * `bodyAttrs`: an ordinary page, a second language, an islands-only page and
 * the 404 page. The template's own `class` stays (merged); the page's value
 * wins for every other attribute.
 */
import { mkdtempSync, readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'

const FIXTURE = resolve(import.meta.dirname, 'fixture-ssg-html-attrs')
const scratch = mkdtempSync(join(tmpdir(), 'pyreon-ssg-html-attrs-'))
const OUT = join(scratch, 'dist')
const read = (rel: string): string => readFileSync(join(OUT, rel), 'utf8')
const htmlTag = (doc: string): string => doc.match(/<html[^>]*>/)?.[0] ?? ''
const bodyTag = (doc: string): string => doc.match(/<body[^>]*>/)?.[0] ?? ''

beforeAll(async () => {
  await build({
    cacheDir: testCacheDir(),
    root: FIXTURE,
    configFile: false,
    logLevel: 'error',
    plugins: zeroPlugin({ mode: 'ssg' }),
    resolve: { conditions: ['bun'] },
    build: { outDir: OUT, emptyOutDir: true },
  })
}, 120_000)

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true })
})

describe('SSG writes useHead htmlAttrs / bodyAttrs into each page', () => {
  it('a page: <html lang> and <body> attributes are the page’s, the template class stays', () => {
    const doc = read('index.html')
    expect(htmlTag(doc)).toBe('<html class="dark theme-cs" lang="cs" data-pyreon-head-attrs="lang,class" data-pyreon-head-class="theme-cs">')
    expect(bodyTag(doc)).toBe('<body data-page="home" data-pyreon-head-attrs="data-page">')
    expect(doc).toContain('<title>Home</title>')
  })

  it('a page in another language gets its own <html lang>', () => {
    expect(htmlTag(read('en/index.html'))).toBe('<html class="dark" lang="en" data-pyreon-head-attrs="lang">')
  })

  it('an islands-only page', () => {
    expect(htmlTag(read('islands/index.html'))).toBe('<html class="dark" lang="sk" data-pyreon-head-attrs="lang">')
  })

  it('the 404 page', () => {
    expect(htmlTag(read('404.html'))).toBe('<html class="dark" lang="de" data-pyreon-head-attrs="lang">')
  })

  it('worker renders (ssg.workers) write the same documents', async () => {
    const pooled = join(scratch, 'dist-workers')
    await build({
      cacheDir: testCacheDir(),
      root: FIXTURE,
      configFile: false,
      logLevel: 'error',
      plugins: zeroPlugin({ mode: 'ssg', ssg: { workers: 2 } }),
      resolve: { conditions: ['bun'] },
      build: { outDir: pooled, emptyOutDir: true },
    })
    for (const page of ['index.html', 'en/index.html', 'islands/index.html']) {
      expect(htmlTag(readFileSync(join(pooled, page), 'utf8')), page).toBe(htmlTag(read(page)))
    }
  }, 120_000)
})
