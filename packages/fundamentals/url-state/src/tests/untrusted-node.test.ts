// @vitest-environment node
//
// The text of an address goes through the app's schema, and a schema can throw
// on it. In a Node process of its own: an error or a rejection nobody handles
// ends such a process, and a test runner's own would survive it.
import { type ChildProcess, spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { searches } from './fixtures/json-searches'

const PACKAGE = join(import.meta.dirname, '../..')
const DIR = mkdtempSync(join(PACKAGE, 'node_modules/.search-server-'))
const FILE = join(DIR, 'server.mjs')

let server: ChildProcess
let origin = ''
let errors = ''

beforeAll(async () => {
  const entry = join(import.meta.dirname, 'fixtures/search-server.ts')
  const built = spawnSync('bun', ['build', entry, '--target=node', '--conditions=bun', `--outfile=${FILE}`], { encoding: 'utf8', cwd: PACKAGE })
  if (built.status !== 0) throw new Error(built.stderr)
  server = spawn(process.execPath, [FILE], { env: { ...process.env, NODE_ENV: 'production', NODE_OPTIONS: '' } })
  server.stderr!.on('data', (chunk) => (errors += String(chunk)))
  const port = await new Promise((resolve) => server.stdout!.once('data', resolve))
  origin = `http://127.0.0.1:${String(port).trim()}`
}, 60_000)

afterAll(() => {
  server?.kill()
  rmSync(DIR, { recursive: true, force: true })
})

it.each(Object.keys(searches).flatMap((name) => [`/${name}`, `/${name}/cells`]))('%s answers, and the server goes on', async (path) => {
  const get = async (query: string) => {
    const res = await fetch(origin + path + query)

    const html = await res.text()

    return `${res.status} ${(/<p>(.*?)<\/p>/.exec(html)?.[1] ?? html).replaceAll('&quot;', '"')}`
  }
  expect(await get('?filter=[1]')).toBe('200 {"filter":[1]}')
  expect(await get('?filter=abc')).toBe('200 {"filter":{}}')
  // What nobody handles comes a tick later.
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(server.exitCode, errors).toBeNull()
  expect(await get('')).toBe('200 {"filter":{}}')
  expect(errors).toBe('')
})
