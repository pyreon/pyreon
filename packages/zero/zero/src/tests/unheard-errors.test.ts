// @vitest-environment node
/**
 * An error in a request that nothing waits for is reported once, and the server
 * goes on: the emitted node, bun and deno runners as real processes. The app's
 * own listeners come first. Until the server listens, such an error ends it.
 */
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bunAdapter } from '../adapters/bun'
import { denoAdapter } from '../adapters/deno'
import { nodeAdapter } from '../adapters/node'
import { UNHEARD_ERRORS_RUNTIME } from '../adapters/unheard-errors'
import { raw, startDenoRunner, startRunner, which } from './runner-harness'

const node = which('node')
const bun = which('bun')

const LINE = '[Pyreon] An error in a promise that nothing waited for:'

/** The app: each path does one thing with a promise that fails, then answers. */
const APP = `
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const lose = (text) => void Promise.reject(new Error(text))
const own = {
  unhandledRejection: () => process.on('unhandledRejection', (error) => console.log('own listener:', error.message)),
  uncaughtException: () => process.on('uncaughtException', (error, origin) => console.log('own listener:', error.message, origin)),
  SIGTERM: () => process.once('SIGTERM', () => setTimeout(() => {
    console.log('closed by the app')
    process.exit(0)
  }, 200)),
}
own[process.env.OWN_LISTENER]?.()
if (process.env.FAILS_AT_START) lose('at the start')
const paths = {
  '/lost': async () => lose('lost'),
  '/slow': () => wait(300),
  '/late': async () => {
    const data = Promise.reject(new Error('heard late'))
    await wait(100)
    await data.catch(() => {})
  },
  '/branches': async () => {
    const data = Promise.reject(new Error('one error'))
    data.finally(() => {})
    data.then(() => {})
    await data.catch(() => {})
  },
  '/failed': async () => {
    const data = Promise.reject(new Error('of the request'))
    data.finally(() => {})
    await data
  },
  '/listen': async () => own.unhandledRejection(),
  '/end': async () => {
    lose('at the end')
    setTimeout(() => process.exit(0), 100)
  },
  '/throw': async () => void setTimeout(() => { throw new Error('thrown') }, 50),
}
const server = async (request) => {
  await paths[new URL(request.url).pathname]?.()
  return new Response('the answer')
}
server[Symbol.for('pyreon.server.parts')] = { unhandled: (error) => console.log('app told:', error.message) }
export default server
`

let root = ''
let runner: Awaited<ReturnType<typeof startRunner>> | undefined

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'zero-unheard-'))
})

afterEach(async () => {
  await runner?.stop()
  runner = undefined
  await rm(root, { recursive: true, force: true })
})

async function build(kind: 'node' | 'bun' | 'deno'): Promise<string> {
  const client = join(root, 'client-src')
  const server = join(root, 'server-src')
  const outDir = join(root, 'out')
  for (const dir of [client, server, outDir]) await mkdir(dir, { recursive: true })
  await writeFile(join(client, 'index.html'), '<html></html>')
  await writeFile(join(server, 'entry-server.js'), APP)
  const options = { kind: 'ssr' as const, serverEntry: join(server, 'entry-server.js'), clientOutDir: client, outDir, projectRoot: root, config: {} }
  if (kind === 'node') await nodeAdapter().build(options)
  else if (kind === 'bun') await bunAdapter().build(options)
  else await denoAdapter().build({ ...options, edgeServerEntry: options.serverEntry })

  return outDir
}

const runners = [
  { name: 'node', kind: 'node' as const, missing: node === null, start: (out: string, env: Record<string, string>) => startRunner(node!, [join(out, 'index.js')], env) },
  { name: 'bun', kind: 'bun' as const, missing: bun === null, start: (out: string, env: Record<string, string>) => startRunner(bun!, ['--no-install', join(out, 'index.ts')], env) },
  { name: 'deno (host over node)', kind: 'deno' as const, missing: node === null, start: (out: string, env: Record<string, string>) => startDenoRunner(node!, out, env) },
]

