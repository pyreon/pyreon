/**
 * `atlas scan` and the requests of the components it mounts and clicks: the
 * real command, on a project whose components talk to a server that counts.
 *
 * Under both runtimes, because each one loses a request's context and ends on an
 * unhandled rejection in its own way (`CarelessPost` never handles its failure).
 * A subprocess of the BUILT bin, for the reasons in `scan-mount.test.ts`: a source
 * edit is invisible here until `bun scripts/bootstrap.ts` rebuilds `lib/`.
 */
import { spawn } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { type CountingServer, countingServer } from '../../verify/tests/counting-server'

const PKG = resolve(import.meta.dirname, '../../..')
const BIN = join(PKG, 'bin/atlas.js')
const FIXTURES = join(PKG, 'src/verify/tests/fixtures')

/** A module that cannot load before its request is answered. */
const FLAGGED = `import { h } from '@pyreon/core'
import { API } from './api'

const flags = await fetch(API + '/flags?token=secret').then((response) => response.text())

export function Flagged() {
  return h('p', null, 'Flags: ' + flags.length)
}
`

/**
 * What a component leaves unhandled: an `error` event without a listener, which
 * both runtimes throw, and a bug that shows when there is no answer.
 */
const UNHANDLED = `import { h } from '@pyreon/core'
import http from 'node:http'
import { API } from './api'

export function CarelessGet() {
  return h('button', { onClick: () => void http.get(API + '/careless-get') }, 'Get')
}

export function NeedsAnswer() {
  const load = async () => {
    const answer = await fetch(API + '/profile').catch(() => undefined)
    return answer.status
  }
  return h('button', { onClick: () => void load() }, 'Load')
}
`

/** Bugs that no request has to do with, told after the report, and a request that was sent. Each ends the command. */
const BUGS = `import { h } from '@pyreon/core'
import { DOWN } from './down'

export function ThrowsLater() {
  const press = () => void setTimeout(function wait() { throw new Error('a bug in a timer') }, 150)
  return h('button', { onClick: press }, 'Wait')
}

export function ThrowsALot() {
  const press = () => void setTimeout(() => { throw new Error('x'.repeat(200000) + ' the end of the message') }, 150)
  return h('button', { onClick: press }, 'Wait')
}

export function RejectsLater() {
  const press = async () => {
    await new Promise((done) => setTimeout(done, 150))
    throw new Error('a rejected bug')
  }
  return h('button', { onClick: () => void press() }, 'Wait')
}

export function Unreachable() {
  const headers = { authorization: 'secret' }
  const send = () => fetch(DOWN + '/pay?token=secret', { method: 'POST', body: 'secret', headers })
  return h('button', { onClick: () => void send() }, 'Pay')
}
`

/** It fails while it is mounted, so each kind of mount leaves other frames in its stack. */
const APART = `import { h } from '@pyreon/core'

export function FailsOnMount() {
  void fetch('http://localhost:1/profile').catch(() => undefined)
  const load = async () => {
    throw new Error('no profile')
  }
  void load()
  return h('p', null, 'Profile')
}
`

/** They fail when the report is printed already: with the closed request, and with a bug after it. */
const LATE = `import { h } from '@pyreon/core'

const lose = () => fetch('http://localhost:1/profile').catch((error) => error)
const reported = () =>
  new Promise((done) => {
    const { write } = process.stdout
    process.stdout.write = function (text, ...rest) {
      if (String(text).includes('no failing scenarios')) setTimeout(done)
      return write.call(this, text, ...rest)
    }
  })
const button = (press) => h('button', { onClick: () => void press() }, 'Load')

export const LosesLate = () => button(async () => {
  const cause = await lose()
  await reported()
  throw new Error('Could not load', { cause })
})

export const FailsLate = () => button(async () => {
  await lose()
  await reported()
  throw new Error('a late bug')
})
`

/**
 * Two packages that send with what Bun has built in, as `cross-fetch` and many
 * others do. Bun answers for `node-fetch`, `undici` and `ws` itself, so nobody
 * has to install them here.
 */
