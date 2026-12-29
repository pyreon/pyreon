/**
 * `loom build` when a part of the build stack is not there, or is there and
 * does not load. The first is a sentence with the command to run; the second is
 * the error of that part.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const PARTS = { vite: 'vite', '@pyreon/vite-plugin': '@pyreon/vite-plugin', '@pyreon/zero/server': '@pyreon/zero' }

let dir = ''

/** The error of a build in which the import of `path` fails with `message`, or gives a module without a factory. */
async function errorOf(path: string, message?: string): Promise<Error> {
  vi.resetModules()
  for (const part of Object.keys(PARTS)) {
    vi.doMock(part, () => {
      if (part !== path) return { default: () => null, build: async () => {} }
      if (message) throw new Error(message)

      return { default: undefined }
    })
  }
  const { buildStaticSite } = await import('../build/static-site')

  return await buildStaticSite({ outDir: join(dir, 'out'), report: {} as never }).then(
    () => expect.unreachable('built'),
    (error: Error) => error,
  )
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'pyreon-loom-parts-'))
})

afterEach(() => {
  for (const part of Object.keys(PARTS)) vi.doUnmock(part)
  vi.resetModules()
})

afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('loom build', () => {
  it.each(Object.entries(PARTS))('without %s: says what to install', async (path, name) => {
    const error = await errorOf(path, `Cannot find package '${name}' imported from /app/a.js`)
    expect(error.message).toContain('which are not installed in this project')
    expect(error.cause).toBeInstanceOf(Error)
  })

  it.each(Object.keys(PARTS))('with a %s that does not load: shows its error', async (path) => {
    const message = `Cannot find package 'needed-by-it' imported from /app/node_modules/${path}/index.js`
    const error = await errorOf(path, message)
    expect(error.message).not.toContain('not installed')
    expect((error.cause as Error).message).toBe(message)
  })

  it('with a plugin that has no factory: says so', async () => {
    expect((await errorOf('@pyreon/vite-plugin')).message).toContain('did not export a plugin factory')
  })
})