describe.each(runners)('$name runner', { timeout: 40_000 }, ({ kind, missing, start }) => {
  const app = async (env: Record<string, string> = {}) => {
    const started = await start(await build(kind), env)
    runner = started
    const ask = async (path: string) => (await raw(started.port, path)).body.toString()

    return { ask, end: started.end, log: started.log, times: (text: string) => started.log().split(text).length - 1 }
  }

  it.skipIf(missing)('reports the error once, to the log and to the app, and answers this request, a running one and the next', async () => {
    const { ask, log, times } = await app()
    const slow = ask('/slow')
    expect(await ask('/lost?token=k7f2')).toBe('the answer')
    expect(await slow).toBe('the answer')
    await vi.waitFor(() => expect(times('app told: lost')).toBe(1), { timeout: 5000 })
    expect(await ask('/')).toBe('the answer')
    expect(times(LINE)).toBe(1)
    // With the stack, and with nothing of the request.
    expect(log()).toMatch(/Error: lost\n\s+at |entry-server\.js:\d+/)
    expect(log()).not.toContain('k7f2')
  })

  it.skipIf(missing)('says nothing of an error that is heard within a second', async () => {
    const { ask, log, times } = await app()
    expect(await ask('/late')).toBe('the answer')
    await ask('/lost')
    await vi.waitFor(() => expect(times('app told: lost')).toBe(1), { timeout: 5000 })
    expect(log()).not.toContain('heard late')
  })

  it.skipIf(missing)('reports one error once, also when several promises fail with it', async () => {
    const { ask, times } = await app()
    expect(await ask('/branches')).toBe('the answer')
    await ask('/lost')
    await vi.waitFor(() => expect(times('app told: lost')).toBe(1), { timeout: 5000 })
    expect(times('app told: one error')).toBe(1)
    // One line for each of the two errors.
    expect(times(LINE)).toBe(2)
  })

  it.skipIf(missing)('does not report the error of a failed request a second time', async () => {
    const { ask, log, times } = await app()
    expect(await ask('/failed')).toBe('Internal Server Error')
    await ask('/lost')
    await vi.waitFor(() => expect(times('app told: lost')).toBe(1), { timeout: 5000 })
    expect(log()).toMatch(/request failed:/i)
    expect(log()).toContain('of the request')
    expect(log()).not.toContain('app told: of the request')
    expect(times(LINE)).toBe(1)
  })

  it.skipIf(missing)('until the server listens, the error ends the process with code 1', async () => {
    await expect(app({ FAILS_AT_START: '1' })).rejects.toThrow(/runner exited \(1\) before [^]*at the start/)
  })

  it.skipIf(missing || kind === 'deno').each(['SIGTERM', 'SIGINT'] as const)('writes what still waits when %s ends the process', async (signal) => {
    const { ask, end, times } = await app()
    await ask('/lost')
    // The answer leaves before node tells the error. A second one cannot: now the runner listens to the signal.
    await ask('/')
    expect(await end(signal)).toBe(signal)
    expect(times('app told: lost')).toBe(1)
  })

  it.skipIf(missing)('leaves a stop signal to the app that listens to it, and writes what waits at the end', async () => {
    const { ask, end, log, times } = await app({ OWN_LISTENER: 'SIGTERM' })
    await ask('/lost')
    expect(await end('SIGTERM')).toBe(0)
    expect(log()).toContain('closed by the app')
    expect(times('app told: lost')).toBe(1)
  })

  it.skipIf(missing)('writes what still waits when the process ends', async () => {
    const { ask, times } = await app()
    await ask('/end')
    await vi.waitFor(() => expect(times('app told: at the end')).toBe(1), { timeout: 5000 })
  })

  it.skipIf(missing)('an uncaught exception ends the process', async () => {
    const { ask, log } = await app()
    await ask('/throw')
    await vi.waitFor(() => expect(ask('/')).rejects.toThrow('ECONNREFUSED'), { timeout: 5000 })
    expect(log()).toContain('thrown')
    expect(log()).not.toContain('app told')
  })

  it.skipIf(missing).each([
    { when: 'before ours', env: { OWN_LISTENER: 'unhandledRejection' }, first: '/', heard: 'own listener: lost' },
    { when: 'after ours', env: {}, first: '/listen', heard: 'own listener: lost' },
    { when: 'for uncaughtException', env: { OWN_LISTENER: 'uncaughtException' }, first: '/', heard: 'own listener: lost unhandledRejection' },
  ])('leaves the error to a listener that the app has: added $when', async ({ env, first, heard }) => {
    const { ask, log, times } = await app(env as Record<string, string>)
    await ask(first)
    await ask('/lost')
    await vi.waitFor(() => expect(times(heard)).toBe(1), { timeout: 5000 })
    await new Promise((done) => setTimeout(done, 1200))
    expect(await ask('/')).toBe('the answer')
    expect(log()).not.toContain(LINE)
    expect(log()).not.toContain('app told')
  })
})

/** Run `script` with the runtime text in a process of its own; its lines. */
function run(bin: string, script: string): { lines: string[]; status: number | null } {
  const { stdout, status } = spawnSync(bin, ['-e', `${UNHEARD_ERRORS_RUNTIME}\n${script}`], { encoding: 'utf-8', timeout: 20_000 })

  return { lines: stdout.trim().split('\n'), status }
}

describe.each([
  { name: 'node', bin: node },
  { name: 'bun', bin: bun },
])('limits, on $name', { timeout: 40_000 }, ({ bin }) => {
  it.skipIf(bin === null)('100 errors wait, the next ones are reported at once', () => {
    const { lines } = run(bin!, `
      let written = 0
      __pyreonReportUnheard(undefined, () => written++)
      for (let i = 0; i < 250; i++) Promise.reject(i)
      setTimeout(() => console.log('after 0.2 s', written), 200)
      setTimeout(() => console.log('after 2 s', written), 2000)
    `)
    expect(lines).toEqual(['after 0.2 s 150', 'after 2 s 250'])
  })

  it.skipIf(bin === null)('a hook that fails in the same way is not called for ever', () => {
    const { lines } = run(bin!, `
      let written = 0
      let told = 0
      const send = () => { told++; Promise.reject(new Error('no network')) }
      __pyreonReportUnheard(send, () => written++)
      for (let i = 0; i < 200; i++) Promise.reject(i)
      setTimeout(() => console.log(told, written), 4000)
    `)
    // A minute can end while this runs: then the count starts once more.
    expect(['100 300', '200 400']).toContain(lines[0])
  })

  it.skipIf(bin === null)('does not keep the process alive, and a failing report does not end it', () => {
    const started = Date.now()
    const { lines, status } = run(bin!, `
      __pyreonReportUnheard((error) => console.log('told', error), () => { throw new Error('the log is gone') })
      Promise.reject('last')
    `)
    expect({ lines, status }).toEqual({ lines: ['told last'], status: 0 })
    expect(Date.now() - started).toBeLessThan(10_000)
  })

  it.skipIf(bin === null)('two in one process report once, and the second goes on after the first one ended', () => {
    const { lines } = run(bin!, `
      const stop = __pyreonReportUnheard(undefined, (error) => console.log('first', error))
      __pyreonReportUnheard(undefined, (error) => console.log('second', error))
      Promise.reject('a')
      setTimeout(() => { stop(); Promise.reject('b') }, 200)
      setTimeout(() => {}, 1500)
    `)
    expect(lines).toEqual(['first a', 'second b'])
  })
})
