// @vitest-environment node
// `scripts/platform-packages.ts` decides whether a version may be published, so it has to ask npm the way an install does.

import { readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { canInstall, missingPlatformPackages, platformPackages, type Fetch } from '../../../../../scripts/platform-packages'

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../../..')
const PKG = '@pyreon/compiler-linux-x64-gnu'

/** npm with `versions` listed for every package; `file` is the status of each package file. */
function npm(versions: string[], file = 200): Fetch {
  return async (url) =>
    url.endsWith('.tgz')
      ? new Response(null, { status: file })
      : Response.json({ versions: Object.fromEntries(versions.map((v) => [v, {}])) })
}

describe('platformPackages', () => {
  it('names one package for each folder in packages/core/compiler/npm', () => {
    const folders = readdirSync(join(ROOT, 'packages/core/compiler/npm'))
    expect(platformPackages(ROOT)).toEqual(folders.map((name) => `@pyreon/compiler-${name}`).sort())
  })
})

describe('canInstall', () => {
  it('is true when the version is listed and its file is there', async () => {
    const asked: string[] = []
    const answer = npm(['1.2.3'])
    expect(await canInstall(PKG, '1.2.3', (url, init) => (asked.push(`${init.method ?? 'GET'} ${url}`), answer(url, init)))).toBe(true)
    expect(asked).toEqual([
      'GET https://registry.npmjs.org/%40pyreon%2Fcompiler-linux-x64-gnu',
      'HEAD https://registry.npmjs.org/@pyreon/compiler-linux-x64-gnu/-/compiler-linux-x64-gnu-1.2.3.tgz',
    ])
  })

  it('is false when npm lists only other versions', async () => {
    expect(await canInstall(PKG, '1.2.3', npm(['1.2.2', '1.2.3-rc.0']))).toBe(false)
  })

  it('is false when the version is listed and its file is not there yet', async () => {
    expect(await canInstall(PKG, '1.2.3', npm(['1.2.3'], 404))).toBe(false)
  })

  it('is false for a package npm does not know', async () => {
    expect(await canInstall(PKG, '1.2.3', async () => new Response(null, { status: 404 }))).toBe(false)
  })

  it('throws when npm gives no clear answer, for the list and for the file', async () => {
    await expect(canInstall(PKG, '1.2.3', async () => new Response(null, { status: 503 }))).rejects.toThrow('npm answered 503')
    await expect(canInstall(PKG, '1.2.3', npm(['1.2.3'], 500))).rejects.toThrow('npm answered 500')
  })

  it('takes only a version', async () => {
    await expect(canInstall(PKG, '../other', npm([]))).rejects.toThrow('not a version')
  })
})

describe('missingPlatformPackages', () => {
  it('names what is missing', async () => {
    const answer = npm(['1.2.3'])
    const partly: Fetch = async (url, init) => (/darwin-x64(\/|$)/.test(decodeURIComponent(url)) ? new Response(null, { status: 404 }) : answer(url, init))
    expect(await missingPlatformPackages('1.2.3', { root: ROOT, fetch: partly })).toEqual(['@pyreon/compiler-darwin-x64'])
    expect(await missingPlatformPackages('1.2.3', { root: ROOT, fetch: answer })).toEqual([])
  })

  it('asks again after a failed lookup, and throws after the third one', async () => {
    let failures = 2
    const answer = npm(['1.2.3'])
    const shaky: Fetch = async (url, init) => {
      if (url.includes('darwin-x64') && failures-- > 0) throw new Error('socket closed')

      return answer(url, init)
    }
    expect(await missingPlatformPackages('1.2.3', { root: ROOT, fetch: shaky, retryMs: 1 })).toEqual([])
    const dead: Fetch = async () => Promise.reject(new Error('socket closed'))
    await expect(missingPlatformPackages('1.2.3', { root: ROOT, fetch: dead, retryMs: 1 })).rejects.toThrow('socket closed')
  })
})