const PACKAGES = {
  'by-require/index.cjs': `const fetch = require('node-fetch')
const undici = require('undici')
const Socket = require('ws')

exports.post = (url) => fetch(url, { method: 'POST', body: 'secret' })
exports.remove = (url) => undici.request(url, { method: 'DELETE' })
exports.connect = (url) => new Socket(url)
`,
  'by-import/index.mjs': `import fetch from 'node-fetch'
import Socket from 'ws'

export const post = (url) => fetch(url, { method: 'POST', body: 'secret' })
export const connect = (url) => new Socket(url)
`,
}

/** One component for each way out that only Bun has. None of them handles a failure. */
const ON_BUN = `import { h } from '@pyreon/core'
import * as byImport from 'by-import'
import * as byRequire from 'by-require'
import { fetch as undiciFetch, WebSocket as UndiciSocket } from 'undici'
import Socket from 'ws'
import { API } from './api'

const LIVE = API.replace('http', 'ws')
const s3 = { endpoint: API, accessKeyId: 'secret', secretAccessKey: 'secret' }
const button = (press) => h('button', { onClick: () => void press() }, 'Press')

export const RequiredFetch = () => button(() => byRequire.post(API + '/required?token=secret'))
export const RequiredUndici = () => button(() => byRequire.remove(API + '/required-undici'))
export const RequiredSocket = () => button(() => byRequire.connect(LIVE + '/required-live'))
export const ImportedFetch = () => button(() => byImport.post(API + '/imported?token=secret'))
export const ImportedSocket = () => button(() => byImport.connect(LIVE + '/imported-live'))
export const OwnUndici = () => button(() => undiciFetch(API + '/undici', { method: 'POST' }))
export const OwnUndiciSocket = () => button(() => new UndiciSocket(LIVE + '/undici-live'))
export const OwnSocket = () => button(() => new Socket(LIVE + '/live?token=secret'))
export const Bucket = () => button(() => fetch('s3://bucket/key', { method: 'PUT', body: 'secret', s3 }))
`

interface Scanned {
  name: string
  scenarios: {
    verify: Record<string, { status: string; findings?: { code: string; message: string }[] }>
  }[]
}

let api: CountingServer
let work: string
let onBun: string
let buggy: string
let down: string
let apart: string

beforeAll(async () => {
  api = await countingServer()
  onBun = mkdtempSync(join(FIXTURES, 'run-'))
  mkdirSync(join(onBun, 'src'))
  for (const [file, code] of Object.entries(PACKAGES)) {
    const [name, main] = file.split('/') as [string, string]
    const folder = join(onBun, 'node_modules', name)
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'package.json'), JSON.stringify({ name, main }))
    writeFileSync(join(folder, main), code)
  }
  writeFileSync(join(onBun, 'src/api.ts'), `export const API = '${api.origin}'\n`)
  writeFileSync(join(onBun, 'src/on-bun.ts'), ON_BUN)
  buggy = mkdtempSync(join(FIXTURES, 'run-'))
  mkdirSync(join(buggy, 'src'))
  writeFileSync(join(buggy, 'src/bugs.ts'), BUGS)
  writeFileSync(join(buggy, 'src/late.ts'), LATE)
  apart = mkdtempSync(join(FIXTURES, 'run-'))
  for (const folder of ['app', 'ui/src']) mkdirSync(join(apart, folder), { recursive: true })
  writeFileSync(join(apart, 'ui/src/apart.ts'), APART)
  writeFileSync(
    join(apart, 'app/atlas.config.ts'),
    `export const projects = [{ name: 'ui', dir: '../ui/src' }]\n`,
  )
  const gone = await countingServer()
  await gone.close()
  down = gone.origin
  writeFileSync(join(buggy, 'src/down.ts'), `export const DOWN = '${down}'\n`)
  work = mkdtempSync(join(FIXTURES, 'run-'))
  cpSync(join(FIXTURES, 'requests'), work, { recursive: true })
  writeFileSync(
    join(work, 'src/api.ts'),
    `export const API = '${api.origin}'\nvoid fetch(API + '/on-import?token=secret')\n`,
  )
  writeFileSync(join(work, 'src/flagged.ts'), FLAGGED)
  writeFileSync(join(work, 'src/unhandled.ts'), UNHANDLED)
})

