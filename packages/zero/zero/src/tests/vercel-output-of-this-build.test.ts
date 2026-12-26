/**
 * `.vercel/output/static` and `functions` hold what the last build wrote. They lie
 * at the project root, outside the folder that Vite empties.
 */
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clearStaged } from '../adapters/stage'
import { vercelAdapter } from '../adapters/vercel'

let root = ''
const at = (...path: string[]): string => join(root, ...path)
const output = (...path: string[]): string => at('.vercel', 'output', ...path)

/** Write files, each with its own path as content. */
async function put(...files: string[]): Promise<void> {
  for (const file of files) {
    await mkdir(dirname(at(file)), { recursive: true })
    await writeFile(at(file), file)
  }
}

/** Every file below `dir`, as sorted paths. */
const files = async (dir: string): Promise<string[]> =>
  (await readdir(dir, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1))
    .toSorted()

const ssg = (outDir = at('dist')): Promise<void> => vercelAdapter().build({ kind: 'ssg', outDir, projectRoot: root, config: {} })

const ssr = (): Promise<void> =>
  vercelAdapter().build({
    kind: 'ssr',
    serverEntry: at('dist', 'server', 'entry-server.js'),
    clientOutDir: at('dist'),
    outDir: at('dist'),
    projectRoot: root,
    config: {},
  })

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'zero-vercel-output-'))
})

afterEach(() => rm(root, { recursive: true, force: true }))

describe('vercelAdapter: a build after another one', () => {
  it('deploys no page that the app no longer has', async () => {
    await put('dist/index.html', 'dist/old/index.html', 'dist/assets/a.js')
    await ssg()
    expect(await files(output('static'))).toEqual(['assets/a.js', 'index.html', 'old/index.html'])
    await rm(at('dist'), { recursive: true })
    await put('dist/index.html', 'dist/assets/b.js')
    await ssg()
    expect(await files(output('static'))).toEqual(['assets/b.js', 'index.html'])
  })

  it('deploys no function, and no file of one, that the server no longer has', async () => {
    await put('dist/index.html', 'dist/server/entry-server.js')
    await put('.vercel/output/static/old/index.html', '.vercel/output/functions/ssr-edge.func/index.js', '.vercel/output/functions/ssr.func/old-chunk.js')
    await ssr()
    expect(await files(output('static'))).toEqual(['index.html'])
    expect(await files(output('functions'))).toEqual(['.vc-config.json', 'entry-server.js', 'index.js', 'package.json'].map((name) => join('ssr.func', name)))
  })

  it('a prerendered app that had a server deploys no function', async () => {
    await put('dist/index.html', 'dist/server/entry-server.js')
    await ssr()
    expect(existsSync(output('functions'))).toBe(true)
    await rm(at('dist', 'server'), { recursive: true })
    await ssg()
    expect(existsSync(output('functions'))).toBe(false)
  })

  it.each([
    ['prerendered', ssg],
    ['with a server', ssr],
  ])('leaves the other files of the Vercel CLI alone: %s', async (_, build) => {
    await put('dist/index.html', 'dist/server/entry-server.js', '.vercel/project.json', '.vercel/output/builds.json', '.vercel/output/diagnostics/a.json')
    await build()
    for (const file of ['.vercel/project.json', '.vercel/output/builds.json', '.vercel/output/diagnostics/a.json']) {
      expect(await readFile(at(file), 'utf-8')).toBe(file)
    }
  })

  it('an app that is built into static/ itself keeps its files', async () => {
    await put('.vercel/output/static/index.html', '.vercel/output/static/assets/a.js', '.vercel/output/functions/old.func/index.js')
    await ssg(output('static'))
    expect(await files(output('static'))).toEqual(['assets/a.js', 'index.html'])
    expect(existsSync(output('functions'))).toBe(false)
  })
})

describe('clearStaged', () => {
  it('removes the folder, and nothing is wrong when there is none', async () => {
    await put('out/a.txt', 'dist/a.txt')
    await clearStaged(at('out'), [at('dist'), undefined])
    await clearStaged(at('out'), [at('dist')])
    expect(await files(root)).toEqual([join('dist', 'a.txt')])
  })

  it('a folder beside it with the same start of the name is another one', async () => {
    await put('out/a.txt', 'out-new/a.txt')
    await clearStaged(at('out'), [at('out-new')])
    expect(await files(root)).toEqual([join('out-new', 'a.txt')])
  })

  it.each([
    ['is the folder', 'out', 'out'],
    ['lies in the folder', 'out', 'out/client'],
    ['is a file in the folder', 'out', 'out/client/a.txt'],
    ['has the folder in it', 'out/client', 'out'],
  ])('keeps everything when the build %s', async (_, dir, source) => {
    await put('out/client/a.txt', 'out/b.txt')
    await clearStaged(at(dir), [at('nowhere'), at(source)])
    expect(await files(at('out'))).toEqual(['b.txt', join('client', 'a.txt')])
  })

  it('keeps everything when a link leads from one to the other', async () => {
    await put('out/a.txt')
    await symlink(at('out'), at('dist'), 'junction')
    await clearStaged(at('out'), [at('dist')])
    await clearStaged(at('dist'), [at('out')])
    expect(await files(at('out'))).toEqual(['a.txt'])
    expect(existsSync(at('dist', 'a.txt'))).toBe(true)
  })

  it('removes a link to another place, and not what is there', async () => {
    await put('elsewhere/a.txt', 'dist/a.txt')
    await symlink(at('elsewhere'), at('out'), 'junction')
    await clearStaged(at('out'), [at('dist')])
    expect(existsSync(at('out'))).toBe(false)
    expect(await files(at('elsewhere'))).toEqual(['a.txt'])
  })
})
