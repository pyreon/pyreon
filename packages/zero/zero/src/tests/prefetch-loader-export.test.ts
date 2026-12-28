import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { detectRouteExports, generateRouteModuleFromRoutes, parseFileRoutes } from '../fs-router'
import type { RenderMode } from '../types'

// `export const prefetchLoader = true` is a route's opt-in for a link prefetch
// to run its `loader` (the router never runs one on its own authority). It is
// inlined as a literal on the record: a prefetch reads it before a lazy
// page's module has loaded.

const DIR = join(__dirname, '.tmp-prefetch-loader-export')
afterEach(() => rmSync(DIR, { recursive: true, force: true }))

const page = (extra: string): string => `export default function P() { return null }
export async function loader() { return 1 }
${extra}
`

async function recordFor(src: string, mode: RenderMode = 'ssr'): Promise<Record<string, unknown>> {
  mkdirSync(DIR, { recursive: true })
  writeFileSync(join(DIR, 'post.js'), src)
  const exp = new Map([['post.js', detectRouteExports(src, 'post.js')]])
  const code = generateRouteModuleFromRoutes(parseFileRoutes(['post.js'], mode, exp), DIR)
  const file = join(DIR, `__routes-${mode}-${Math.random().toString(36).slice(2)}.js`)
  writeFileSync(file, code)
  const { routes } = await import(/* @vite-ignore */ file)

  return routes.find((r: { path: string }) => r.path === '/post')
}

describe('the prefetchLoader route export', () => {
  it('true → `prefetchLoader: true` on a lazy page record, without loading the page module', async () => {
    const rec = await recordFor(page('export const prefetchLoader = true'))
    expect(rec.prefetchLoader).toBe(true)
  })

  it('true → `prefetchLoader: true` on a static (SSG) page record too', async () => {
    const rec = await recordFor(page("export const prefetchLoader = true\nexport const meta = { title: 'x' }"), 'ssg')
    expect(rec.prefetchLoader).toBe(true)
  })

  it('absent or false → not set: the loader is never prefetched', async () => {
    expect((await recordFor(page(''))).prefetchLoader).toBeUndefined()
    expect((await recordFor(page('export const prefetchLoader = false'))).prefetchLoader).toBeUndefined()
  })

  it('a value that is not a true/false literal fails the build, naming the file', () => {
    const src = page('const on = true\nexport const prefetchLoader = on')
    const exp = new Map([['post.js', detectRouteExports(src, 'post.js')]])
    expect(() => generateRouteModuleFromRoutes(parseFileRoutes(['post.js'], 'ssr', exp), DIR)).toThrow(
      /"post\.js": `prefetchLoader` must be the literal `true` or `false`/,
    )
  })
})