beforeEach(() => {
  api.hits.length = 0
})

afterAll(async () => {
  await api.close()
  for (const project of [work, onBun, buggy, apart]) rmSync(project, { recursive: true, force: true })
})

/** Not `spawnSync`: the server answers from this process. */
const scan = (runtime: string, ...flags: string[]): ReturnType<typeof scanProject> =>
  scanProject(runtime, work, ...flags)

const scanProject = (runtime: string, project: string, ...flags: string[]): ReturnType<typeof atlas> =>
  atlas(runtime, 'scan', project, ...flags)

const atlas = (runtime: string, ...args: string[]): ReturnType<typeof run> => run(runtime, args)

function run(
  runtime: string,
  args: string[],
  isSlowReader = false,
): Promise<{ status: number | null; output: string; stdout: string }> {
  return new Promise((done) => {
    const child = spawn(runtime, [BIN, ...args], { cwd: PKG, timeout: 300_000 })
    if (isSlowReader) {
      // It takes nothing until the error is told, and then lets the pipe fill up.
      child.stderr.once('readable', () => {
        child.stderr.pause()
        setTimeout(() => child.stderr.resume(), 1_000)
      })
    }
    let output = ''
    let stdout = ''
    child.stdout.on('data', (chunk) => {
      output += chunk
      stdout += chunk
    })
    child.stderr.on('data', (chunk) => (output += chunk))
    child.on('close', (status) => done({ status, output, stdout }))
  })
}

/** What the finding of a component says was closed. Its check passes all the same. */
function closedFor(components: readonly Scanned[], name: string): string | undefined {
  const interaction = components.find((component) => component.name === name)?.scenarios[0]?.verify
    .interaction
  expect(interaction?.status, name).toBe('pass')

  return interaction?.findings
    ?.find(({ code }) => code === 'requests-suppressed')
    ?.message.split(': ')
    .at(-1)
}

const requests = (): string[] => [...new Set(api.hits.map((hit) => hit.split('?')[0]!))].sort()

