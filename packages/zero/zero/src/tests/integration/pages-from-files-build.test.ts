/**
 * A real `vite build` of an app with a server, for each host that takes what an
 * adapter writes: its two prerendered pages come from their files, so their
 * loaders ran in the build, and the page that was not prerendered comes from the
 * server. `pages-from-files.test.ts` has the rules one by one.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { build } from 'vite'
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest'
import { denoAdapter } from '../../adapters/deno'
import { netlifyAdapter } from '../../adapters/netlify'
import { nodeAdapter } from '../../adapters/node'
import { vercelAdapter } from '../../adapters/vercel'
import type { Adapter } from '../../types'
import { zeroPlugin, type ZeroUserConfig } from '../../vite-plugin'
import { netlifyHost, vercelHost } from '../host-answers'
import { raw, startDenoRunner, startRunner, which } from '../runner-harness'
import { testCacheDir } from '../vite-test-cache'

const FIXTURE = join(import.meta.dirname, 'fixture-pages-from-files')
const scratch = mkdtempSync(join(tmpdir(), 'pyreon-pages-from-files-'))
const node = which('node')

beforeEach(() => {
  vi.stubEnv('PYREON_TEST_LOADED_IN', 'the build')
  for (const method of ['log', 'info', 'warn'] as const) vi.spyOn(console, method).mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

afterAll(() => {
  rmSync(scratch, { recursive: true, force: true })
  rmSync(join(FIXTURE, '.vercel'), { recursive: true, force: true })
})

async function buildFor(adapter: Adapter, ssg: ZeroUserConfig['ssg'] = {}): Promise<string> {
  const outDir = mkdtempSync(join(scratch, 'dist-'))
  await build({
    cacheDir: testCacheDir(),
    root: FIXTURE,
    configFile: false,
    logLevel: 'error',
    plugins: [pyreon(), ...zeroPlugin({ mode: 'ssr', adapter, ssg })],
    resolve: { conditions: ['bun'] },
    build: { outDir, emptyOutDir: true },
  })
  vi.unstubAllEnvs()

  return outDir
}

it.each([
  ['vercel', vercelAdapter(), () => ({ host: vercelHost(FIXTURE), served: join(FIXTURE, '.vercel/output/static') })],
  ['netlify, edge', netlifyAdapter({ edge: true }), (outDir: string) => ({ host: netlifyHost(outDir), served: join(outDir, 'publish') })],
] as const)('%s', { timeout: 120_000 }, async (_name, adapter, read) => {
  const { host, served } = read(await buildFor(adapter))
  const page = (path: string): string => {
    const answer = host(path)

    return answer !== 'nothing' && 'file' in answer ? readFileSync(join(served, answer.file), 'utf8') : JSON.stringify(answer)
  }

  expect(page('/')).toContain('<main>Home</main>')
  expect(page('/posts/1')).toContain('Post 1, loaded in the build')
  expect(host('/posts/2')).toHaveProperty('server')
})

it.skipIf(node === null).each([
  ['deno (host over node)', denoAdapter(), (outDir: string) => startDenoRunner(node!, outDir)],
  ['node', nodeAdapter(), (outDir: string) => startRunner(node!, [join(outDir, 'index.js')])],
] as const)('%s', { timeout: 120_000 }, async (_name, adapter, start) => {
  const { port, stop } = await start(await buildFor(adapter))
  const page = async (path: string): Promise<string> => (await raw(port, path)).body.toString()
  try {
    expect(await page('/')).toContain('<main>Home</main>')
    expect(await page('/posts/1')).toContain('Post 1, loaded in the build')
    expect(await page('/posts/2')).toContain('Post 2, loaded in a request')
  } finally {
    await stop()
  }
})

it('a page that `ssg.paths` lists with a slash at its end', { timeout: 120_000 }, async () => {
  await buildFor(vercelAdapter(), { format: 'file', paths: ['/', '/posts/1/'] })
  const host = vercelHost(FIXTURE)

  for (const path of ['/posts/1', '/posts/1/']) expect(host(path), path).toMatchObject({ file: '/posts/1.html' })
  expect(readFileSync(join(FIXTURE, '.vercel/output/static/posts/1.html'), 'utf8')).toContain('Post 1, loaded in the build')
})