describe.each(['bun', 'node'])('atlas scan under %s', (runtime) => {
  it('sends nothing and reports what was closed', async () => {
    const connections = api.connections()
    const { status, output } = await scan(runtime)
    expect(status, output).toBe(0)
    expect(api.hits).toEqual([])
    expect(api.connections()).toBe(connections)

    const catalog = readFileSync(join(work, 'atlas-catalog.json'), 'utf8')
    const { components } = JSON.parse(catalog) as { components: Scanned[] }
    const closed = (name: string): string | undefined => closedFor(components, name)
    expect(closed('LoadsOnMount')).toBe(`GET ${api.origin}/items`)
    expect(closed('PostsOnClick')).toBe(`POST ${api.origin}/pay`)
    expect(closed('CarelessPost')).toBe(`DELETE ${api.origin}/careless`)
    expect(closed('CarelessGet')).toBe(`GET ${api.origin}/careless-get`)
    expect(closed('BeaconOnClick')).toBe(`POST ${api.origin}/beacon`)
    expect(closed('XhrOnClick')).toBe(`PUT ${api.origin}/upload`)
    expect(closed('SocketOnMount')).toBe(`WebSocket ${api.origin.replace('http', 'ws')}/live`)
    // A scan runs no server, so there is no origin it could read from.
    expect(closed('OwnOrigin')).toBe('GET /own, POST /api/save')
    // Sent by the warm-up mount only, and reported all the same.
    expect(closed('CachedOnMount')).toBe(`GET ${api.origin}/session`)
    const flagged = components.find(({ name }) => name === 'Flagged')?.scenarios[0]?.verify
    expect(flagged?.interaction?.status).toBe('skip')
    expect(flagged?.interaction?.findings?.[0]?.code).toBe('load-needs-request')
    expect(flagged?.interaction?.findings?.[0]?.message).toContain(`GET ${api.origin}/flags`)

    // One line for all its mounts. Only Node knows whose error it is.
    const whose = runtime === 'node' ? ', in requests-needsanswer--default' : ''
    const unhandled = output.split('left this error unhandled after a request was closed')
    expect(unhandled, output).toHaveLength(2)
    expect(unhandled[1]).toMatch(new RegExp(`^${whose}:\\nTypeError: .*status[^]*unhandled\\.ts`))
    // It stands above the last line, which counts it.
    const verdict = unhandled[1]!.replaceAll(/\s+/g, ' ').split('✓ ')[1]
    expect(verdict).toContain('no failing scenarios · 1 error after a closed request, see above ·')

    expect(output).toContain('requests were closed while verifying')
    expect(output).toContain(`POST ${api.origin}/pay`)
    expect(output).toMatch(/\/on-import\n\s+while the project loaded/)
    expect(output).toContain('--allow-requests')
    expect(output + catalog).not.toContain('secret')
  }, 320_000)

  it('sends what `--allow-requests` allows', async () => {
    const { status, output } = await scan(runtime, '--allow-requests', api.origin)
    expect(status, output).toBe(0)
    expect(requests()).toEqual([
      'DELETE /careless',
      'GET /careless-get',
      'GET /flags',
      'GET /items',
      'GET /on-import',
      'GET /profile',
      'GET /session',
      'POST /beacon',
      'POST /pay',
      'PUT /upload',
      'WebSocket /live',
    ])
    expect(output).not.toContain(api.origin)
    expect(output).toContain('POST /api/save')

    // Now the catalog has every check of `Flagged`, as one from an Atlas that closed nothing has.
    const file = join(work, 'atlas-catalog.json')
    const catalog = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    expect(catalog.closesRequests).toBe(true)
    const lost = await scan(runtime, '--check')
    expect(lost.status, lost.output).toBe(1)
    expect(lost.output).toContain('✗ requests-flagged--default — no longer checked: interaction')

    // Against that older catalog the same loss is the upgrade: named, but no regression.
    const { closesRequests: _, ...older } = catalog
    writeFileSync(file, JSON.stringify(older))
    const upgraded = await scan(runtime, '--check')
    expect(upgraded.status, upgraded.output).toBe(0)
    // On one line: where a message wraps depends on the length of the path in it.
    const said = upgraded.output.replaceAll(/\s+/g, ' ')
    expect(said).toContain('no change in any check')
    expect(said).not.toContain('no longer checked')
    expect(said).toContain(
      `src/flagged.ts was not loaded, so nothing in it was checked: it waits for GET ${api.origin}/flags`,
    )
  }, 640_000)
})

describe.each(['bun', 'node'])('an error after a closed request, in `--json` under %s', (runtime) => {
  it.each([
    ['scan', () => [work, '--no-write']],
    ['verify', () => ['NeedsAnswer', '--cwd', work]],
  ])('is listed by `atlas %s`', async (command, args) => {
    const { status, output, stdout } = await atlas(runtime, command, ...args(), '--json')
    expect(status, output).toBe(0)
    const { ok, unhandledErrors } = JSON.parse(stdout) as Record<string, unknown>
    expect(ok).toBe(true)
    expect(unhandledErrors).toEqual([
      {
        ...(runtime === 'node' ? { scenario: 'requests-needsanswer--default' } : {}),
        error: expect.stringMatching(/^TypeError: .*status[^]*unhandled\.ts/),
      },
    ])
  }, 320_000)
})

describe.each(['bun', 'node'])('an error in a project outside the folder under %s', (runtime) => {
  it('is shown once, however often the component is mounted', async () => {
    const { status, output } = await atlas(runtime, 'scan', join(apart, 'app'), '--no-write')
    expect(status, output).toBe(0)
    expect(output.split('left this error unhandled after a request was closed'), output).toHaveLength(2)
    expect(output.replaceAll(/\s+/g, ' ')).toContain('1 error after a closed request, see above')
  }, 320_000)
})

describe.each(['bun', 'node'])('a bug that ends atlas under %s', (runtime) => {
  it.each([
    ['ThrowsLater', 'a bug in a timer'],
    ['RejectsLater', 'a rejected bug'],
  ])('is told with the file of the component: %s', async (component, message) => {
    const { status, output } = await atlas(runtime, 'verify', component, '--cwd', buggy)
    expect(status, output).toBe(1)
    expect(output).toMatch(new RegExp(`nobody handled this error.*\\nError: ${message}\\n.*src/bugs\\.ts:`))
  }, 320_000)

  it('is told to its end, also when it is longer than a pipe and its reader is slow', async () => {
    const { status, output } = await run(runtime, ['verify', 'ThrowsALot', '--cwd', buggy], true)
    expect(status, output.slice(0, 2_000)).toBe(1)
    expect(output).toMatch(/x{200000} the end of the message\n[^]*src\/bugs\.ts:/)
  }, 320_000)

  it('is told after the report as well, when a request was closed before it', async () => {
    const { status, output } = await atlas(runtime, 'verify', 'FailsLate', '--cwd', buggy)
    expect(status, output).toBe(1)
    expect(output).toMatch(/✓ no failing scenarios[^]*nobody handled this error.*\nError: a late bug\n.*src\/late\.ts:/)
  }, 320_000)

  it('is no bug, when the closed request is all that caused it, also after the report', async () => {
    const { status, output } = await atlas(runtime, 'verify', 'LosesLate', '--cwd', buggy)
    expect(status, output).toBe(0)
    expect(output).toContain('GET http://localhost:1/profile')
    expect(output).not.toMatch(/Could not load|nobody handled|left this error unhandled/)
  }, 320_000)

  it('is told with its reason, when a server it may reach is down', async () => {
    const { status, output } = await atlas(runtime, 'verify', 'Unreachable', '--cwd', buggy, '--allow-requests', down)
    expect(status, output).toBe(1)
    // The class names the code as well, so under Node the message has to say it.
    const reason = runtime === 'node' ? /nobody handled[^]*Error: connect ECONNREFUSED/ : /nobody handled.*\nTypeError: ECONNREFUSED/
    expect(output).toMatch(reason)
    expect(output).not.toContain('secret')
  }, 320_000)
})

describe('atlas scan under bun, with the packages Bun has built in', () => {
  it('sends nothing, names every request, and says what it does not cover', async () => {
    const connections = api.connections()
    const { status, output } = await scanProject('bun', onBun)
    expect(status, output).toBe(0)
    expect(api.hits).toEqual([])
    expect(api.connections()).toBe(connections)

    const catalog = readFileSync(join(onBun, 'atlas-catalog.json'), 'utf8')
    const { components } = JSON.parse(catalog) as { components: Scanned[] }
    const live = api.origin.replace('http', 'ws')
    expect(
      Object.fromEntries(components.map(({ name }) => [name, closedFor(components, name)])),
    ).toEqual({
      RequiredFetch: `POST ${api.origin}/required`,
      RequiredUndici: `DELETE ${api.origin}/required-undici`,
      RequiredSocket: `WebSocket ${live}/required-live`,
      ImportedFetch: `POST ${api.origin}/imported`,
      ImportedSocket: `WebSocket ${live}/imported-live`,
      OwnUndici: `POST ${api.origin}/undici`,
      OwnUndiciSocket: `WebSocket ${live}/undici-live`,
      OwnSocket: `WebSocket ${live}/live`,
      Bucket: 'PUT s3://bucket/key',
    })
    expect(output).toContain('this ran under Bun')
    expect(output + catalog).not.toContain('secret')
  }, 320_000)

  it('sends them when everything is allowed', async () => {
    const { status, output } = await scanProject('bun', onBun, '--allow-requests', 'all')
    expect(status, output).toBe(0)
    expect(requests()).toEqual([
      'DELETE /required-undici',
      'POST /imported',
      'POST /required',
      'POST /undici',
      'PUT /bucket/key',
      'WebSocket /imported-live',
      'WebSocket /live',
      'WebSocket /required-live',
      'WebSocket /undici-live',
    ])
    expect(output).not.toContain('requests were closed')
  }, 320_000)
})
